import { getConfigNumber, getDb, persistDb } from './store.ts';
import type { JobLogRecord, JobRecord, JobTriggerType } from './types.ts';

export interface JobTargetDefinition {
  target: string;
  label: string;
  group: 'system' | 'security' | 'audit' | 'notify';
  description: string;
  defaultCron: string;
}

export const JOB_TARGETS: JobTargetDefinition[] = [
  {
    target: 'session.cleanExpired',
    label: '清理过期会话',
    group: 'security',
    description: '扫描在线会话表，将已过期的活跃会话标记失效并输出清理数量',
    defaultCron: '*/30 * * * *',
  },
  {
    target: 'ipRule.cleanExpired',
    label: '停用过期 IP 规则',
    group: 'security',
    description: '自动停用已超出有效期且仍处于启用状态的 IP 白/黑名单规则',
    defaultCron: '0 * * * *',
  },
  {
    target: 'log.pruneRetention',
    label: '裁剪审计与登录日志',
    group: 'audit',
    description: '按系统配置「操作日志保留上限」裁剪超出范围的历史操作与登录日志',
    defaultCron: '0 3 * * *',
  },
  {
    target: 'notice.statsDigest',
    label: '汇总公告阅读率',
    group: 'notify',
    description: '统计已发布公告覆盖账号总数与平均阅读完成率',
    defaultCron: '0 9 * * *',
  },
  {
    target: 'system.healthCheck',
    label: '系统运行状态巡检',
    group: 'system',
    description: '巡检启用账号、角色、菜单与核心数据存储完整性',
    defaultCron: '*/15 * * * *',
  },
];

const JOB_TARGET_SET = new Set(JOB_TARGETS.map((t) => t.target));

export function isValidJobTarget(target: string): boolean {
  return JOB_TARGET_SET.has(target);
}

interface CronField {
  any: boolean;
  values: Set<number>;
}

function parseCronField(field: string, min: number, max: number): CronField | null {
  const raw = field.trim();
  if (!raw) return null;
  if (raw === '*') {
    return { any: true, values: new Set<number>() };
  }
  const values = new Set<number>();
  const parts = raw.split(',');
  for (const part of parts) {
    const trimmed = part.trim();
    if (!trimmed) return null;
    const stepParts = trimmed.split('/');
    if (stepParts.length > 2) return null;
    const rangeExpr = stepParts[0];
    const step = stepParts.length === 2 ? Number(stepParts[1]) : 1;
    if (!Number.isInteger(step) || step <= 0 || step > max - min + 1) return null;

    let start = min;
    let end = max;
    if (rangeExpr === '*') {
      start = min;
      end = max;
    } else if (rangeExpr.includes('-')) {
      const bounds = rangeExpr.split('-');
      if (bounds.length !== 2) return null;
      if (!/^\d+$/.test(bounds[0]) || !/^\d+$/.test(bounds[1])) return null;
      start = Number(bounds[0]);
      end = Number(bounds[1]);
      if (start < min || end > max || start > end) return null;
    } else {
      if (!/^\d+$/.test(rangeExpr)) return null;
      start = Number(rangeExpr);
      if (start < min || start > max) return null;
      end = stepParts.length === 2 ? max : start;
    }

    for (let v = start; v <= end; v += step) {
      values.add(v);
    }
  }
  return values.size > 0 ? { any: false, values } : null;
}

interface ParsedCron {
  minute: CronField;
  hour: CronField;
  dom: CronField;
  month: CronField;
  dow: CronField;
}

export function parseCronExpression(expr: string): ParsedCron | null {
  const fields = expr.trim().split(/\s+/);
  if (fields.length !== 5) return null;
  const minute = parseCronField(fields[0], 0, 59);
  const hour = parseCronField(fields[1], 0, 23);
  const dom = parseCronField(fields[2], 1, 31);
  const month = parseCronField(fields[3], 1, 12);
  const dow = parseCronField(fields[4], 0, 6);
  if (!minute || !hour || !dom || !month || !dow) return null;
  return { minute, hour, dom, month, dow };
}

export function isValidCronExpression(expr: string): boolean {
  return parseCronExpression(expr) !== null;
}

export function matchesCron(expr: string, date: Date): boolean {
  const parsed = parseCronExpression(expr);
  if (!parsed) return false;
  const m = date.getUTCMinutes();
  const h = date.getUTCHours();
  const dom = date.getUTCDate();
  const month = date.getUTCMonth() + 1;
  const dow = date.getUTCDay();

  if (!parsed.minute.any && !parsed.minute.values.has(m)) return false;
  if (!parsed.hour.any && !parsed.hour.values.has(h)) return false;
  if (!parsed.dom.any && !parsed.dom.values.has(dom)) return false;
  if (!parsed.month.any && !parsed.month.values.has(month)) return false;
  if (!parsed.dow.any && !parsed.dow.values.has(dow)) return false;
  return true;
}

export function computeNextRunIso(expr: string, fromDate = new Date()): string | null {
  const parsed = parseCronExpression(expr);
  if (!parsed) return null;
  const cursor = new Date(fromDate.getTime());
  cursor.setUTCSeconds(0, 0);
  cursor.setUTCMinutes(cursor.getUTCMinutes() + 1);
  // Look ahead up to 31 days (44,640 minutes)
  for (let i = 0; i < 44640; i += 1) {
    const m = cursor.getUTCMinutes();
    const h = cursor.getUTCHours();
    const dom = cursor.getUTCDate();
    const month = cursor.getUTCMonth() + 1;
    const dow = cursor.getUTCDay();
    if (
      (parsed.minute.any || parsed.minute.values.has(m)) &&
      (parsed.hour.any || parsed.hour.values.has(h)) &&
      (parsed.dom.any || parsed.dom.values.has(dom)) &&
      (parsed.month.any || parsed.month.values.has(month)) &&
      (parsed.dow.any || parsed.dow.values.has(dow))
    ) {
      return cursor.toISOString();
    }
    cursor.setUTCMinutes(cursor.getUTCMinutes() + 1);
  }
  return null;
}

function executeJobTarget(target: string): { ok: boolean; message: string } {
  const db = getDb();
  const now = Date.now();
  const nowIso = new Date(now).toISOString();

  switch (target) {
    case 'session.cleanExpired': {
      let cleaned = 0;
      for (const s of db.sessions) {
        if (s.status === 'active' && new Date(s.expiresAt).getTime() <= now) {
          s.status = 'revoked';
          s.revokedAt = nowIso;
          s.revokedBy = 'system:scheduler';
          cleaned += 1;
        }
      }
      const activeRemaining = db.sessions.filter(
        (s) => s.status === 'active' && new Date(s.expiresAt).getTime() > now,
      ).length;
      return {
        ok: true,
        message: `会话清理完成：标记失效 ${cleaned} 条，当前活跃会话 ${activeRemaining} 条`,
      };
    }

    case 'ipRule.cleanExpired': {
      let disabled = 0;
      for (const r of db.ipRules) {
        if (r.status === 1 && r.expiresAt && new Date(r.expiresAt).getTime() <= now) {
          r.status = 0;
          r.updatedAt = nowIso;
          disabled += 1;
        }
      }
      const activeCount = db.ipRules.filter((r) => r.status === 1).length;
      return {
        ok: true,
        message: `IP 规则巡检完成：自动停用过期规则 ${disabled} 条，当前启用规则 ${activeCount} 条`,
      };
    }

    case 'log.pruneRetention': {
      const cap = getConfigNumber('sys.log.retentionCap', 2000, 200, 10000);
      let prunedOper = 0;
      let prunedLogin = 0;
      if (db.operationLogs.length > cap) {
        prunedOper = db.operationLogs.length - cap;
        db.operationLogs = db.operationLogs.slice(-cap);
      }
      if (db.loginLogs.length > cap) {
        prunedLogin = db.loginLogs.length - cap;
        db.loginLogs = db.loginLogs.slice(-cap);
      }
      return {
        ok: true,
        message: `日志裁剪完成（保留上限 ${cap}）：操作日志清理 ${prunedOper} 条，登录日志清理 ${prunedLogin} 条`,
      };
    }

    case 'notice.statsDigest': {
      const published = db.notices.filter((n) => !n.deletedAt && n.status === 1);
      const totalUsers = db.users.filter((u) => !u.deletedAt && u.status === 1).length;
      const readEvents = db.noticeReads.filter((nr) =>
        published.some((n) => n.id === nr.noticeId),
      ).length;
      return {
        ok: true,
        message: `公告汇总完成：已发布 ${published.length} 篇，启用账号 ${totalUsers} 人，累计已读回执 ${readEvents} 次`,
      };
    }

    case 'system.healthCheck': {
      const activeUsers = db.users.filter((u) => !u.deletedAt && u.status === 1).length;
      const activeRoles = db.roles.filter((r) => !r.deletedAt && r.status === 1).length;
      const activeMenus = db.menus.filter((m) => m.status === 1).length;
      const activeDepts = db.depts.filter((d) => !d.deletedAt && d.status === 1).length;
      return {
        ok: true,
        message: `系统巡检正常：启用用户 ${activeUsers}，角色 ${activeRoles}，部门 ${activeDepts}，菜单节点 ${activeMenus}`,
      };
    }

    default:
      return {
        ok: false,
        message: `未知或未授权的任务处理器：${target}`,
      };
  }
}

const JOB_LOG_CAP = 500;

export function runJobById(
  jobId: number,
  triggerType: JobTriggerType,
  triggeredBy: string,
): { job: JobRecord; log: JobLogRecord } | null {
  const db = getDb();
  const job = db.jobs.find((j) => j.id === jobId);
  if (!job) return null;

  const startedMs = Date.now();
  const result = executeJobTarget(job.invokeTarget);
  const durationMs = Math.max(1, Date.now() - startedMs);
  const executedAt = new Date().toISOString();

  job.runCount += 1;
  if (!result.ok) {
    job.failCount += 1;
  }
  job.lastRunAt = executedAt;
  job.lastRunStatus = result.ok ? 'success' : 'failed';
  job.lastRunMessage = result.message;
  job.updatedAt = executedAt;

  db.seq.jobLogs += 1;
  const log: JobLogRecord = {
    id: db.seq.jobLogs,
    jobId: job.id,
    jobName: job.jobName,
    jobGroup: job.jobGroup,
    invokeTarget: job.invokeTarget,
    triggerType,
    status: result.ok ? 'success' : 'failed',
    message: result.message,
    durationMs,
    triggeredBy,
    executedAt,
  };
  db.jobLogs.push(log);
  if (db.jobLogs.length > JOB_LOG_CAP) {
    db.jobLogs = db.jobLogs.slice(-JOB_LOG_CAP);
  }
  persistDb(db);
  return { job, log };
}

let schedulerStarted = false;
let lastTickMinuteKey = '';

export function startJobScheduler(): void {
  if (schedulerStarted) return;
  schedulerStarted = true;

  const timer = setInterval(() => {
    const now = new Date();
    const minuteKey = now.toISOString().slice(0, 16); // YYYY-MM-DDTHH:mm
    if (minuteKey === lastTickMinuteKey) return;
    lastTickMinuteKey = minuteKey;

    try {
      const db = getDb();
      const dueIds = db.jobs
        .filter((j) => j.status === 1 && matchesCron(j.cronExpr, now))
        .map((j) => j.id);
      for (const id of dueIds) {
        runJobById(id, 'auto', 'system:scheduler');
      }
    } catch {
      // Never crash the process on a background scheduler tick
    }
  }, 30_000);

  if (typeof timer.unref === 'function') {
    timer.unref();
  }
}
