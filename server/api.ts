import express, { type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import {
  encryptWebhookSecret,
  generateApiKey,
  generateWebhookSecret,
  hashApiKey,
  hashPassword,
  maskSensitive,
  sanitizeCsvCell,
  signJwt,
  timingSafeEqualHex,
  verifyJwt,
  verifyPassword,
} from './crypto.ts';
import {
  evaluateIpRules,
  isIpRuleActive,
  isValidIpOrCidr,
  matchIpRule,
  normalizeIp,
} from './ip.ts';
import {
  JOB_TARGETS,
  computeNextRunIso,
  isValidCronExpression,
  isValidJobTarget,
  runJobById,
  startJobScheduler,
} from './jobs.ts';
import { getConfigNumber, getConfigValue, getDb, persistDb } from './store.ts';
import { buildDeptTree, buildMenuTree, collectDeptDescendantIds, collectDescendantIds } from './tree.ts';
import {
  WEBHOOK_EVENTS,
  WEBHOOK_EVENT_SET,
  deliverWebhook,
  dispatchWebhookEvent,
  resolveAndValidateWebhookTarget,
} from './webhooks.ts';
import type {
  ApiKeyRecord,
  ConfigRecord,
  DataScope,
  DeptRecord,
  IpRuleRecord,
  JobRecord,
  LoginLogRecord,
  LoginLogStatus,
  NoticeRecord,
  RoleRecord,
  SessionRecord,
  UserRecord,
  WebhookRecord,
} from './types.ts';

const DATA_SCOPE_LABELS: Record<DataScope, string> = {
  all: '全部数据',
  dept_and_child: '本部门及下级',
  dept: '仅本部门',
  self: '仅本人',
  custom: '自定义部门',
};

interface EffectiveDataScope {
  isAll: boolean;
  scopes: DataScope[];
  allowedDeptIds: Set<number>;
  includeSelf: boolean;
  summaryLabel: string;
}

function computeEffectiveDataScope(
  auth: { user: UserRecord; roles: RoleRecord[]; isSuperAdmin: boolean },
): EffectiveDataScope {
  if (auth.isSuperAdmin || auth.roles.some((r) => r.dataScope === 'all')) {
    return {
      isAll: true,
      scopes: ['all'],
      allowedDeptIds: new Set<number>(),
      includeSelf: true,
      summaryLabel: DATA_SCOPE_LABELS.all,
    };
  }

  const db = getDb();
  const activeDeptIds = new Set(db.depts.filter((d) => !d.deletedAt).map((d) => d.id));
  const scopes = Array.from(new Set(auth.roles.map((r) => r.dataScope)));
  const allowedDeptIds = new Set<number>();
  let includeSelf = false;

  for (const role of auth.roles) {
    switch (role.dataScope) {
      case 'dept_and_child':
        if (auth.user.deptId !== null && activeDeptIds.has(auth.user.deptId)) {
          for (const id of collectDeptDescendantIds(db.depts, auth.user.deptId)) {
            allowedDeptIds.add(id);
          }
        }
        break;
      case 'dept':
        if (auth.user.deptId !== null && activeDeptIds.has(auth.user.deptId)) {
          allowedDeptIds.add(auth.user.deptId);
        }
        break;
      case 'custom':
        for (const id of role.dataScopeDeptIds ?? []) {
          if (activeDeptIds.has(id)) allowedDeptIds.add(id);
        }
        break;
      case 'self':
        includeSelf = true;
        break;
      default:
        break;
    }
  }

  const summaryLabel =
    scopes.length > 0
      ? scopes.map((s) => DATA_SCOPE_LABELS[s] ?? s).join(' / ')
      : '未配置范围';

  return {
    isAll: false,
    scopes,
    allowedDeptIds,
    includeSelf,
    summaryLabel,
  };
}

function canAccessUserByScope(
  scope: EffectiveDataScope,
  callerId: number,
  target: UserRecord,
): boolean {
  if (scope.isAll) return true;
  if (scope.includeSelf && target.id === callerId) return true;
  if (target.deptId !== null && scope.allowedDeptIds.has(target.deptId)) return true;
  return false;
}

function serializeDataScope(scope: EffectiveDataScope) {
  return {
    isAll: scope.isAll,
    scopes: scope.scopes,
    allowedDeptIds: Array.from(scope.allowedDeptIds),
    includeSelf: scope.includeSelf,
    summaryLabel: scope.summaryLabel,
  };
}

interface AuthContext {
  user: UserRecord;
  roles: RoleRecord[];
  roleCodes: string[];
  isSuperAdmin: boolean;
  permissions: string[];
  dataScope: EffectiveDataScope;
  tokenJti: string;
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
      logMeta?: { action?: string };
    }
  }
}

const revokedTokens = new Set<string>();
const loginFailures = new Map<string, { count: number; lockedUntil: number }>();

const LOGIN_MAX_ATTEMPTS = Math.max(3, Number(process.env.LOGIN_MAX_ATTEMPTS) || 5);
const LOGIN_LOCK_MINUTES = Math.max(1, Number(process.env.LOGIN_LOCK_MINUTES) || 10);

function parseUserAgentSummary(ua: string): { browser: string; os: string } {
  const s = ua || '';
  let browser = '未知浏览器';
  if (/Edg\//i.test(s)) browser = 'Edge';
  else if (/Chrome\//i.test(s)) browser = 'Chrome';
  else if (/Firefox\//i.test(s)) browser = 'Firefox';
  else if (/Safari\//i.test(s) && !/Chrome\//i.test(s)) browser = 'Safari';
  else if (/curl/i.test(s)) browser = 'curl';
  else if (/node|undici/i.test(s)) browser = 'HTTP Client';

  let os = '未知系统';
  if (/Windows NT/i.test(s)) os = 'Windows';
  else if (/Mac OS X|Macintosh/i.test(s)) os = 'macOS';
  else if (/Android/i.test(s)) os = 'Android';
  else if (/iPhone|iPad|iOS/i.test(s)) os = 'iOS';
  else if (/Linux/i.test(s)) os = 'Linux';
  return { browser, os };
}

function revokeUserSessions(userId: number, revokedBy: string, exceptJti?: string): number {
  const db = getDb();
  const now = new Date().toISOString();
  let count = 0;
  for (const s of db.sessions) {
    if (s.userId === userId && s.status === 'active' && (!exceptJti || s.jti !== exceptJti)) {
      s.status = 'revoked';
      s.revokedAt = now;
      s.revokedBy = revokedBy;
      revokedTokens.add(s.jti);
      count += 1;
    }
  }
  return count;
}

function computeSessionEffectiveStatus(s: SessionRecord, nowMs: number): 'active' | 'revoked' | 'expired' {
  if (s.status === 'revoked') return 'revoked';
  if (new Date(s.expiresAt).getTime() <= nowMs) return 'expired';
  return 'active';
}

function sendResponse<T>(
  res: Response,
  code: number,
  msg: string,
  data: T,
  total?: number,
): void {
  const payload: { code: number; msg: string; data: T; total?: number } = {
    code,
    msg,
    data,
  };
  if (typeof total === 'number') {
    payload.total = total;
  }
  res.status(code).json(payload);
}

function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  return req.socket.remoteAddress || '127.0.0.1';
}

function parsePagination(query: Request['query']): { page: number; pageSize: number } {
  const page = Math.max(1, Number.parseInt(String(query.page ?? '1'), 10) || 1);
  const rawSize = Number.parseInt(String(query.pageSize ?? '10'), 10) || 10;
  const pageSize = Math.min(100, Math.max(1, rawSize));
  return { page, pageSize };
}

function getUserAuthDetails(userId: number): Omit<AuthContext, 'tokenJti'> | null {
  const db = getDb();
  const user = db.users.find((u) => u.id === userId && !u.deletedAt);
  if (!user) return null;

  const roleIds = new Set(db.userRoles.filter((ur) => ur.userId === user.id).map((ur) => ur.roleId));
  const roles = db.roles.filter((r) => roleIds.has(r.id) && !r.deletedAt && r.status === 1);
  const roleCodes = roles.map((r) => r.roleCode);
  const isSuperAdmin = roleCodes.includes('super_admin');

  let permissions: string[] = [];
  if (isSuperAdmin) {
    permissions = db.menus
      .filter((m) => m.status === 1 && m.permissionKey)
      .map((m) => m.permissionKey);
  } else {
    const allowedMenuIds = new Set(
      db.roleMenus.filter((rm) => roleIds.has(rm.roleId)).map((rm) => rm.menuId),
    );
    permissions = db.menus
      .filter((m) => allowedMenuIds.has(m.id) && m.status === 1 && m.permissionKey)
      .map((m) => m.permissionKey);
  }

  const dataScope = computeEffectiveDataScope({ user, roles, isSuperAdmin });

  return {
    user,
    roles,
    roleCodes,
    isSuperAdmin,
    permissions: Array.from(new Set(permissions)),
    dataScope,
  };
}

function serializeUser(user: UserRecord) {
  const db = getDb();
  const roleIds = db.userRoles.filter((ur) => ur.userId === user.id).map((ur) => ur.roleId);
  const roles = db.roles
    .filter((r) => roleIds.includes(r.id) && !r.deletedAt)
    .map((r) => ({ id: r.id, roleName: r.roleName, roleCode: r.roleCode }));
  const dept =
    user.deptId !== null
      ? db.depts.find((d) => d.id === user.deptId && !d.deletedAt)
      : undefined;

  return {
    id: user.id,
    username: user.username,
    nickname: user.nickname,
    phone: user.phone,
    email: user.email,
    gender: user.gender,
    status: user.status,
    deptId: dept ? dept.id : null,
    deptName: dept ? dept.deptName : '',
    remark: user.remark,
    roleIds,
    roles,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

function inferActionName(method: string, pathStr: string): string {
  if (pathStr.includes('/auth/login')) return '账号登录';
  if (pathStr.includes('/auth/logout')) return '退出登录';
  if (pathStr.includes('/auth/password')) return '修改本人密码';
  if (pathStr.includes('/auth/profile')) return '更新个人资料';
  if (pathStr.includes('/users/export')) return '导出用户 CSV';
  if (pathStr.includes('/users') && pathStr.endsWith('/status')) return '切换用户状态';
  if (pathStr.includes('/users') && pathStr.endsWith('/roles')) return '分配用户角色';
  if (pathStr.includes('/users') && pathStr.endsWith('/password')) return '重置用户密码';
  if (pathStr.includes('/roles') && pathStr.endsWith('/data-scope')) return '配置角色数据权限';
  if (pathStr.includes('/roles') && pathStr.endsWith('/menus')) return '分配角色权限';
  if (pathStr.startsWith('/api/v1/users')) {
    return method === 'POST' ? '新增用户' : method === 'PUT' ? '编辑用户' : '删除用户';
  }
  if (pathStr.startsWith('/api/v1/roles')) {
    return method === 'POST' ? '新增角色' : method === 'PUT' ? '编辑角色' : '删除角色';
  }
  if (pathStr.startsWith('/api/v1/menus')) {
    return method === 'POST' ? '新增菜单' : method === 'PUT' ? '编辑菜单' : '删除菜单';
  }
  if (pathStr.startsWith('/api/v1/depts')) {
    return method === 'POST' ? '新增部门' : method === 'PUT' ? '编辑部门' : '删除部门';
  }
  if (pathStr.startsWith('/api/v1/dicts') && pathStr.includes('/items')) {
    return method === 'POST' ? '新增字典项' : method === 'PUT' ? '编辑字典项' : '删除字典项';
  }
  if (pathStr.includes('/logs/export')) return '导出操作日志 CSV';
  if (pathStr.includes('/login-logs/export')) return '导出登录日志 CSV';
  if (pathStr.startsWith('/api/v1/configs')) {
    return method === 'POST' ? '新增系统配置' : method === 'PUT' ? '更新系统配置' : '删除系统配置';
  }
  if (pathStr.includes('/notices/read-all')) return '全部标记公告已读';
  if (pathStr.includes('/notices') && pathStr.endsWith('/read')) return '阅读公告';
  if (pathStr.includes('/notices') && pathStr.endsWith('/status')) return '发布/撤回公告';
  if (pathStr.startsWith('/api/v1/notices')) {
    return method === 'POST' ? '新增公告' : method === 'PUT' ? '编辑公告' : '删除公告';
  }
  if (pathStr.includes('/sessions/user') && pathStr.endsWith('/revoke-all')) return '强退用户全部会话';
  if (pathStr.startsWith('/api/v1/auth/sessions') && method === 'DELETE') return '下线本人设备会话';
  if (pathStr.startsWith('/api/v1/sessions') && method === 'DELETE') return '强制下线会话';
  if (pathStr.includes('/ip-rules/test')) return '测试 IP 规则';
  if (pathStr.includes('/ip-rules') && pathStr.endsWith('/status')) return '启停 IP 规则';
  if (pathStr.startsWith('/api/v1/ip-rules')) {
    return method === 'POST' ? '新增 IP 规则' : method === 'PUT' ? '编辑 IP 规则' : '删除 IP 规则';
  }
  if (pathStr.includes('/jobs/logs/clear')) return '清空任务执行日志';
  if (pathStr.includes('/jobs') && pathStr.endsWith('/run')) return '手动执行定时任务';
  if (pathStr.includes('/jobs') && pathStr.endsWith('/status')) return '启停定时任务';
  if (pathStr.startsWith('/api/v1/jobs')) {
    return method === 'POST' ? '新增定时任务' : method === 'PUT' ? '编辑定时任务' : '删除定时任务';
  }
  if (pathStr.includes('/api-keys') && pathStr.endsWith('/rotate')) return '轮换 API 密钥';
  if (pathStr.includes('/api-keys') && pathStr.endsWith('/status')) return '启停 API 密钥';
  if (pathStr.startsWith('/api/v1/api-keys')) {
    return method === 'POST' ? '创建 API 密钥' : method === 'PUT' ? '编辑 API 密钥' : '删除 API 密钥';
  }
  if (pathStr.includes('/webhooks/deliveries/clear')) return '清空 Webhook 投递日志';
  if (pathStr.includes('/webhooks/deliveries/') && pathStr.endsWith('/retry')) return '重试 Webhook 投递';
  if (pathStr.includes('/webhooks') && pathStr.endsWith('/rotate-secret')) return '轮换 Webhook 密钥';
  if (pathStr.includes('/webhooks') && pathStr.endsWith('/test')) return '测试发送 Webhook';
  if (pathStr.includes('/webhooks') && pathStr.endsWith('/status')) return '启停 Webhook 订阅';
  if (pathStr.startsWith('/api/v1/webhooks')) {
    return method === 'POST' ? '新增 Webhook' : method === 'PUT' ? '编辑 Webhook' : '删除 Webhook';
  }
  if (pathStr.startsWith('/api/v1/dicts')) {
    return method === 'POST' ? '新增字典类型' : method === 'PUT' ? '编辑字典类型' : '删除字典类型';
  }
  return `${method} ${pathStr}`;
}

function appendOperationLog(
  req: Request,
  statusCode: number,
  durationMs: number,
  overrideUser?: { id: number; username: string; nickname: string },
  overrideAction?: string,
) {
  const db = getDb();
  const actor = overrideUser ?? (req.auth ? { id: req.auth.user.id, username: req.auth.user.username, nickname: req.auth.user.nickname } : null);
  const fullPath = `${req.baseUrl}${req.path}`;
  const rawParams =
    req.method === 'GET' ? maskSensitive(req.query) : maskSensitive(req.body ?? {});

  let paramsStr = '{}';
  try {
    paramsStr = JSON.stringify(rawParams);
  } catch {
    paramsStr = '{}';
  }

  db.seq.operationLogs += 1;
  db.operationLogs.push({
    id: db.seq.operationLogs,
    userId: actor?.id ?? 0,
    username: actor?.username ?? (typeof req.body?.username === 'string' ? req.body.username : 'anonymous'),
    nickname: actor?.nickname ?? '未登录访客',
    ip: getClientIp(req),
    method: req.method,
    path: fullPath,
    action: overrideAction ?? req.logMeta?.action ?? inferActionName(req.method, fullPath),
    params: paramsStr.slice(0, 1000),
    statusCode,
    durationMs: Math.max(1, Math.round(durationMs)),
    userAgent: String(req.headers['user-agent'] ?? '').slice(0, 300),
    createdAt: new Date().toISOString(),
  });

  // Cap stored audit logs according to dynamic system config
  const retentionCap = getConfigNumber('sys.log.retentionCap', 2000, 200, 10000);
  if (db.operationLogs.length > retentionCap) {
    db.operationLogs = db.operationLogs.slice(-retentionCap);
  }
  persistDb(db);
}

function appendLoginLog(
  req: Request,
  status: LoginLogStatus,
  message: string,
  username: string,
  user?: UserRecord | null,
) {
  const db = getDb();
  const ua = String(req.headers['user-agent'] ?? '').slice(0, 300);
  const { browser, os } = parseUserAgentSummary(ua);
  db.seq.loginLogs += 1;
  db.loginLogs.push({
    id: db.seq.loginLogs,
    userId: user ? user.id : null,
    username: user ? user.username : username.slice(0, 50),
    nickname: user ? user.nickname : '',
    deptId: user ? (user.deptId ?? null) : null,
    ip: getClientIp(req),
    userAgent: ua,
    browser,
    os,
    status,
    message,
    createdAt: new Date().toISOString(),
  });
  const retentionCap = getConfigNumber('sys.log.retentionCap', 2000, 200, 10000);
  if (db.loginLogs.length > retentionCap) {
    db.loginLogs = db.loginLogs.slice(-retentionCap);
  }
  persistDb(db);
}

function operationLogMiddleware(req: Request, res: Response, next: NextFunction) {
  const startedAt = Date.now();
  res.on('finish', () => {
    const fullPath = `${req.baseUrl}${req.path}`;
    const shouldLog =
      ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) ||
      fullPath.endsWith('/users/export') ||
      fullPath.endsWith('/logs/export') ||
      fullPath.endsWith('/login-logs/export');
    if (!shouldLog) return;
    appendOperationLog(req, res.statusCode, Date.now() - startedAt);
  });
  next();
}

function requireAuth(req: Request, res: Response, next: NextFunction) {
  const apiKeyHeader = req.headers['x-api-key'];
  const rawApiKey = Array.isArray(apiKeyHeader) ? apiKeyHeader[0]?.trim() : apiKeyHeader?.trim();
  if (rawApiKey) {
    if (!rawApiKey.startsWith('gsk_') || rawApiKey.length < 20) {
      sendResponse(res, 401, 'API 密钥格式无效', null);
      return;
    }
    const db = getDb();
    const candidateHash = hashApiKey(rawApiKey);
    const matched = db.apiKeys.find((k) => timingSafeEqualHex(k.keyHash, candidateHash));
    if (!matched) {
      sendResponse(res, 401, 'API 密钥无效或已被删除', null);
      return;
    }
    if (matched.status !== 1) {
      sendResponse(res, 401, 'API 密钥已停用或吊销', null);
      return;
    }
    if (matched.expiresAt && new Date(matched.expiresAt).getTime() <= Date.now()) {
      sendResponse(res, 401, 'API 密钥已过期', null);
      return;
    }
    const clientIp = normalizeIp(getClientIp(req));
    if (matched.allowedIps.length > 0 && !matched.allowedIps.some((rule) => matchIpRule(clientIp, rule))) {
      sendResponse(res, 403, `当前来源 IP（${clientIp}）不在该 API 密钥允许的访问名单内`, null);
      return;
    }
    const details = getUserAuthDetails(matched.ownerId);
    if (!details || details.user.status !== 1) {
      sendResponse(res, 401, 'API 密钥所属账号不存在或已被禁用', null);
      return;
    }
    // Least privilege: API key requests never inherit super_admin bypass; strictly intersect scopes & owner permissions.
    const scopedPermissions = matched.scopes.filter(
      (scope) => details.isSuperAdmin || details.permissions.includes(scope),
    );
    matched.usageCount += 1;
    matched.lastUsedAt = new Date().toISOString();
    matched.lastUsedIp = clientIp;
    persistDb(db);

    req.auth = {
      ...details,
      isSuperAdmin: false,
      permissions: scopedPermissions,
      tokenJti: `apikey:${matched.keyPrefix}`,
    };
    next();
    return;
  }

  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    sendResponse(res, 401, '未登录或登录状态已失效', null);
    return;
  }
  const token = authHeader.slice(7).trim();
  const payload = verifyJwt(token);
  if (!payload || revokedTokens.has(payload.jti)) {
    sendResponse(res, 401, '登录令牌无效或已过期，请重新登录', null);
    return;
  }

  const db = getDb();
  const session = db.sessions.find((s) => s.jti === payload.jti);
  if (session) {
    if (session.status === 'revoked' || new Date(session.expiresAt).getTime() <= Date.now()) {
      sendResponse(res, 401, '当前会话已被强制下线或已过期，请重新登录', null);
      return;
    }
    const lastMs = new Date(session.lastActiveAt).getTime();
    if (Date.now() - lastMs > 60_000) {
      session.lastActiveAt = new Date().toISOString();
      persistDb(db);
    }
  }

  const details = getUserAuthDetails(payload.sub);
  if (!details || details.user.status !== 1) {
    sendResponse(res, 401, '账号不存在或已被禁用', null);
    return;
  }

  req.auth = { ...details, tokenJti: payload.jti };
  next();
}

function requirePermission(permissionKey: string) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.auth) {
      sendResponse(res, 401, '未登录或登录状态已失效', null);
      return;
    }
    if (req.auth.isSuperAdmin || req.auth.permissions.includes(permissionKey)) {
      next();
      return;
    }
    sendResponse(res, 403, `权限不足，缺少权限标识：${permissionKey}`, null);
  };
}

function getFilteredUsers(query: Request['query'], auth: AuthContext) {
  const db = getDb();
  const keyword = String(query.keyword ?? '').trim().toLowerCase();
  const statusStr = String(query.status ?? '').trim();
  const roleIdNum = query.roleId ? Number(query.roleId) : null;
  const deptIdNum = query.deptId ? Number(query.deptId) : null;
  const queryDeptIds =
    deptIdNum && Number.isFinite(deptIdNum)
      ? collectDeptDescendantIds(db.depts, deptIdNum)
      : null;

  return db.users
    .filter((u) => !u.deletedAt)
    .filter((u) => canAccessUserByScope(auth.dataScope, auth.user.id, u))
    .filter((u) => {
      if (keyword) {
        const hit =
          u.username.toLowerCase().includes(keyword) ||
          u.nickname.toLowerCase().includes(keyword) ||
          u.email.toLowerCase().includes(keyword) ||
          u.phone.toLowerCase().includes(keyword);
        if (!hit) return false;
      }
      if (statusStr === '0' || statusStr === '1') {
        if (u.status !== Number(statusStr)) return false;
      }
      if (roleIdNum && Number.isFinite(roleIdNum)) {
        const hasRole = db.userRoles.some((ur) => ur.userId === u.id && ur.roleId === roleIdNum);
        if (!hasRole) return false;
      }
      if (queryDeptIds) {
        if (u.deptId === null || !queryDeptIds.has(u.deptId)) return false;
      }
      return true;
    })
    .sort((a, b) => b.id - a.id);
}

// ---------- Validation Schemas ----------
const loginSchema = z.object({
  username: z.string().trim().min(1, '请输入用户名').max(50),
  password: z.string().min(1, '请输入密码').max(100),
});

const passwordStrengthSchema = z
  .string()
  .min(6, '密码长度至少为 6 位')
  .max(64, '密码长度不能超过 64 位');

const createUserSchema = z.object({
  username: z.string().trim().min(3, '用户名至少 3 个字符').max(32, '用户名最多 32 个字符').regex(/^[a-zA-Z0-9_.-]+$/, '用户名仅支持字母、数字、下划线、点或短横线'),
  password: passwordStrengthSchema,
  nickname: z.string().trim().min(1, '请输入昵称').max(40),
  phone: z.string().trim().max(20).optional().default(''),
  email: z.string().trim().email('邮箱格式不正确').or(z.literal('')).optional().default(''),
  gender: z.enum(['0', '1', '2']).optional().default('0'),
  status: z.union([z.literal(0), z.literal(1)]).optional().default(1),
  deptId: z.number().int().positive().nullable().optional().default(null),
  remark: z.string().trim().max(200).optional().default(''),
  roleIds: z.array(z.number().int().positive()).optional().default([]),
});

const updateUserSchema = z.object({
  nickname: z.string().trim().min(1, '请输入昵称').max(40),
  phone: z.string().trim().max(20).optional().default(''),
  email: z.string().trim().email('邮箱格式不正确').or(z.literal('')).optional().default(''),
  gender: z.enum(['0', '1', '2']).optional().default('0'),
  status: z.union([z.literal(0), z.literal(1)]),
  deptId: z.number().int().positive().nullable().optional(),
  remark: z.string().trim().max(200).optional().default(''),
});

const deptSchema = z.object({
  parentId: z.number().int().min(0).default(0),
  deptName: z.string().trim().min(1, '请输入部门名称').max(50),
  deptCode: z
    .string()
    .trim()
    .min(2, '部门编码至少 2 个字符')
    .max(40)
    .regex(/^[a-zA-Z0-9_-]+$/, '部门编码仅支持字母、数字、下划线和短横线'),
  leader: z.string().trim().max(40).optional().default(''),
  phone: z.string().trim().max(20).optional().default(''),
  sort: z.number().int().min(0).max(9999).default(1),
  status: z.union([z.literal(0), z.literal(1)]).default(1),
  remark: z.string().trim().max(200).optional().default(''),
});

const roleSchema = z.object({
  roleName: z.string().trim().min(1, '请输入角色名称').max(40),
  roleCode: z.string().trim().min(2, '角色编码至少 2 个字符').max(40).regex(/^[a-zA-Z0-9_]+$/, '角色编码仅支持字母、数字和下划线'),
  sort: z.number().int().min(0).max(9999).default(1),
  status: z.union([z.literal(0), z.literal(1)]).default(1),
  remark: z.string().trim().max(200).optional().default(''),
});

const menuSchema = z.object({
  parentId: z.number().int().min(0).default(0),
  name: z.string().trim().min(1, '请输入菜单名称').max(40),
  type: z.enum(['directory', 'menu', 'button']),
  path: z.string().trim().max(120).optional().default(''),
  component: z.string().trim().max(120).optional().default(''),
  icon: z.string().trim().max(40).optional().default(''),
  permissionKey: z.string().trim().max(80).optional().default(''),
  sort: z.number().int().min(0).max(9999).default(1),
  hidden: z.boolean().optional().default(false),
  keepAlive: z.boolean().optional().default(false),
  status: z.union([z.literal(0), z.literal(1)]).default(1),
});

const dictTypeSchema = z.object({
  dictCode: z.string().trim().min(2, '字典编码至少 2 个字符').max(60).regex(/^[a-zA-Z0-9_]+$/, '字典编码仅支持字母、数字和下划线'),
  dictName: z.string().trim().min(1, '请输入字典名称').max(60),
  status: z.union([z.literal(0), z.literal(1)]).default(1),
  remark: z.string().trim().max(200).optional().default(''),
});

const dictItemSchema = z.object({
  label: z.string().trim().min(1, '请输入字典标签').max(60),
  value: z.string().trim().min(1, '请输入字典值').max(60),
  sort: z.number().int().min(0).max(9999).default(1),
  status: z.union([z.literal(0), z.literal(1)]).default(1),
  tagStyle: z.enum(['default', 'success', 'warning', 'danger', 'info', 'muted']).optional().default('default'),
});

const configSchema = z.object({
  configKey: z
    .string()
    .trim()
    .min(2, '配置键名至少 2 个字符')
    .max(80)
    .regex(/^[a-zA-Z0-9._-]+$/, '配置键名仅支持字母、数字、点、下划线和短横线'),
  configName: z.string().trim().min(1, '请输入配置名称').max(60),
  configValue: z.string().max(500),
  group: z.enum(['site', 'security', 'system']).default('system'),
  valueType: z.enum(['string', 'number', 'boolean', 'select']).default('string'),
  remark: z.string().trim().max(200).optional().default(''),
});

const noticeSchema = z.object({
  title: z.string().trim().min(2, '标题至少 2 个字符').max(120, '标题最多 120 个字符'),
  content: z.string().trim().min(1, '请输入公告内容').max(5000, '内容最多 5000 字'),
  type: z.enum(['notice', 'announcement', 'alert']).default('notice'),
  level: z.enum(['normal', 'important', 'urgent']).default('normal'),
  targetType: z.enum(['all', 'dept']).default('all'),
  targetDeptIds: z.array(z.number().int().positive()).optional().default([]),
  status: z.union([z.literal(0), z.literal(1)]).optional().default(0),
});

function validatePasswordPolicy(password: string): string | null {
  const minLen = getConfigNumber('sys.security.passwordMinLength', 6, 6, 32);
  if (password.length < minLen) {
    return `密码长度至少为 ${minLen} 位（按系统安全策略）`;
  }
  if (password.length > 64) {
    return '密码长度不能超过 64 位';
  }
  return null;
}

function getFilteredLogs(query: Request['query'], auth: AuthContext) {
  const db = getDb();
  const username = String(query.username ?? '').trim().toLowerCase();
  const pathFilter = String(query.path ?? '').trim().toLowerCase();
  const methodFilter = String(query.method ?? '').trim().toUpperCase();
  const statusFilter = String(query.statusCode ?? '').trim();
  const startDate = String(query.startDate ?? '').trim();
  const endDate = String(query.endDate ?? '').trim();
  const userById = new Map(db.users.map((u) => [u.id, u]));

  return db.operationLogs
    .filter((log) => {
      if (!auth.dataScope.isAll) {
        if (auth.dataScope.includeSelf && log.userId === auth.user.id) {
          // allowed
        } else {
          const actor = userById.get(log.userId);
          if (!actor || !canAccessUserByScope(auth.dataScope, auth.user.id, actor)) {
            return false;
          }
        }
      }
      if (
        username &&
        !log.username.toLowerCase().includes(username) &&
        !log.nickname.toLowerCase().includes(username)
      ) {
        return false;
      }
      if (
        pathFilter &&
        !log.path.toLowerCase().includes(pathFilter) &&
        !log.action.toLowerCase().includes(pathFilter)
      ) {
        return false;
      }
      if (methodFilter && log.method !== methodFilter) {
        return false;
      }
      if (statusFilter && String(log.statusCode) !== statusFilter) {
        return false;
      }
      if (startDate && log.createdAt.slice(0, 10) < startDate) {
        return false;
      }
      if (endDate && log.createdAt.slice(0, 10) > endDate) {
        return false;
      }
      return true;
    })
    .sort((a, b) => b.id - a.id);
}

export function createApiRouter() {
  const router = express.Router();
  router.use(operationLogMiddleware);

  // Enforce IP allow/deny rules before authentication (skipping public site config)
  router.use((req, res, next) => {
    if (req.path === '/public/site-config' && req.method === 'GET') {
      next();
      return;
    }
    const db = getDb();
    const clientIp = normalizeIp(getClientIp(req));
    const evalResult = evaluateIpRules(clientIp, db.ipRules);
    if (evalResult.matchedRule) {
      const nowIso = new Date().toISOString();
      const prevHitMs = evalResult.matchedRule.lastHitAt
        ? new Date(evalResult.matchedRule.lastHitAt).getTime()
        : 0;
      evalResult.matchedRule.hitCount += 1;
      evalResult.matchedRule.lastHitAt = nowIso;
      if (!evalResult.allowed || Date.now() - prevHitMs > 60_000) {
        persistDb(db);
      }
    }
    if (!evalResult.allowed) {
      sendResponse(res, 403, `您的 IP 地址（${clientIp}）已被系统安全策略限制访问`, null);
      return;
    }
    next();
  });

  // ==================== PUBLIC SITE CONFIG ====================
  router.get('/public/site-config', (_req, res) => {
    sendResponse(res, 200, 'success', {
      siteName: getConfigValue('sys.site.name', 'go-shadcn-admin'),
      siteSubtitle: getConfigValue('sys.site.subtitle', '企业通用后台管理平台'),
      defaultRange: getConfigValue('sys.ui.defaultRange', '7d') === '30d' ? '30d' : '7d',
      passwordMinLength: getConfigNumber('sys.security.passwordMinLength', 6, 6, 32),
    });
  });

  // ==================== AUTH (Public & Authenticated) ====================
  router.post('/auth/login', (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      sendResponse(res, 400, parsed.error.issues[0]?.message ?? '参数校验失败', null);
      return;
    }

    const { username, password } = parsed.data;
    const key = `${username.toLowerCase()}|${getClientIp(req)}`;
    const lockInfo = loginFailures.get(key);
    const now = Date.now();
    const db = getDb();
    const userCandidate = db.users.find((u) => u.username === username && !u.deletedAt) ?? null;

    if (lockInfo && lockInfo.lockedUntil > now) {
      const waitMin = Math.ceil((lockInfo.lockedUntil - now) / 60000);
      appendLoginLog(req, 'locked', `账号临时锁定中（剩余 ${waitMin} 分钟）`, username, userCandidate);
      sendResponse(res, 429, `密码连续错误次数过多，请 ${waitMin} 分钟后再试`, null);
      return;
    }

    const maxAttempts = getConfigNumber('sys.security.loginMaxAttempts', LOGIN_MAX_ATTEMPTS, 3, 20);
    const lockMinutes = getConfigNumber('sys.security.loginLockMinutes', LOGIN_LOCK_MINUTES, 1, 120);
    const expireHours = getConfigNumber('sys.security.jwtExpireHours', 8, 1, 168);

    const user = userCandidate;
    if (!user || !verifyPassword(password, user.passwordHash)) {
      const nextCount = (lockInfo?.count ?? 0) + 1;
      if (nextCount >= maxAttempts) {
        loginFailures.set(key, {
          count: 0,
          lockedUntil: now + lockMinutes * 60_000,
        });
        appendLoginLog(
          req,
          'locked',
          `连续失败 ${maxAttempts} 次，触发临时锁定 ${lockMinutes} 分钟`,
          username,
          user,
        );
        sendResponse(res, 429, `连续失败 ${maxAttempts} 次，账号已临时锁定 ${lockMinutes} 分钟`, null);
      } else {
        loginFailures.set(key, { count: nextCount, lockedUntil: 0 });
        appendLoginLog(
          req,
          'failed',
          user ? `密码错误（剩余 ${maxAttempts - nextCount} 次机会）` : '用户名或密码错误（账号不存在）',
          username,
          user,
        );
        sendResponse(res, 401, `用户名或密码错误（剩余 ${maxAttempts - nextCount} 次机会）`, null);
      }
      return;
    }

    if (user.status !== 1) {
      appendLoginLog(req, 'disabled', '账号已被禁用，拒绝登录', username, user);
      sendResponse(res, 403, '该账号已被禁用，请联系管理员', null);
      return;
    }

    loginFailures.delete(key);
    const { token, expiresIn, jti } = signJwt(user.id, user.username, expireHours);
    const nowIso = new Date().toISOString();
    const expiresIso = new Date(Date.now() + expiresIn * 1000).toISOString();
    const ua = String(req.headers['user-agent'] ?? '').slice(0, 300);
    const { browser, os } = parseUserAgentSummary(ua);
    db.sessions.push({
      jti,
      userId: user.id,
      username: user.username,
      nickname: user.nickname,
      deptId: user.deptId ?? null,
      ip: getClientIp(req),
      userAgent: ua,
      browser,
      os,
      loginAt: nowIso,
      lastActiveAt: nowIso,
      expiresAt: expiresIso,
      revokedAt: null,
      revokedBy: null,
      status: 'active',
    });
    if (db.sessions.length > 500) {
      db.sessions = db.sessions.slice(-500);
    }
    appendLoginLog(req, 'success', '登录成功', user.username, user);
    persistDb(db);

    req.logMeta = { action: '账号登录' };
    // Attach minimal auth info so operation log records actual user
    const details = getUserAuthDetails(user.id);
    if (details) {
      req.auth = { ...details, tokenJti: jti };
    }

    sendResponse(res, 200, '登录成功', {
      token,
      expiresIn,
      user: serializeUser(user),
    });
  });

  // Require JWT for all subsequent routes
  router.use(requireAuth);

  router.post('/auth/logout', (req, res) => {
    if (req.auth?.tokenJti) {
      revokedTokens.add(req.auth.tokenJti);
      const db = getDb();
      const session = db.sessions.find((s) => s.jti === req.auth!.tokenJti);
      if (session && session.status === 'active') {
        session.status = 'revoked';
        session.revokedAt = new Date().toISOString();
        session.revokedBy = req.auth.user.username;
      }
      appendLoginLog(req, 'logout', '主动退出登录', req.auth.user.username, req.auth.user);
      persistDb(db);
    }
    sendResponse(res, 200, '已退出登录', null);
  });

  router.get('/auth/profile', (req, res) => {
    const db = getDb();
    const auth = req.auth!;
    const allowedMenuIds = new Set<number>();

    if (auth.isSuperAdmin) {
      for (const m of db.menus) {
        if (m.status === 1 && m.type !== 'button') {
          allowedMenuIds.add(m.id);
        }
      }
    } else {
      const roleIds = new Set(auth.roles.map((r) => r.id));
      const directMenuIds = db.roleMenus
        .filter((rm) => roleIds.has(rm.roleId))
        .map((rm) => rm.menuId);
      const menuById = new Map(db.menus.map((m) => [m.id, m]));
      for (const id of directMenuIds) {
        let cur = menuById.get(id);
        while (cur) {
          if (cur.status === 1 && cur.type !== 'button') {
            allowedMenuIds.add(cur.id);
          }
          if (cur.parentId === 0) break;
          cur = menuById.get(cur.parentId);
        }
      }
    }

    const visibleMenus = db.menus.filter((m) => allowedMenuIds.has(m.id));
    const menuTree = buildMenuTree(visibleMenus, 0);

    sendResponse(res, 200, 'success', {
      user: serializeUser(auth.user),
      roles: auth.roles.map((r) => ({ id: r.id, roleName: r.roleName, roleCode: r.roleCode })),
      isSuperAdmin: auth.isSuperAdmin,
      permissions: auth.permissions,
      menus: menuTree,
      dataScope: serializeDataScope(auth.dataScope),
    });
  });

  router.put('/auth/profile', (req, res) => {
    const schema = z.object({
      nickname: z.string().trim().min(1, '请输入昵称').max(40),
      phone: z.string().trim().max(20).optional().default(''),
      email: z.string().trim().email('邮箱格式不正确').or(z.literal('')).optional().default(''),
      gender: z.enum(['0', '1', '2']).optional().default('0'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      sendResponse(res, 400, parsed.error.issues[0]?.message ?? '参数校验失败', null);
      return;
    }
    const db = getDb();
    const user = db.users.find((u) => u.id === req.auth!.user.id && !u.deletedAt);
    if (!user) {
      sendResponse(res, 404, '用户不存在', null);
      return;
    }
    user.nickname = parsed.data.nickname;
    user.phone = parsed.data.phone;
    user.email = parsed.data.email;
    user.gender = parsed.data.gender;
    user.updatedAt = new Date().toISOString();
    persistDb(db);
    sendResponse(res, 200, '个人资料已更新', serializeUser(user));
  });

  router.put('/auth/password', (req, res) => {
    const schema = z.object({
      oldPassword: z.string().min(1, '请输入旧密码'),
      newPassword: passwordStrengthSchema,
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      sendResponse(res, 400, parsed.error.issues[0]?.message ?? '参数校验失败', null);
      return;
    }
    const policyErr = validatePasswordPolicy(parsed.data.newPassword);
    if (policyErr) {
      sendResponse(res, 400, policyErr, null);
      return;
    }
    const db = getDb();
    const user = db.users.find((u) => u.id === req.auth!.user.id && !u.deletedAt);
    if (!user) {
      sendResponse(res, 404, '用户不存在', null);
      return;
    }
    if (!verifyPassword(parsed.data.oldPassword, user.passwordHash)) {
      sendResponse(res, 400, '原密码校验失败', null);
      return;
    }
    user.passwordHash = hashPassword(parsed.data.newPassword);
    user.updatedAt = new Date().toISOString();
    persistDb(db);
    sendResponse(res, 200, '密码修改成功', null);
  });

  // ==================== DASHBOARD ====================
  router.get('/dashboard/summary', (req, res) => {
    const db = getDb();
    const range = req.query.range === '30d' ? '30d' : '7d';
    const daysCount = range === '30d' ? 30 : 7;

    const activeUsersList = db.users.filter((u) => !u.deletedAt);
    const totalUsers = activeUsersList.length;
    const enabledUsers = activeUsersList.filter((u) => u.status === 1).length;
    const activeRolesList = db.roles.filter((r) => !r.deletedAt);
    const totalRoles = activeRolesList.length;

    const todayKey = new Date().toISOString().slice(0, 10);
    const todayOperations = db.operationLogs.filter((l) => l.createdAt.slice(0, 10) === todayKey).length;

    // Daily trend
    const buckets = new Map<string, number>();
    const labels: string[] = [];
    for (let i = daysCount - 1; i >= 0; i -= 1) {
      const d = new Date();
      d.setUTCDate(d.getUTCDate() - i);
      const key = d.toISOString().slice(0, 10);
      buckets.set(key, 0);
      labels.push(key);
    }
    for (const log of db.operationLogs) {
      const dayKey = log.createdAt.slice(0, 10);
      if (buckets.has(dayKey)) {
        buckets.set(dayKey, (buckets.get(dayKey) ?? 0) + 1);
      }
    }
    const trend = labels.map((date) => ({
      date,
      label: date.slice(5), // MM-DD
      count: buckets.get(date) ?? 0,
    }));

    // Role distribution
    const userIdSet = new Set(activeUsersList.map((u) => u.id));
    const roleDistribution = activeRolesList.map((r) => {
      const count = db.userRoles.filter((ur) => ur.roleId === r.id && userIdSet.has(ur.userId)).length;
      return {
        roleId: r.id,
        roleName: r.roleName,
        roleCode: r.roleCode,
        count,
      };
    });

    const userById = new Map(db.users.map((u) => [u.id, u]));
    const scopedLogs = req.auth!.dataScope.isAll
      ? db.operationLogs
      : db.operationLogs.filter((log) => {
          if (req.auth!.dataScope.includeSelf && log.userId === req.auth!.user.id) return true;
          const actor = userById.get(log.userId);
          return Boolean(actor && canAccessUserByScope(req.auth!.dataScope, req.auth!.user.id, actor));
        });

    const recentLogs = [...scopedLogs]
      .sort((a, b) => b.id - a.id)
      .slice(0, 10);

    sendResponse(res, 200, 'success', {
      range,
      stats: {
        totalUsers,
        enabledUsers,
        totalRoles,
        todayOperations,
      },
      trend,
      roleDistribution,
      recentLogs,
    });
  });

  // ==================== DICT BATCH (For authenticated dropdowns) ====================
  router.get('/dicts/batch', (req, res) => {
    const db = getDb();
    const codesParam = String(req.query.codes ?? '').trim();
    const codes = codesParam
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const result: Record<string, typeof db.dictItems> = {};
    for (const code of codes) {
      result[code] = db.dictItems
        .filter((item) => item.dictCode === code && item.status === 1)
        .sort((a, b) => a.sort - b.sort || a.id - b.id);
    }
    sendResponse(res, 200, 'success', result);
  });

  // ==================== USERS ====================
  router.get('/users/export', requirePermission('system:user:export'), (req, res) => {
    const matched = getFilteredUsers(req.query, req.auth!);
    const header = ['用户名', '昵称', '所属部门', '角色', '邮箱', '手机号', '状态', '创建时间'];
    const lines = [header.map(sanitizeCsvCell).join(',')];

    for (const u of matched) {
      const serialized = serializeUser(u);
      const roleText = serialized.roles.map((r) => r.roleName).join(' / ') || '-';
      const statusText = serialized.status === 1 ? '启用' : '禁用';
      lines.push(
        [
          serialized.username,
          serialized.nickname,
          serialized.deptName || '-',
          roleText,
          serialized.email,
          serialized.phone,
          statusText,
          serialized.createdAt,
        ]
          .map(sanitizeCsvCell)
          .join(','),
      );
    }

    const csv = `\uFEFF${lines.join('\r\n')}`;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="users-export.csv"');
    res.status(200).send(csv);
  });

  router.get('/users', requirePermission('system:user:list'), (req, res) => {
    const { page, pageSize } = parsePagination(req.query);
    const matched = getFilteredUsers(req.query, req.auth!);
    const start = (page - 1) * pageSize;
    const paged = matched.slice(start, start + pageSize).map(serializeUser);
    sendResponse(res, 200, 'success', paged, matched.length);
  });

  router.post('/users', requirePermission('system:user:create'), (req, res) => {
    const parsed = createUserSchema.safeParse(req.body);
    if (!parsed.success) {
      sendResponse(res, 400, parsed.error.issues[0]?.message ?? '参数校验失败', null);
      return;
    }
    const policyErr = validatePasswordPolicy(parsed.data.password);
    if (policyErr) {
      sendResponse(res, 400, policyErr, null);
      return;
    }
    const db = getDb();
    const exists = db.users.some((u) => u.username === parsed.data.username && !u.deletedAt);
    if (exists) {
      sendResponse(res, 409, '用户名已存在', null);
      return;
    }

    // Prevent non-super_admin from assigning super_admin role
    const superRole = db.roles.find((r) => r.roleCode === 'super_admin');
    if (
      !req.auth!.isSuperAdmin &&
      superRole &&
      parsed.data.roleIds.includes(superRole.id)
    ) {
      sendResponse(res, 403, '仅超级管理员可授予超级管理员角色', null);
      return;
    }

    if (
      parsed.data.deptId !== null &&
      !db.depts.some((d) => d.id === parsed.data.deptId && !d.deletedAt)
    ) {
      sendResponse(res, 400, '所选部门不存在', null);
      return;
    }
    if (!req.auth!.dataScope.isAll) {
      if (parsed.data.deptId === null || !req.auth!.dataScope.allowedDeptIds.has(parsed.data.deptId)) {
        sendResponse(res, 403, '无权在当前数据权限范围外的部门创建用户', null);
        return;
      }
    }

    const now = new Date().toISOString();
    db.seq.users += 1;
    const newUser: UserRecord = {
      id: db.seq.users,
      username: parsed.data.username,
      passwordHash: hashPassword(parsed.data.password),
      nickname: parsed.data.nickname,
      phone: parsed.data.phone,
      email: parsed.data.email,
      gender: parsed.data.gender,
      status: parsed.data.status,
      deptId: parsed.data.deptId,
      remark: parsed.data.remark,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    };
    db.users.push(newUser);

    const validRoleIds = Array.from(new Set(parsed.data.roleIds)).filter((rid) =>
      db.roles.some((r) => r.id === rid && !r.deletedAt),
    );
    for (const rid of validRoleIds) {
      db.userRoles.push({ userId: newUser.id, roleId: rid });
    }
    persistDb(db);
    dispatchWebhookEvent(
      'user.created',
      { id: newUser.id, username: newUser.username, nickname: newUser.nickname, status: newUser.status, deptId: newUser.deptId },
      req.auth!.user.username,
    );
    sendResponse(res, 200, '用户创建成功', serializeUser(newUser));
  });

  router.put('/users/:id', requirePermission('system:user:update'), (req, res) => {
    const id = Number(req.params.id);
    const parsed = updateUserSchema.safeParse(req.body);
    if (!parsed.success) {
      sendResponse(res, 400, parsed.error.issues[0]?.message ?? '参数校验失败', null);
      return;
    }
    const db = getDb();
    const user = db.users.find((u) => u.id === id && !u.deletedAt);
    if (!user) {
      sendResponse(res, 404, '用户不存在', null);
      return;
    }
    if (!canAccessUserByScope(req.auth!.dataScope, req.auth!.user.id, user)) {
      sendResponse(res, 403, '该用户不在当前角色的数据权限范围内', null);
      return;
    }
    const targetDetails = getUserAuthDetails(user.id);
    if (targetDetails?.isSuperAdmin && !req.auth!.isSuperAdmin) {
      sendResponse(res, 403, '超级管理员账号仅超管可操作', null);
      return;
    }
    if (
      typeof parsed.data.deptId !== 'undefined' &&
      parsed.data.deptId !== null &&
      !db.depts.some((d) => d.id === parsed.data.deptId && !d.deletedAt)
    ) {
      sendResponse(res, 400, '所选部门不存在', null);
      return;
    }
    if (
      !req.auth!.dataScope.isAll &&
      typeof parsed.data.deptId !== 'undefined' &&
      parsed.data.deptId !== null &&
      !req.auth!.dataScope.allowedDeptIds.has(parsed.data.deptId)
    ) {
      sendResponse(res, 403, '无权将用户移动至当前数据权限范围外的部门', null);
      return;
    }
    user.nickname = parsed.data.nickname;
    user.phone = parsed.data.phone;
    user.email = parsed.data.email;
    user.gender = parsed.data.gender;
    user.status = parsed.data.status;
    if (typeof parsed.data.deptId !== 'undefined') {
      user.deptId = parsed.data.deptId;
    }
    user.remark = parsed.data.remark;
    user.updatedAt = new Date().toISOString();
    persistDb(db);
    sendResponse(res, 200, '用户信息已更新', serializeUser(user));
  });

  router.delete('/users/:id', requirePermission('system:user:delete'), (req, res) => {
    const id = Number(req.params.id);
    if (id === req.auth!.user.id) {
      sendResponse(res, 400, '不可删除当前登录账号', null);
      return;
    }
    const db = getDb();
    const user = db.users.find((u) => u.id === id && !u.deletedAt);
    if (!user) {
      sendResponse(res, 404, '用户不存在', null);
      return;
    }
    if (!canAccessUserByScope(req.auth!.dataScope, req.auth!.user.id, user)) {
      sendResponse(res, 403, '该用户不在当前角色的数据权限范围内', null);
      return;
    }
    const targetDetails = getUserAuthDetails(user.id);
    if (targetDetails?.isSuperAdmin) {
      sendResponse(res, 403, '不可删除超级管理员账号', null);
      return;
    }
    user.deletedAt = new Date().toISOString();
    user.updatedAt = user.deletedAt;
    persistDb(db);
    sendResponse(res, 200, '用户已删除', null);
  });

  router.patch('/users/:id/status', requirePermission('system:user:status'), (req, res) => {
    const id = Number(req.params.id);
    const parsed = z.object({ status: z.union([z.literal(0), z.literal(1)]) }).safeParse(req.body);
    if (!parsed.success) {
      sendResponse(res, 400, '状态参数不合法', null);
      return;
    }
    if (id === req.auth!.user.id && parsed.data.status === 0) {
      sendResponse(res, 400, '不可禁用当前登录账号', null);
      return;
    }
    const db = getDb();
    const user = db.users.find((u) => u.id === id && !u.deletedAt);
    if (!user) {
      sendResponse(res, 404, '用户不存在', null);
      return;
    }
    if (!canAccessUserByScope(req.auth!.dataScope, req.auth!.user.id, user)) {
      sendResponse(res, 403, '该用户不在当前角色的数据权限范围内', null);
      return;
    }
    const targetDetails = getUserAuthDetails(user.id);
    if (targetDetails?.isSuperAdmin && !req.auth!.isSuperAdmin) {
      sendResponse(res, 403, '超级管理员账号仅超管可操作', null);
      return;
    }
    user.status = parsed.data.status;
    user.updatedAt = new Date().toISOString();
    if (user.status === 0) {
      revokeUserSessions(user.id, req.auth!.user.username);
    }
    persistDb(db);
    dispatchWebhookEvent(
      'user.status_changed',
      { id: user.id, username: user.username, status: user.status },
      req.auth!.user.username,
    );
    sendResponse(res, 200, user.status === 1 ? '已启用账号' : '已禁用账号', serializeUser(user));
  });

  router.put('/users/:id/roles', requirePermission('system:user:assign_role'), (req, res) => {
    const id = Number(req.params.id);
    const parsed = z.object({ roleIds: z.array(z.number().int().positive()) }).safeParse(req.body);
    if (!parsed.success) {
      sendResponse(res, 400, '角色 ID 列表格式错误', null);
      return;
    }
    const db = getDb();
    const user = db.users.find((u) => u.id === id && !u.deletedAt);
    if (!user) {
      sendResponse(res, 404, '用户不存在', null);
      return;
    }
    if (!canAccessUserByScope(req.auth!.dataScope, req.auth!.user.id, user)) {
      sendResponse(res, 403, '该用户不在当前角色的数据权限范围内', null);
      return;
    }
    const targetDetails = getUserAuthDetails(user.id);
    if (targetDetails?.isSuperAdmin && !req.auth!.isSuperAdmin) {
      sendResponse(res, 403, '超级管理员账号仅超管可操作', null);
      return;
    }
    const superRole = db.roles.find((r) => r.roleCode === 'super_admin');
    if (superRole && !req.auth!.isSuperAdmin && parsed.data.roleIds.includes(superRole.id)) {
      sendResponse(res, 403, '仅超级管理员可授予超级管理员角色', null);
      return;
    }
    db.userRoles = db.userRoles.filter((ur) => ur.userId !== user.id);
    const validIds = Array.from(new Set(parsed.data.roleIds)).filter((rid) =>
      db.roles.some((r) => r.id === rid && !r.deletedAt),
    );
    for (const rid of validIds) {
      db.userRoles.push({ userId: user.id, roleId: rid });
    }
    user.updatedAt = new Date().toISOString();
    persistDb(db);
    sendResponse(res, 200, '角色分配已保存', serializeUser(user));
  });

  router.put('/users/:id/password', requirePermission('system:user:reset_password'), (req, res) => {
    const id = Number(req.params.id);
    const parsed = z.object({ password: passwordStrengthSchema }).safeParse(req.body);
    if (!parsed.success) {
      sendResponse(res, 400, parsed.error.issues[0]?.message ?? '密码格式不正确', null);
      return;
    }
    const policyErr = validatePasswordPolicy(parsed.data.password);
    if (policyErr) {
      sendResponse(res, 400, policyErr, null);
      return;
    }
    const db = getDb();
    const user = db.users.find((u) => u.id === id && !u.deletedAt);
    if (!user) {
      sendResponse(res, 404, '用户不存在', null);
      return;
    }
    if (!canAccessUserByScope(req.auth!.dataScope, req.auth!.user.id, user)) {
      sendResponse(res, 403, '该用户不在当前角色的数据权限范围内', null);
      return;
    }
    const targetDetails = getUserAuthDetails(user.id);
    if (targetDetails?.isSuperAdmin && !req.auth!.isSuperAdmin) {
      sendResponse(res, 403, '超级管理员账号仅超管可操作', null);
      return;
    }
    user.passwordHash = hashPassword(parsed.data.password);
    user.updatedAt = new Date().toISOString();
    revokeUserSessions(user.id, req.auth!.user.username);
    persistDb(db);
    sendResponse(res, 200, '密码已重置，相关在线会话已强制下线', null);
  });

  // ==================== ROLES ====================
  router.get('/roles/options', (req, res) => {
    // Allow user management modal/filters to load role dropdown options
    if (
      !req.auth!.isSuperAdmin &&
      !req.auth!.permissions.includes('system:user:list') &&
      !req.auth!.permissions.includes('system:role:list')
    ) {
      sendResponse(res, 403, '权限不足', null);
      return;
    }
    const db = getDb();
    const options = db.roles
      .filter((r) => !r.deletedAt)
      .sort((a, b) => a.sort - b.sort || a.id - b.id)
      .map((r) => ({ id: r.id, roleName: r.roleName, roleCode: r.roleCode, status: r.status }));
    sendResponse(res, 200, 'success', options);
  });

  router.get('/roles', requirePermission('system:role:list'), (req, res) => {
    const db = getDb();
    const { page, pageSize } = parsePagination(req.query);
    const keyword = String(req.query.keyword ?? '').trim().toLowerCase();

    const activeUserIds = new Set(db.users.filter((u) => !u.deletedAt).map((u) => u.id));
    const filtered = db.roles
      .filter((r) => !r.deletedAt)
      .filter((r) => {
        if (!keyword) return true;
        return r.roleName.toLowerCase().includes(keyword) || r.roleCode.toLowerCase().includes(keyword);
      })
      .sort((a, b) => a.sort - b.sort || a.id - b.id);

    const start = (page - 1) * pageSize;
    const paged = filtered.slice(start, start + pageSize).map((r) => ({
      ...r,
      userCount: db.userRoles.filter((ur) => ur.roleId === r.id && activeUserIds.has(ur.userId)).length,
      menuCount:
        r.roleCode === 'super_admin'
          ? db.menus.length
          : db.roleMenus.filter((rm) => rm.roleId === r.id).length,
    }));

    sendResponse(res, 200, 'success', paged, filtered.length);
  });

  router.post('/roles', requirePermission('system:role:create'), (req, res) => {
    const parsed = roleSchema.safeParse(req.body);
    if (!parsed.success) {
      sendResponse(res, 400, parsed.error.issues[0]?.message ?? '参数校验失败', null);
      return;
    }
    const db = getDb();
    if (db.roles.some((r) => r.roleCode === parsed.data.roleCode && !r.deletedAt)) {
      sendResponse(res, 409, '角色编码已存在', null);
      return;
    }
    const now = new Date().toISOString();
    db.seq.roles += 1;
    const role: RoleRecord = {
      id: db.seq.roles,
      ...parsed.data,
      dataScope: 'dept_and_child',
      dataScopeDeptIds: [],
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    };
    db.roles.push(role);
    persistDb(db);
    sendResponse(res, 200, '角色创建成功', role);
  });

  router.put('/roles/:id', requirePermission('system:role:update'), (req, res) => {
    const id = Number(req.params.id);
    const parsed = roleSchema.safeParse(req.body);
    if (!parsed.success) {
      sendResponse(res, 400, parsed.error.issues[0]?.message ?? '参数校验失败', null);
      return;
    }
    const db = getDb();
    const role = db.roles.find((r) => r.id === id && !r.deletedAt);
    if (!role) {
      sendResponse(res, 404, '角色不存在', null);
      return;
    }
    if (role.roleCode === 'super_admin') {
      sendResponse(res, 403, '超级管理员角色不可修改', null);
      return;
    }
    if (db.roles.some((r) => r.id !== id && r.roleCode === parsed.data.roleCode && !r.deletedAt)) {
      sendResponse(res, 409, '角色编码已存在', null);
      return;
    }
    Object.assign(role, parsed.data, { updatedAt: new Date().toISOString() });
    persistDb(db);
    sendResponse(res, 200, '角色已更新', role);
  });

  router.delete('/roles/:id', requirePermission('system:role:delete'), (req, res) => {
    const id = Number(req.params.id);
    const db = getDb();
    const role = db.roles.find((r) => r.id === id && !r.deletedAt);
    if (!role) {
      sendResponse(res, 404, '角色不存在', null);
      return;
    }
    if (role.roleCode === 'super_admin') {
      sendResponse(res, 403, '超级管理员角色不可删除', null);
      return;
    }
    const activeUserIds = new Set(db.users.filter((u) => !u.deletedAt).map((u) => u.id));
    const boundCount = db.userRoles.filter((ur) => ur.roleId === id && activeUserIds.has(ur.userId)).length;
    if (boundCount > 0) {
      sendResponse(res, 409, `该角色仍关联 ${boundCount} 名用户，请先解绑后再删除`, null);
      return;
    }
    role.deletedAt = new Date().toISOString();
    role.updatedAt = role.deletedAt;
    db.roleMenus = db.roleMenus.filter((rm) => rm.roleId !== id);
    persistDb(db);
    sendResponse(res, 200, '角色已删除', null);
  });

  router.get('/roles/:id/menus', requirePermission('system:role:list'), (req, res) => {
    const id = Number(req.params.id);
    const db = getDb();
    const role = db.roles.find((r) => r.id === id && !r.deletedAt);
    if (!role) {
      sendResponse(res, 404, '角色不存在', null);
      return;
    }
    const menuIds =
      role.roleCode === 'super_admin'
        ? db.menus.map((m) => m.id)
        : db.roleMenus.filter((rm) => rm.roleId === id).map((rm) => rm.menuId);
    sendResponse(res, 200, 'success', {
      roleId: role.id,
      roleCode: role.roleCode,
      menuIds,
      tree: buildMenuTree(db.menus, 0),
    });
  });

  router.put('/roles/:id/menus', requirePermission('system:role:assign_menu'), (req, res) => {
    const id = Number(req.params.id);
    const parsed = z.object({ menuIds: z.array(z.number().int().positive()) }).safeParse(req.body);
    if (!parsed.success) {
      sendResponse(res, 400, '菜单 ID 列表格式错误', null);
      return;
    }
    const db = getDb();
    const role = db.roles.find((r) => r.id === id && !r.deletedAt);
    if (!role) {
      sendResponse(res, 404, '角色不存在', null);
      return;
    }
    if (role.roleCode === 'super_admin') {
      sendResponse(res, 403, '超级管理员角色拥有全部权限，不可修改', null);
      return;
    }
    const validIds = Array.from(new Set(parsed.data.menuIds)).filter((mid) =>
      db.menus.some((m) => m.id === mid),
    );
    db.roleMenus = db.roleMenus.filter((rm) => rm.roleId !== id);
    for (const mid of validIds) {
      db.roleMenus.push({ roleId: id, menuId: mid });
    }
    role.updatedAt = new Date().toISOString();
    persistDb(db);
    dispatchWebhookEvent(
      'role.updated',
      { roleId: role.id, roleCode: role.roleCode, changeType: 'menus', menuCount: validIds.length },
      req.auth!.user.username,
    );
    sendResponse(res, 200, '角色菜单权限已保存', { roleId: id, menuIds: validIds });
  });

  router.get('/roles/:id/data-scope', requirePermission('system:role:list'), (req, res) => {
    const id = Number(req.params.id);
    const db = getDb();
    const role = db.roles.find((r) => r.id === id && !r.deletedAt);
    if (!role) {
      sendResponse(res, 404, '角色不存在', null);
      return;
    }
    sendResponse(res, 200, 'success', {
      roleId: role.id,
      roleCode: role.roleCode,
      roleName: role.roleName,
      dataScope: role.dataScope,
      dataScopeDeptIds: role.dataScopeDeptIds ?? [],
      deptTree: buildDeptTree(db.depts, 0),
    });
  });

  router.put('/roles/:id/data-scope', requirePermission('system:role:data_scope'), (req, res) => {
    const id = Number(req.params.id);
    const parsed = z
      .object({
        dataScope: z.enum(['all', 'dept_and_child', 'dept', 'self', 'custom']),
        deptIds: z.array(z.number().int().positive()).optional().default([]),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      sendResponse(res, 400, '数据权限参数不合法', null);
      return;
    }
    const db = getDb();
    const role = db.roles.find((r) => r.id === id && !r.deletedAt);
    if (!role) {
      sendResponse(res, 404, '角色不存在', null);
      return;
    }
    if (role.roleCode === 'super_admin') {
      sendResponse(res, 403, '超级管理员角色默认拥有全部数据权限，不可修改', null);
      return;
    }
    const activeDeptIds = new Set(db.depts.filter((d) => !d.deletedAt).map((d) => d.id));
    const validDeptIds =
      parsed.data.dataScope === 'custom'
        ? Array.from(new Set(parsed.data.deptIds)).filter((did) => activeDeptIds.has(did))
        : [];
    if (parsed.data.dataScope === 'custom' && validDeptIds.length === 0) {
      sendResponse(res, 400, '自定义部门范围至少需要选择一个有效部门', null);
      return;
    }
    role.dataScope = parsed.data.dataScope;
    role.dataScopeDeptIds = validDeptIds;
    role.updatedAt = new Date().toISOString();
    persistDb(db);
    dispatchWebhookEvent(
      'role.updated',
      { roleId: role.id, roleCode: role.roleCode, changeType: 'data_scope', dataScope: role.dataScope },
      req.auth!.user.username,
    );
    sendResponse(res, 200, '角色数据权限已保存', {
      roleId: role.id,
      dataScope: role.dataScope,
      dataScopeDeptIds: role.dataScopeDeptIds,
    });
  });

  // ==================== MENUS ====================
  router.get('/menus', requirePermission('system:menu:list'), (req, res) => {
    const db = getDb();
    sendResponse(res, 200, 'success', buildMenuTree(db.menus, 0));
  });

  router.post('/menus', requirePermission('system:menu:create'), (req, res) => {
    const parsed = menuSchema.safeParse(req.body);
    if (!parsed.success) {
      sendResponse(res, 400, parsed.error.issues[0]?.message ?? '参数校验失败', null);
      return;
    }
    const db = getDb();
    if (parsed.data.parentId !== 0 && !db.menus.some((m) => m.id === parsed.data.parentId)) {
      sendResponse(res, 400, '父级菜单不存在', null);
      return;
    }
    if (
      parsed.data.permissionKey &&
      db.menus.some((m) => m.permissionKey === parsed.data.permissionKey)
    ) {
      sendResponse(res, 409, '权限标识已存在', null);
      return;
    }
    const now = new Date().toISOString();
    db.seq.menus += 1;
    const menu = {
      id: db.seq.menus,
      ...parsed.data,
      createdAt: now,
      updatedAt: now,
    };
    db.menus.push(menu);
    // Keep super_admin aligned
    const superRole = db.roles.find((r) => r.roleCode === 'super_admin');
    if (superRole) {
      db.roleMenus.push({ roleId: superRole.id, menuId: menu.id });
    }
    persistDb(db);
    sendResponse(res, 200, '菜单创建成功', menu);
  });

  router.put('/menus/:id', requirePermission('system:menu:update'), (req, res) => {
    const id = Number(req.params.id);
    const parsed = menuSchema.safeParse(req.body);
    if (!parsed.success) {
      sendResponse(res, 400, parsed.error.issues[0]?.message ?? '参数校验失败', null);
      return;
    }
    const db = getDb();
    const menu = db.menus.find((m) => m.id === id);
    if (!menu) {
      sendResponse(res, 404, '菜单不存在', null);
      return;
    }
    const descendants = collectDescendantIds(db.menus, id);
    if (descendants.has(parsed.data.parentId)) {
      sendResponse(res, 400, '父级菜单不能设置为自身或其子节点', null);
      return;
    }
    if (
      parsed.data.permissionKey &&
      db.menus.some((m) => m.id !== id && m.permissionKey === parsed.data.permissionKey)
    ) {
      sendResponse(res, 409, '权限标识已存在', null);
      return;
    }
    Object.assign(menu, parsed.data, { updatedAt: new Date().toISOString() });
    persistDb(db);
    sendResponse(res, 200, '菜单已更新', menu);
  });

  router.delete('/menus/:id', requirePermission('system:menu:delete'), (req, res) => {
    const id = Number(req.params.id);
    const db = getDb();
    const idx = db.menus.findIndex((m) => m.id === id);
    if (idx === -1) {
      sendResponse(res, 404, '菜单不存在', null);
      return;
    }
    if (db.menus.some((m) => m.parentId === id)) {
      sendResponse(res, 409, '存在子节点，禁止直接删除', null);
      return;
    }
    db.menus.splice(idx, 1);
    db.roleMenus = db.roleMenus.filter((rm) => rm.menuId !== id);
    persistDb(db);
    sendResponse(res, 200, '菜单已删除', null);
  });

  // ==================== DEPARTMENTS ====================
  const computeDeptUserCounts = () => {
    const db = getDb();
    const counts = new Map<number, number>();
    for (const u of db.users) {
      if (!u.deletedAt && u.deptId !== null) {
        counts.set(u.deptId, (counts.get(u.deptId) ?? 0) + 1);
      }
    }
    return counts;
  };

  router.get('/depts/options', (req, res) => {
    if (
      !req.auth!.isSuperAdmin &&
      !req.auth!.permissions.includes('system:user:list') &&
      !req.auth!.permissions.includes('system:dept:list') &&
      !req.auth!.permissions.includes('system:role:list') &&
      !req.auth!.permissions.includes('system:role:data_scope') &&
      !req.auth!.permissions.includes('system:notice:create') &&
      !req.auth!.permissions.includes('system:notice:update')
    ) {
      sendResponse(res, 403, '权限不足', null);
      return;
    }
    const db = getDb();
    const scopedCounts = new Map<number, number>();
    for (const u of db.users) {
      if (
        !u.deletedAt &&
        u.deptId !== null &&
        canAccessUserByScope(req.auth!.dataScope, req.auth!.user.id, u)
      ) {
        scopedCounts.set(u.deptId, (scopedCounts.get(u.deptId) ?? 0) + 1);
      }
    }
    const tree = buildDeptTree(db.depts, 0, scopedCounts);
    const list = db.depts
      .filter((d) => !d.deletedAt)
      .sort((a, b) => a.sort - b.sort || a.id - b.id)
      .map((d) => ({
        id: d.id,
        parentId: d.parentId,
        deptName: d.deptName,
        deptCode: d.deptCode,
        status: d.status,
      }));
    sendResponse(res, 200, 'success', { list, tree });
  });

  router.get('/depts', requirePermission('system:dept:list'), (req, res) => {
    const db = getDb();
    const counts = computeDeptUserCounts();
    const tree = buildDeptTree(db.depts, 0, counts);
    sendResponse(res, 200, 'success', tree);
  });

  router.post('/depts', requirePermission('system:dept:create'), (req, res) => {
    const parsed = deptSchema.safeParse(req.body);
    if (!parsed.success) {
      sendResponse(res, 400, parsed.error.issues[0]?.message ?? '参数校验失败', null);
      return;
    }
    const db = getDb();
    if (
      parsed.data.parentId !== 0 &&
      !db.depts.some((d) => d.id === parsed.data.parentId && !d.deletedAt)
    ) {
      sendResponse(res, 400, '上级部门不存在', null);
      return;
    }
    if (db.depts.some((d) => d.deptCode === parsed.data.deptCode && !d.deletedAt)) {
      sendResponse(res, 409, '部门编码已存在', null);
      return;
    }
    const now = new Date().toISOString();
    db.seq.depts += 1;
    const created: DeptRecord = {
      id: db.seq.depts,
      ...parsed.data,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    };
    db.depts.push(created);
    persistDb(db);
    sendResponse(res, 200, '部门创建成功', created);
  });

  router.put('/depts/:id', requirePermission('system:dept:update'), (req, res) => {
    const id = Number(req.params.id);
    const parsed = deptSchema.safeParse(req.body);
    if (!parsed.success) {
      sendResponse(res, 400, parsed.error.issues[0]?.message ?? '参数校验失败', null);
      return;
    }
    const db = getDb();
    const dept = db.depts.find((d) => d.id === id && !d.deletedAt);
    if (!dept) {
      sendResponse(res, 404, '部门不存在', null);
      return;
    }
    if (
      parsed.data.parentId !== 0 &&
      !db.depts.some((d) => d.id === parsed.data.parentId && !d.deletedAt)
    ) {
      sendResponse(res, 400, '上级部门不存在', null);
      return;
    }
    const descendants = collectDeptDescendantIds(db.depts, id);
    if (descendants.has(parsed.data.parentId)) {
      sendResponse(res, 400, '上级部门不能设置为自身或其子部门', null);
      return;
    }
    if (db.depts.some((d) => d.id !== id && d.deptCode === parsed.data.deptCode && !d.deletedAt)) {
      sendResponse(res, 409, '部门编码已存在', null);
      return;
    }
    Object.assign(dept, parsed.data, { updatedAt: new Date().toISOString() });
    persistDb(db);
    sendResponse(res, 200, '部门已更新', dept);
  });

  router.delete('/depts/:id', requirePermission('system:dept:delete'), (req, res) => {
    const id = Number(req.params.id);
    const db = getDb();
    const dept = db.depts.find((d) => d.id === id && !d.deletedAt);
    if (!dept) {
      sendResponse(res, 404, '部门不存在', null);
      return;
    }
    if (db.depts.some((d) => d.parentId === id && !d.deletedAt)) {
      sendResponse(res, 409, '该部门下存在子部门，请先删除或迁移子部门', null);
      return;
    }
    const boundUsers = db.users.filter((u) => !u.deletedAt && u.deptId === id).length;
    if (boundUsers > 0) {
      sendResponse(res, 409, `该部门仍关联 ${boundUsers} 名用户，请先调整用户所属部门`, null);
      return;
    }
    dept.deletedAt = new Date().toISOString();
    dept.updatedAt = dept.deletedAt;
    persistDb(db);
    sendResponse(res, 200, '部门已删除', null);
  });

  // ==================== DICTIONARIES ====================
  router.get('/dicts', requirePermission('system:dict:list'), (req, res) => {
    const db = getDb();
    const keyword = String(req.query.keyword ?? '').trim().toLowerCase();
    const list = db.dictTypes
      .filter((d) => {
        if (!keyword) return true;
        return d.dictCode.toLowerCase().includes(keyword) || d.dictName.toLowerCase().includes(keyword);
      })
      .map((d) => ({
        ...d,
        itemCount: db.dictItems.filter((item) => item.dictCode === d.dictCode).length,
      }))
      .sort((a, b) => a.id - b.id);
    sendResponse(res, 200, 'success', list, list.length);
  });

  router.post('/dicts', requirePermission('system:dict:create'), (req, res) => {
    const parsed = dictTypeSchema.safeParse(req.body);
    if (!parsed.success) {
      sendResponse(res, 400, parsed.error.issues[0]?.message ?? '参数校验失败', null);
      return;
    }
    const db = getDb();
    if (db.dictTypes.some((d) => d.dictCode === parsed.data.dictCode)) {
      sendResponse(res, 409, '字典编码已存在', null);
      return;
    }
    const now = new Date().toISOString();
    db.seq.dictTypes += 1;
    const created = {
      id: db.seq.dictTypes,
      ...parsed.data,
      createdAt: now,
      updatedAt: now,
    };
    db.dictTypes.push(created);
    persistDb(db);
    sendResponse(res, 200, '字典类型创建成功', created);
  });

  router.put('/dicts/:id', requirePermission('system:dict:update'), (req, res) => {
    const id = Number(req.params.id);
    const parsed = dictTypeSchema.safeParse(req.body);
    if (!parsed.success) {
      sendResponse(res, 400, parsed.error.issues[0]?.message ?? '参数校验失败', null);
      return;
    }
    const db = getDb();
    const target = db.dictTypes.find((d) => d.id === id);
    if (!target) {
      sendResponse(res, 404, '字典类型不存在', null);
      return;
    }
    if (db.dictTypes.some((d) => d.id !== id && d.dictCode === parsed.data.dictCode)) {
      sendResponse(res, 409, '字典编码已存在', null);
      return;
    }
    const oldCode = target.dictCode;
    Object.assign(target, parsed.data, { updatedAt: new Date().toISOString() });
    if (oldCode !== parsed.data.dictCode) {
      for (const item of db.dictItems) {
        if (item.dictCode === oldCode) {
          item.dictCode = parsed.data.dictCode;
        }
      }
    }
    persistDb(db);
    sendResponse(res, 200, '字典类型已更新', target);
  });

  router.delete('/dicts/:id', requirePermission('system:dict:delete'), (req, res) => {
    const id = Number(req.params.id);
    const db = getDb();
    const idx = db.dictTypes.findIndex((d) => d.id === id);
    if (idx === -1) {
      sendResponse(res, 404, '字典类型不存在', null);
      return;
    }
    const code = db.dictTypes[idx].dictCode;
    db.dictTypes.splice(idx, 1);
    db.dictItems = db.dictItems.filter((item) => item.dictCode !== code);
    persistDb(db);
    sendResponse(res, 200, '字典类型已删除', null);
  });

  router.get('/dicts/:code/items', requirePermission('system:dict:list'), (req, res) => {
    const db = getDb();
    const code = req.params.code;
    const items = db.dictItems
      .filter((item) => item.dictCode === code)
      .sort((a, b) => a.sort - b.sort || a.id - b.id);
    sendResponse(res, 200, 'success', items, items.length);
  });

  router.post('/dicts/:code/items', requirePermission('system:dict:create'), (req, res) => {
    const code = req.params.code;
    const parsed = dictItemSchema.safeParse(req.body);
    if (!parsed.success) {
      sendResponse(res, 400, parsed.error.issues[0]?.message ?? '参数校验失败', null);
      return;
    }
    const db = getDb();
    if (!db.dictTypes.some((d) => d.dictCode === code)) {
      sendResponse(res, 404, '所属字典类型不存在', null);
      return;
    }
    const now = new Date().toISOString();
    db.seq.dictItems += 1;
    const created = {
      id: db.seq.dictItems,
      dictCode: code,
      ...parsed.data,
      createdAt: now,
      updatedAt: now,
    };
    db.dictItems.push(created);
    persistDb(db);
    sendResponse(res, 200, '字典项创建成功', created);
  });

  router.put('/dicts/:code/items/:id', requirePermission('system:dict:update'), (req, res) => {
    const code = req.params.code;
    const id = Number(req.params.id);
    const parsed = dictItemSchema.safeParse(req.body);
    if (!parsed.success) {
      sendResponse(res, 400, parsed.error.issues[0]?.message ?? '参数校验失败', null);
      return;
    }
    const db = getDb();
    const item = db.dictItems.find((it) => it.id === id && it.dictCode === code);
    if (!item) {
      sendResponse(res, 404, '字典项不存在', null);
      return;
    }
    Object.assign(item, parsed.data, { updatedAt: new Date().toISOString() });
    persistDb(db);
    sendResponse(res, 200, '字典项已更新', item);
  });

  router.delete('/dicts/:code/items/:id', requirePermission('system:dict:delete'), (req, res) => {
    const code = req.params.code;
    const id = Number(req.params.id);
    const db = getDb();
    const idx = db.dictItems.findIndex((it) => it.id === id && it.dictCode === code);
    if (idx === -1) {
      sendResponse(res, 404, '字典项不存在', null);
      return;
    }
    db.dictItems.splice(idx, 1);
    persistDb(db);
    sendResponse(res, 200, '字典项已删除', null);
  });

  // ==================== SYSTEM CONFIGS ====================
  router.get('/configs', requirePermission('system:config:list'), (req, res) => {
    const db = getDb();
    const keyword = String(req.query.keyword ?? '').trim().toLowerCase();
    const group = String(req.query.group ?? '').trim();

    const filtered = db.configs
      .filter((c) => {
        if (group && c.group !== group) return false;
        if (keyword) {
          return (
            c.configKey.toLowerCase().includes(keyword) ||
            c.configName.toLowerCase().includes(keyword) ||
            c.remark.toLowerCase().includes(keyword)
          );
        }
        return true;
      })
      .sort((a, b) => a.id - b.id);

    sendResponse(res, 200, 'success', filtered, filtered.length);
  });

  router.post('/configs', requirePermission('system:config:create'), (req, res) => {
    const parsed = configSchema.safeParse(req.body);
    if (!parsed.success) {
      sendResponse(res, 400, parsed.error.issues[0]?.message ?? '参数校验失败', null);
      return;
    }
    const db = getDb();
    if (db.configs.some((c) => c.configKey === parsed.data.configKey)) {
      sendResponse(res, 409, '配置键名已存在', null);
      return;
    }
    const now = new Date().toISOString();
    db.seq.configs += 1;
    const created: ConfigRecord = {
      id: db.seq.configs,
      ...parsed.data,
      isSystem: false,
      createdAt: now,
      updatedAt: now,
    };
    db.configs.push(created);
    persistDb(db);
    sendResponse(res, 200, '配置已新增', created);
  });

  router.put('/configs/:id', requirePermission('system:config:update'), (req, res) => {
    const id = Number(req.params.id);
    const parsed = configSchema.safeParse(req.body);
    if (!parsed.success) {
      sendResponse(res, 400, parsed.error.issues[0]?.message ?? '参数校验失败', null);
      return;
    }
    const db = getDb();
    const target = db.configs.find((c) => c.id === id);
    if (!target) {
      sendResponse(res, 404, '配置项不存在', null);
      return;
    }
    // Validate built-in numeric ranges to prevent breaking auth/retention
    if (target.valueType === 'number') {
      const n = Number(parsed.data.configValue);
      if (!Number.isFinite(n) || n < 1) {
        sendResponse(res, 400, '数值型配置必须为大于 0 的数字', null);
        return;
      }
    }
    if (target.configKey === 'sys.security.passwordMinLength') {
      const n = Number(parsed.data.configValue);
      if (n < 6 || n > 32) {
        sendResponse(res, 400, '密码最小长度需在 6 到 32 之间', null);
        return;
      }
    }
    if (target.configKey === 'sys.security.jwtExpireHours') {
      const n = Number(parsed.data.configValue);
      if (n < 1 || n > 168) {
        sendResponse(res, 400, '令牌有效期需在 1 到 168 小时之间', null);
        return;
      }
    }
    if (target.configKey === 'sys.security.loginMaxAttempts') {
      const n = Number(parsed.data.configValue);
      if (n < 3 || n > 20) {
        sendResponse(res, 400, '最大失败次数需在 3 到 20 之间', null);
        return;
      }
    }
    if (target.configKey === 'sys.log.retentionCap') {
      const n = Number(parsed.data.configValue);
      if (n < 200 || n > 10000) {
        sendResponse(res, 400, '日志保留上限需在 200 到 10000 之间', null);
        return;
      }
    }

    if (!target.isSystem && db.configs.some((c) => c.id !== id && c.configKey === parsed.data.configKey)) {
      sendResponse(res, 409, '配置键名已存在', null);
      return;
    }

    target.configName = parsed.data.configName;
    target.configValue = parsed.data.configValue;
    target.remark = parsed.data.remark;
    if (!target.isSystem) {
      target.configKey = parsed.data.configKey;
      target.group = parsed.data.group;
      target.valueType = parsed.data.valueType;
    }
    target.updatedAt = new Date().toISOString();
    persistDb(db);
    sendResponse(res, 200, '配置已更新', target);
  });

  router.delete('/configs/:id', requirePermission('system:config:delete'), (req, res) => {
    const id = Number(req.params.id);
    const db = getDb();
    const idx = db.configs.findIndex((c) => c.id === id);
    if (idx === -1) {
      sendResponse(res, 404, '配置项不存在', null);
      return;
    }
    if (db.configs[idx].isSystem) {
      sendResponse(res, 403, '系统内置参数不可删除', null);
      return;
    }
    db.configs.splice(idx, 1);
    persistDb(db);
    sendResponse(res, 200, '配置已删除', null);
  });

  // ==================== OPERATION LOGS (Read-only + CSV Export!) ====================
  router.get('/logs/export', requirePermission('system:log:export'), (req, res) => {
    const filtered = getFilteredLogs(req.query, req.auth!);
    const header = ['ID', '操作人', '账号', '动作', '方法', '请求路径', '状态码', '耗时(ms)', '来源 IP', '操作时间', '脱敏参数'];
    const lines = [header.map(sanitizeCsvCell).join(',')];

    for (const log of filtered) {
      lines.push(
        [
          log.id,
          log.nickname,
          log.username,
          log.action,
          log.method,
          log.path,
          log.statusCode,
          log.durationMs,
          log.ip,
          log.createdAt,
          log.params,
        ]
          .map(sanitizeCsvCell)
          .join(','),
      );
    }

    const csv = `\uFEFF${lines.join('\r\n')}`;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="operation-logs.csv"');
    res.status(200).send(csv);
  });

  router.get('/logs', requirePermission('system:log:list'), (req, res) => {
    const { page, pageSize } = parsePagination(req.query);
    const filtered = getFilteredLogs(req.query, req.auth!);
    const start = (page - 1) * pageSize;
    const paged = filtered.slice(start, start + pageSize);
    sendResponse(res, 200, 'success', paged, filtered.length);
  });

  // ==================== NOTICES & ANNOUNCEMENTS ====================
  const getNoticeExpandedDeptIds = (notice: NoticeRecord): Set<number> => {
    const db = getDb();
    const expanded = new Set<number>();
    for (const rootId of notice.targetDeptIds ?? []) {
      for (const id of collectDeptDescendantIds(db.depts, rootId)) {
        expanded.add(id);
      }
    }
    return expanded;
  };

  const canUserSeeNotice = (notice: NoticeRecord, auth: AuthContext): boolean => {
    if (notice.deletedAt || notice.status !== 1) return false;
    if (auth.isSuperAdmin || notice.targetType === 'all') return true;
    if (auth.user.deptId === null) return false;
    const expanded = getNoticeExpandedDeptIds(notice);
    return expanded.has(auth.user.deptId);
  };

  const serializeNotice = (notice: NoticeRecord, viewerId: number) => {
    const db = getDb();
    const deptNameMap = new Map(db.depts.filter((d) => !d.deletedAt).map((d) => [d.id, d.deptName]));
    const activeUsers = db.users.filter((u) => !u.deletedAt && u.status === 1);
    const expanded = notice.targetType === 'dept' ? getNoticeExpandedDeptIds(notice) : null;
    const audienceUserIds = new Set(
      activeUsers
        .filter((u) => notice.targetType === 'all' || (u.deptId !== null && expanded!.has(u.deptId)))
        .map((u) => u.id),
    );
    const readsForNotice = db.noticeReads.filter((r) => r.noticeId === notice.id);
    const readCount = readsForNotice.filter((r) => audienceUserIds.has(r.userId)).length;
    const isRead = readsForNotice.some((r) => r.userId === viewerId);

    return {
      id: notice.id,
      title: notice.title,
      content: notice.content,
      type: notice.type,
      level: notice.level,
      targetType: notice.targetType,
      targetDeptIds: notice.targetDeptIds ?? [],
      targetDeptNames: (notice.targetDeptIds ?? [])
        .map((id) => deptNameMap.get(id))
        .filter((v): v is string => Boolean(v)),
      status: notice.status,
      publisherId: notice.publisherId,
      publisherName: notice.publisherName,
      publishedAt: notice.publishedAt,
      readCount,
      totalCount: audienceUserIds.size,
      isRead,
      createdAt: notice.createdAt,
      updatedAt: notice.updatedAt,
    };
  };

  router.get('/notices/inbox', (req, res) => {
    const db = getDb();
    const auth = req.auth!;
    const limit = Math.min(50, Math.max(1, Number.parseInt(String(req.query.limit ?? '20'), 10) || 20));
    const visible = db.notices
      .filter((n) => canUserSeeNotice(n, auth))
      .sort((a, b) => (b.publishedAt ?? b.createdAt).localeCompare(a.publishedAt ?? a.createdAt) || b.id - a.id);

    const readSet = new Set(
      db.noticeReads.filter((r) => r.userId === auth.user.id).map((r) => r.noticeId),
    );
    const unreadCount = visible.filter((n) => !readSet.has(n.id)).length;
    const items = visible.slice(0, limit).map((n) => serializeNotice(n, auth.user.id));

    sendResponse(res, 200, 'success', {
      unreadCount,
      total: visible.length,
      items,
    });
  });

  router.post('/notices/read-all', (req, res) => {
    const db = getDb();
    const auth = req.auth!;
    const visible = db.notices.filter((n) => canUserSeeNotice(n, auth));
    const readSet = new Set(
      db.noticeReads.filter((r) => r.userId === auth.user.id).map((r) => r.noticeId),
    );
    const now = new Date().toISOString();
    let added = 0;
    for (const notice of visible) {
      if (!readSet.has(notice.id)) {
        db.noticeReads.push({ noticeId: notice.id, userId: auth.user.id, readAt: now });
        added += 1;
      }
    }
    if (added > 0) persistDb(db);
    sendResponse(res, 200, '已全部标为已读', { markedCount: added });
  });

  router.post('/notices/:id/read', (req, res) => {
    const id = Number(req.params.id);
    const db = getDb();
    const auth = req.auth!;
    const notice = db.notices.find((n) => n.id === id && !n.deletedAt);
    if (!notice || !canUserSeeNotice(notice, auth)) {
      sendResponse(res, 404, '公告不存在或无权查看', null);
      return;
    }
    const exists = db.noticeReads.some((r) => r.noticeId === id && r.userId === auth.user.id);
    if (!exists) {
      db.noticeReads.push({ noticeId: id, userId: auth.user.id, readAt: new Date().toISOString() });
      persistDb(db);
    }
    sendResponse(res, 200, '已标记为已读', serializeNotice(notice, auth.user.id));
  });

  router.get('/notices', requirePermission('system:notice:list'), (req, res) => {
    const db = getDb();
    const { page, pageSize } = parsePagination(req.query);
    const keyword = String(req.query.keyword ?? '').trim().toLowerCase();
    const typeFilter = String(req.query.type ?? '').trim();
    const levelFilter = String(req.query.level ?? '').trim();
    const statusFilter = String(req.query.status ?? '').trim();

    const filtered = db.notices
      .filter((n) => !n.deletedAt)
      .filter((n) => {
        if (keyword && !n.title.toLowerCase().includes(keyword) && !n.content.toLowerCase().includes(keyword)) {
          return false;
        }
        if (typeFilter && n.type !== typeFilter) return false;
        if (levelFilter && n.level !== levelFilter) return false;
        if ((statusFilter === '0' || statusFilter === '1') && String(n.status) !== statusFilter) {
          return false;
        }
        return true;
      })
      .sort((a, b) => b.id - a.id);

    const start = (page - 1) * pageSize;
    const paged = filtered.slice(start, start + pageSize).map((n) => serializeNotice(n, req.auth!.user.id));
    sendResponse(res, 200, 'success', paged, filtered.length);
  });

  router.post('/notices', requirePermission('system:notice:create'), (req, res) => {
    const parsed = noticeSchema.safeParse(req.body);
    if (!parsed.success) {
      sendResponse(res, 400, parsed.error.issues[0]?.message ?? '参数校验失败', null);
      return;
    }
    const db = getDb();
    const activeDeptIds = new Set(db.depts.filter((d) => !d.deletedAt).map((d) => d.id));
    const validDeptIds =
      parsed.data.targetType === 'dept'
        ? Array.from(new Set(parsed.data.targetDeptIds)).filter((did) => activeDeptIds.has(did))
        : [];
    if (parsed.data.targetType === 'dept' && validDeptIds.length === 0) {
      sendResponse(res, 400, '指定部门发布时至少需选择一个有效部门', null);
      return;
    }

    const canPublish = req.auth!.isSuperAdmin || req.auth!.permissions.includes('system:notice:publish');
    const finalStatus = parsed.data.status === 1 && canPublish ? 1 : 0;
    const now = new Date().toISOString();

    db.seq.notices += 1;
    const created: NoticeRecord = {
      id: db.seq.notices,
      title: parsed.data.title,
      content: parsed.data.content,
      type: parsed.data.type,
      level: parsed.data.level,
      targetType: parsed.data.targetType,
      targetDeptIds: validDeptIds,
      status: finalStatus,
      publisherId: req.auth!.user.id,
      publisherName: req.auth!.user.nickname || req.auth!.user.username,
      publishedAt: finalStatus === 1 ? now : null,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    };
    db.notices.push(created);
    persistDb(db);
    sendResponse(res, 200, finalStatus === 1 ? '公告已发布' : '公告草稿已保存', serializeNotice(created, req.auth!.user.id));
  });

  router.put('/notices/:id', requirePermission('system:notice:update'), (req, res) => {
    const id = Number(req.params.id);
    const parsed = noticeSchema.safeParse(req.body);
    if (!parsed.success) {
      sendResponse(res, 400, parsed.error.issues[0]?.message ?? '参数校验失败', null);
      return;
    }
    const db = getDb();
    const notice = db.notices.find((n) => n.id === id && !n.deletedAt);
    if (!notice) {
      sendResponse(res, 404, '公告不存在', null);
      return;
    }
    const activeDeptIds = new Set(db.depts.filter((d) => !d.deletedAt).map((d) => d.id));
    const validDeptIds =
      parsed.data.targetType === 'dept'
        ? Array.from(new Set(parsed.data.targetDeptIds)).filter((did) => activeDeptIds.has(did))
        : [];
    if (parsed.data.targetType === 'dept' && validDeptIds.length === 0) {
      sendResponse(res, 400, '指定部门发布时至少需选择一个有效部门', null);
      return;
    }

    const now = new Date().toISOString();
    notice.title = parsed.data.title;
    notice.content = parsed.data.content;
    notice.type = parsed.data.type;
    notice.level = parsed.data.level;
    notice.targetType = parsed.data.targetType;
    notice.targetDeptIds = validDeptIds;
    notice.updatedAt = now;
    persistDb(db);
    sendResponse(res, 200, '公告已更新', serializeNotice(notice, req.auth!.user.id));
  });

  router.patch('/notices/:id/status', requirePermission('system:notice:publish'), (req, res) => {
    const id = Number(req.params.id);
    const parsed = z.object({ status: z.union([z.literal(0), z.literal(1)]) }).safeParse(req.body);
    if (!parsed.success) {
      sendResponse(res, 400, '状态参数不合法', null);
      return;
    }
    const db = getDb();
    const notice = db.notices.find((n) => n.id === id && !n.deletedAt);
    if (!notice) {
      sendResponse(res, 404, '公告不存在', null);
      return;
    }
    const now = new Date().toISOString();
    notice.status = parsed.data.status;
    if (notice.status === 1) {
      notice.publishedAt = now;
      notice.publisherId = req.auth!.user.id;
      notice.publisherName = req.auth!.user.nickname || req.auth!.user.username;
    }
    notice.updatedAt = now;
    persistDb(db);
    dispatchWebhookEvent(
      'notice.published',
      { id: notice.id, title: notice.title, status: notice.status, level: notice.level, targetType: notice.targetType },
      req.auth!.user.username,
    );
    sendResponse(
      res,
      200,
      notice.status === 1 ? '公告已发布' : '公告已撤回为草稿',
      serializeNotice(notice, req.auth!.user.id),
    );
  });

  router.delete('/notices/:id', requirePermission('system:notice:delete'), (req, res) => {
    const id = Number(req.params.id);
    const db = getDb();
    const notice = db.notices.find((n) => n.id === id && !n.deletedAt);
    if (!notice) {
      sendResponse(res, 404, '公告不存在', null);
      return;
    }
    notice.deletedAt = new Date().toISOString();
    notice.updatedAt = notice.deletedAt;
    db.noticeReads = db.noticeReads.filter((r) => r.noticeId !== id);
    persistDb(db);
    sendResponse(res, 200, '公告已删除', null);
  });

  // ==================== ACTIVE SESSIONS & FORCE LOGOUT ====================
  const serializeSession = (s: SessionRecord, currentJti: string, nowMs: number) => {
    const db = getDb();
    const user = db.users.find((u) => u.id === s.userId);
    const deptId = user?.deptId ?? s.deptId ?? null;
    const dept = deptId !== null ? db.depts.find((d) => d.id === deptId && !d.deletedAt) : null;
    const status = computeSessionEffectiveStatus(s, nowMs);
    return {
      jti: s.jti,
      jtiShort: s.jti.length > 12 ? `${s.jti.slice(0, 8)}…${s.jti.slice(-4)}` : s.jti,
      userId: s.userId,
      username: s.username,
      nickname: user?.nickname || s.nickname,
      deptId,
      deptName: dept?.deptName ?? '',
      ip: s.ip,
      browser: s.browser,
      os: s.os,
      loginAt: s.loginAt,
      lastActiveAt: s.lastActiveAt,
      expiresAt: s.expiresAt,
      revokedAt: s.revokedAt,
      revokedBy: s.revokedBy,
      status,
      isCurrent: s.jti === currentJti,
    };
  };

  router.get('/auth/sessions', (req, res) => {
    const db = getDb();
    const auth = req.auth!;
    const nowMs = Date.now();
    const mine = db.sessions
      .filter((s) => s.userId === auth.user.id)
      .sort((a, b) => b.lastActiveAt.localeCompare(a.lastActiveAt))
      .slice(0, 20)
      .map((s) => serializeSession(s, auth.tokenJti, nowMs));
    sendResponse(res, 200, 'success', mine);
  });

  router.delete('/auth/sessions/:jti', (req, res) => {
    const jti = String(req.params.jti || '').trim();
    const db = getDb();
    const auth = req.auth!;
    const target = db.sessions.find((s) => s.jti === jti && s.userId === auth.user.id);
    if (!target) {
      sendResponse(res, 404, '会话不存在', null);
      return;
    }
    if (target.status === 'active') {
      target.status = 'revoked';
      target.revokedAt = new Date().toISOString();
      target.revokedBy = auth.user.username;
      revokedTokens.add(target.jti);
      persistDb(db);
    }
    sendResponse(res, 200, '设备会话已下线', null);
  });

  const filterScopedSessions = (auth: AuthContext) => {
    const db = getDb();
    const userById = new Map(db.users.map((u) => [u.id, u]));
    return db.sessions.filter((s) => {
      if (auth.dataScope.isAll) return true;
      if (auth.dataScope.includeSelf && s.userId === auth.user.id) return true;
      const u = userById.get(s.userId);
      return Boolean(u && canAccessUserByScope(auth.dataScope, auth.user.id, u));
    });
  };

  router.get('/sessions/stats', requirePermission('system:session:list'), (req, res) => {
    const scoped = filterScopedSessions(req.auth!);
    const nowMs = Date.now();
    let activeSessions = 0;
    let revokedSessions = 0;
    let expiredSessions = 0;
    const onlineUserIds = new Set<number>();
    for (const s of scoped) {
      const st = computeSessionEffectiveStatus(s, nowMs);
      if (st === 'active') {
        activeSessions += 1;
        onlineUserIds.add(s.userId);
      } else if (st === 'revoked') {
        revokedSessions += 1;
      } else {
        expiredSessions += 1;
      }
    }
    sendResponse(res, 200, 'success', {
      activeSessions,
      activeUsers: onlineUserIds.size,
      revokedSessions,
      expiredSessions,
    });
  });

  router.get('/sessions', requirePermission('system:session:list'), (req, res) => {
    const { page, pageSize } = parsePagination(req.query);
    const keyword = String(req.query.keyword ?? '').trim().toLowerCase();
    const statusFilter = String(req.query.status ?? '').trim();
    const nowMs = Date.now();

    const filtered = filterScopedSessions(req.auth!)
      .filter((s) => {
        const eff = computeSessionEffectiveStatus(s, nowMs);
        if (statusFilter && eff !== statusFilter) return false;
        if (keyword) {
          return (
            s.username.toLowerCase().includes(keyword) ||
            s.nickname.toLowerCase().includes(keyword) ||
            s.ip.toLowerCase().includes(keyword) ||
            s.browser.toLowerCase().includes(keyword) ||
            s.os.toLowerCase().includes(keyword)
          );
        }
        return true;
      })
      .sort((a, b) => b.lastActiveAt.localeCompare(a.lastActiveAt));

    const start = (page - 1) * pageSize;
    const paged = filtered
      .slice(start, start + pageSize)
      .map((s) => serializeSession(s, req.auth!.tokenJti, nowMs));
    sendResponse(res, 200, 'success', paged, filtered.length);
  });

  router.post('/sessions/user/:userId/revoke-all', requirePermission('system:session:revoke'), (req, res) => {
    const userId = Number(req.params.userId);
    const db = getDb();
    const auth = req.auth!;
    const targetUser = db.users.find((u) => u.id === userId && !u.deletedAt);
    if (!targetUser) {
      sendResponse(res, 404, '目标用户不存在', null);
      return;
    }
    if (!canAccessUserByScope(auth.dataScope, auth.user.id, targetUser)) {
      sendResponse(res, 403, '该用户不在当前角色的数据权限范围内', null);
      return;
    }
    const targetDetails = getUserAuthDetails(targetUser.id);
    if (targetDetails?.isSuperAdmin && !auth.isSuperAdmin) {
      sendResponse(res, 403, '超级管理员会话仅超管可操作', null);
      return;
    }
    const exceptJti = targetUser.id === auth.user.id ? auth.tokenJti : undefined;
    const count = revokeUserSessions(targetUser.id, auth.user.username, exceptJti);
    persistDb(db);
    sendResponse(res, 200, `已强制下线 ${count} 个会话`, { revokedCount: count });
  });

  router.delete('/sessions/:jti', requirePermission('system:session:revoke'), (req, res) => {
    const jti = String(req.params.jti || '').trim();
    const db = getDb();
    const auth = req.auth!;
    const session = db.sessions.find((s) => s.jti === jti);
    if (!session) {
      sendResponse(res, 404, '会话不存在', null);
      return;
    }
    const targetUser = db.users.find((u) => u.id === session.userId);
    if (targetUser && !canAccessUserByScope(auth.dataScope, auth.user.id, targetUser)) {
      sendResponse(res, 403, '该会话不在当前角色的数据权限范围内', null);
      return;
    }
    const targetDetails = getUserAuthDetails(session.userId);
    if (targetDetails?.isSuperAdmin && !auth.isSuperAdmin) {
      sendResponse(res, 403, '超级管理员会话仅超管可强退', null);
      return;
    }
    if (session.status === 'active') {
      session.status = 'revoked';
      session.revokedAt = new Date().toISOString();
      session.revokedBy = auth.user.username;
      revokedTokens.add(session.jti);
      persistDb(db);
    }
    sendResponse(res, 200, '会话已强制下线', null);
  });

  // ==================== LOGIN LOGS (Read-only + Stats + CSV Export) ====================
  const serializeLoginLog = (log: LoginLogRecord) => {
    const db = getDb();
    const user = log.userId !== null ? db.users.find((u) => u.id === log.userId) : undefined;
    const deptId = user?.deptId ?? log.deptId ?? null;
    const dept = deptId !== null ? db.depts.find((d) => d.id === deptId && !d.deletedAt) : null;
    return {
      id: log.id,
      userId: log.userId,
      username: log.username,
      nickname: user?.nickname || log.nickname,
      deptId,
      deptName: dept?.deptName ?? '',
      ip: log.ip,
      browser: log.browser,
      os: log.os,
      status: log.status,
      message: log.message,
      createdAt: log.createdAt,
    };
  };

  const getFilteredLoginLogs = (query: Request['query'], auth: AuthContext) => {
    const db = getDb();
    const keyword = String(query.keyword ?? '').trim().toLowerCase();
    const statusFilter = String(query.status ?? '').trim();
    const startDate = String(query.startDate ?? '').trim();
    const endDate = String(query.endDate ?? '').trim();
    const userById = new Map(db.users.map((u) => [u.id, u]));

    return db.loginLogs
      .filter((log) => {
        if (!auth.dataScope.isAll) {
          if (log.userId === null) return false;
          if (auth.dataScope.includeSelf && log.userId === auth.user.id) {
            // allowed
          } else {
            const actor = userById.get(log.userId);
            if (!actor || !canAccessUserByScope(auth.dataScope, auth.user.id, actor)) {
              return false;
            }
          }
        }
        if (statusFilter && log.status !== statusFilter) return false;
        if (keyword) {
          const hit =
            log.username.toLowerCase().includes(keyword) ||
            log.nickname.toLowerCase().includes(keyword) ||
            log.ip.toLowerCase().includes(keyword) ||
            log.message.toLowerCase().includes(keyword) ||
            log.browser.toLowerCase().includes(keyword) ||
            log.os.toLowerCase().includes(keyword);
          if (!hit) return false;
        }
        if (startDate && log.createdAt.slice(0, 10) < startDate) return false;
        if (endDate && log.createdAt.slice(0, 10) > endDate) return false;
        return true;
      })
      .sort((a, b) => b.id - a.id);
  };

  router.get('/login-logs/stats', requirePermission('system:login_log:list'), (req, res) => {
    const scoped = getFilteredLoginLogs({}, req.auth!);
    const todayKey = new Date().toISOString().slice(0, 10);
    let todayTotal = 0;
    let todaySuccess = 0;
    let todayFailed = 0;
    let lockedCount = 0;
    const uniqueIpSet = new Set<string>();

    for (const log of scoped) {
      if (log.ip) uniqueIpSet.add(log.ip);
      if (log.status === 'locked') lockedCount += 1;
      if (log.createdAt.slice(0, 10) === todayKey) {
        if (log.status !== 'logout') todayTotal += 1;
        if (log.status === 'success') todaySuccess += 1;
        if (log.status === 'failed' || log.status === 'locked' || log.status === 'disabled') {
          todayFailed += 1;
        }
      }
    }

    sendResponse(res, 200, 'success', {
      todayTotal,
      todaySuccess,
      todayFailed,
      lockedCount,
      uniqueIps: uniqueIpSet.size,
    });
  });

  router.get('/login-logs/export', requirePermission('system:login_log:export'), (req, res) => {
    const filtered = getFilteredLoginLogs(req.query, req.auth!).map(serializeLoginLog);
    const statusLabels: Record<LoginLogStatus, string> = {
      success: '登录成功',
      failed: '登录失败',
      locked: '触发锁定',
      disabled: '账号禁用',
      logout: '退出登录',
    };
    const header = ['ID', '账号', '昵称', '所属部门', '来源 IP', '浏览器', '操作系统', '状态', '说明', '时间'];
    const lines = [header.map(sanitizeCsvCell).join(',')];

    for (const log of filtered) {
      lines.push(
        [
          log.id,
          log.username,
          log.nickname || '-',
          log.deptName || '-',
          log.ip,
          log.browser,
          log.os,
          statusLabels[log.status] ?? log.status,
          log.message,
          log.createdAt,
        ]
          .map(sanitizeCsvCell)
          .join(','),
      );
    }

    const csv = `\uFEFF${lines.join('\r\n')}`;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="login-logs.csv"');
    res.status(200).send(csv);
  });

  router.get('/login-logs', requirePermission('system:login_log:list'), (req, res) => {
    const { page, pageSize } = parsePagination(req.query);
    const filtered = getFilteredLoginLogs(req.query, req.auth!);
    const start = (page - 1) * pageSize;
    const paged = filtered.slice(start, start + pageSize).map(serializeLoginLog);
    sendResponse(res, 200, 'success', paged, filtered.length);
  });

  // ==================== IP ACCESS CONTROL (Allowlist / Denylist) ====================
  const ipRuleSchema = z.object({
    ipCidr: z
      .string()
      .trim()
      .min(2, '请输入有效的 IP 或 CIDR 网段')
      .max(64, 'IP/网段长度不能超过 64 位')
      .refine((v) => isValidIpOrCidr(v), 'IP 或 CIDR 格式无效（示例：192.168.1.10 或 10.24.0.0/16）'),
    ruleType: z.enum(['allow', 'deny']),
    status: z.union([z.literal(0), z.literal(1)]).optional().default(1),
    expiresAt: z.string().trim().nullable().optional().default(null),
    remark: z.string().trim().max(200).optional().default(''),
  });

  const normalizeExpiresAt = (raw: string | null | undefined): string | null | 'INVALID' => {
    if (!raw) return null;
    const ms = new Date(raw).getTime();
    if (!Number.isFinite(ms)) return 'INVALID';
    return new Date(ms).toISOString();
  };

  router.get('/ip-rules/stats', requirePermission('system:ip_rule:list'), (req, res) => {
    const db = getDb();
    const nowMs = Date.now();
    let activeAllow = 0;
    let activeDeny = 0;
    let totalHits = 0;
    for (const r of db.ipRules) {
      totalHits += r.hitCount;
      if (isIpRuleActive(r, nowMs)) {
        if (r.ruleType === 'allow') activeAllow += 1;
        else activeDeny += 1;
      }
    }
    sendResponse(res, 200, 'success', {
      totalRules: db.ipRules.length,
      activeAllow,
      activeDeny,
      totalHits,
      clientIp: normalizeIp(getClientIp(req)),
    });
  });

  router.post('/ip-rules/test', requirePermission('system:ip_rule:list'), (req, res) => {
    const parsed = z
      .object({
        ip: z
          .string()
          .trim()
          .min(2, '请输入待测试的 IP 地址')
          .max(64)
          .refine((v) => isValidIpOrCidr(v) && !v.includes('/'), '请输入单个有效的 IPv4/IPv6 地址'),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      sendResponse(res, 400, parsed.error.issues[0]?.message ?? '参数校验失败', null);
      return;
    }
    const db = getDb();
    const ip = normalizeIp(parsed.data.ip);
    const result = evaluateIpRules(ip, db.ipRules);
    sendResponse(res, 200, 'success', {
      ip,
      allowed: result.allowed,
      reason: result.reason,
      matchedRule: result.matchedRule,
    });
  });

  router.get('/ip-rules', requirePermission('system:ip_rule:list'), (req, res) => {
    const db = getDb();
    const { page, pageSize } = parsePagination(req.query);
    const keyword = String(req.query.keyword ?? '').trim().toLowerCase();
    const ruleType = String(req.query.ruleType ?? '').trim();
    const statusFilter = String(req.query.status ?? '').trim();

    const filtered = db.ipRules
      .filter((r) => {
        if (ruleType && r.ruleType !== ruleType) return false;
        if ((statusFilter === '0' || statusFilter === '1') && String(r.status) !== statusFilter) {
          return false;
        }
        if (keyword) {
          return (
            r.ipCidr.toLowerCase().includes(keyword) ||
            r.remark.toLowerCase().includes(keyword) ||
            r.createdBy.toLowerCase().includes(keyword)
          );
        }
        return true;
      })
      .sort((a, b) => b.id - a.id);

    const start = (page - 1) * pageSize;
    sendResponse(res, 200, 'success', filtered.slice(start, start + pageSize), filtered.length);
  });

  router.post('/ip-rules', requirePermission('system:ip_rule:create'), (req, res) => {
    const parsed = ipRuleSchema.safeParse(req.body);
    if (!parsed.success) {
      sendResponse(res, 400, parsed.error.issues[0]?.message ?? '参数校验失败', null);
      return;
    }
    const expiresAt = normalizeExpiresAt(parsed.data.expiresAt);
    if (expiresAt === 'INVALID') {
      sendResponse(res, 400, '过期时间格式不合法', null);
      return;
    }
    const db = getDb();
    const ipCidr = normalizeIp(parsed.data.ipCidr);
    if (db.ipRules.some((r) => r.ipCidr.toLowerCase() === ipCidr.toLowerCase() && r.ruleType === parsed.data.ruleType)) {
      sendResponse(res, 409, '相同类型与 IP/网段的规则已存在', null);
      return;
    }

    const nowIso = new Date().toISOString();
    const draftRule: IpRuleRecord = {
      id: -1,
      ipCidr,
      ruleType: parsed.data.ruleType,
      status: parsed.data.status,
      expiresAt,
      hitCount: 0,
      lastHitAt: null,
      remark: parsed.data.remark,
      createdBy: req.auth!.user.username,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const callerIp = normalizeIp(getClientIp(req));
    if (draftRule.ruleType === 'deny' && draftRule.status === 1) {
      const testRes = evaluateIpRules(callerIp, [...db.ipRules, draftRule]);
      if (!testRes.allowed) {
        sendResponse(res, 400, `该规则将拦截您当前 IP（${callerIp}），为防止误锁已拒绝保存，请先添加白名单`, null);
        return;
      }
    }

    db.seq.ipRules += 1;
    const created: IpRuleRecord = { ...draftRule, id: db.seq.ipRules };
    db.ipRules.push(created);
    persistDb(db);
    dispatchWebhookEvent(
      'ip_rule.created',
      { id: created.id, ipCidr: created.ipCidr, ruleType: created.ruleType, status: created.status },
      req.auth!.user.username,
    );
    sendResponse(res, 200, 'IP 访问规则已创建', created);
  });

  router.put('/ip-rules/:id', requirePermission('system:ip_rule:update'), (req, res) => {
    const id = Number(req.params.id);
    const parsed = ipRuleSchema.safeParse(req.body);
    if (!parsed.success) {
      sendResponse(res, 400, parsed.error.issues[0]?.message ?? '参数校验失败', null);
      return;
    }
    const expiresAt = normalizeExpiresAt(parsed.data.expiresAt);
    if (expiresAt === 'INVALID') {
      sendResponse(res, 400, '过期时间格式不合法', null);
      return;
    }
    const db = getDb();
    const rule = db.ipRules.find((r) => r.id === id);
    if (!rule) {
      sendResponse(res, 404, '规则不存在', null);
      return;
    }
    const ipCidr = normalizeIp(parsed.data.ipCidr);
    if (
      db.ipRules.some(
        (r) => r.id !== id && r.ipCidr.toLowerCase() === ipCidr.toLowerCase() && r.ruleType === parsed.data.ruleType,
      )
    ) {
      sendResponse(res, 409, '相同类型与 IP/网段的规则已存在', null);
      return;
    }

    const simulated: IpRuleRecord = {
      ...rule,
      ipCidr,
      ruleType: parsed.data.ruleType,
      status: parsed.data.status,
      expiresAt,
      remark: parsed.data.remark,
    };
    const callerIp = normalizeIp(getClientIp(req));
    if (simulated.ruleType === 'deny' && simulated.status === 1) {
      const others = db.ipRules.filter((r) => r.id !== id);
      const testRes = evaluateIpRules(callerIp, [...others, simulated]);
      if (!testRes.allowed) {
        sendResponse(res, 400, `该规则将拦截您当前 IP（${callerIp}），为防止误锁已拒绝保存`, null);
        return;
      }
    }

    rule.ipCidr = ipCidr;
    rule.ruleType = parsed.data.ruleType;
    rule.status = parsed.data.status;
    rule.expiresAt = expiresAt;
    rule.remark = parsed.data.remark;
    rule.updatedAt = new Date().toISOString();
    persistDb(db);
    sendResponse(res, 200, 'IP 访问规则已更新', rule);
  });

  router.patch('/ip-rules/:id/status', requirePermission('system:ip_rule:update'), (req, res) => {
    const id = Number(req.params.id);
    const parsed = z.object({ status: z.union([z.literal(0), z.literal(1)]) }).safeParse(req.body);
    if (!parsed.success) {
      sendResponse(res, 400, '状态参数不合法', null);
      return;
    }
    const db = getDb();
    const rule = db.ipRules.find((r) => r.id === id);
    if (!rule) {
      sendResponse(res, 404, '规则不存在', null);
      return;
    }
    if (parsed.data.status === 1 && rule.ruleType === 'deny') {
      const callerIp = normalizeIp(getClientIp(req));
      const others = db.ipRules.filter((r) => r.id !== id);
      const testRes = evaluateIpRules(callerIp, [...others, { ...rule, status: 1 }]);
      if (!testRes.allowed) {
        sendResponse(res, 400, `启用该规则将拦截您当前 IP（${callerIp}），已拒绝操作`, null);
        return;
      }
    }
    rule.status = parsed.data.status;
    rule.updatedAt = new Date().toISOString();
    persistDb(db);
    sendResponse(res, 200, rule.status === 1 ? '规则已启用' : '规则已停用', rule);
  });

  router.delete('/ip-rules/:id', requirePermission('system:ip_rule:delete'), (req, res) => {
    const id = Number(req.params.id);
    const db = getDb();
    const idx = db.ipRules.findIndex((r) => r.id === id);
    if (idx === -1) {
      sendResponse(res, 404, '规则不存在', null);
      return;
    }
    db.ipRules.splice(idx, 1);
    persistDb(db);
    sendResponse(res, 200, 'IP 访问规则已删除', null);
  });

  // ==================== SCHEDULED JOBS & EXECUTION LOGS ====================
  const jobSchema = z.object({
    jobName: z.string().trim().min(2, '任务名称至少 2 个字符').max(60, '任务名称不能超过 60 字'),
    jobGroup: z.enum(['system', 'security', 'audit', 'notify']).default('system'),
    invokeTarget: z
      .string()
      .trim()
      .refine((v) => isValidJobTarget(v), '仅允许选择系统内置的安全任务处理器'),
    cronExpr: z
      .string()
      .trim()
      .refine((v) => isValidCronExpression(v), 'Cron 表达式无效（标准 5 段格式：分 时 日 月 周，示例：*/15 * * * *）'),
    status: z.union([z.literal(0), z.literal(1)]).optional().default(1),
    remark: z.string().trim().max(200).optional().default(''),
  });

  const serializeJob = (job: JobRecord) => ({
    ...job,
    nextRunAt: job.status === 1 ? computeNextRunIso(job.cronExpr) : null,
  });

  router.get('/jobs/stats', requirePermission('system:job:list'), (_req, res) => {
    const db = getDb();
    const todayKey = new Date().toISOString().slice(0, 10);
    let activeJobs = 0;
    let pausedJobs = 0;
    for (const j of db.jobs) {
      if (j.status === 1) activeJobs += 1;
      else pausedJobs += 1;
    }
    let todayRuns = 0;
    let todayFailed = 0;
    for (const l of db.jobLogs) {
      if (l.executedAt.slice(0, 10) === todayKey) {
        todayRuns += 1;
        if (l.status === 'failed') todayFailed += 1;
      }
    }
    sendResponse(res, 200, 'success', {
      totalJobs: db.jobs.length,
      activeJobs,
      pausedJobs,
      todayRuns,
      todayFailed,
      targets: JOB_TARGETS,
    });
  });

  router.get('/jobs/logs', requirePermission('system:job:list'), (req, res) => {
    const db = getDb();
    const { page, pageSize } = parsePagination(req.query);
    const jobIdParam = String(req.query.jobId ?? '').trim();
    const jobId = jobIdParam ? Number(jobIdParam) : null;
    const status = String(req.query.status ?? '').trim();
    const triggerType = String(req.query.triggerType ?? '').trim();
    const keyword = String(req.query.keyword ?? '').trim().toLowerCase();

    const filtered = db.jobLogs
      .filter((l) => {
        if (jobId && Number.isFinite(jobId) && l.jobId !== jobId) return false;
        if ((status === 'success' || status === 'failed') && l.status !== status) return false;
        if ((triggerType === 'auto' || triggerType === 'manual') && l.triggerType !== triggerType) {
          return false;
        }
        if (keyword) {
          return (
            l.jobName.toLowerCase().includes(keyword) ||
            l.invokeTarget.toLowerCase().includes(keyword) ||
            l.message.toLowerCase().includes(keyword) ||
            l.triggeredBy.toLowerCase().includes(keyword)
          );
        }
        return true;
      })
      .sort((a, b) => b.id - a.id);

    const start = (page - 1) * pageSize;
    sendResponse(res, 200, 'success', filtered.slice(start, start + pageSize), filtered.length);
  });

  router.delete('/jobs/logs/clear', requirePermission('system:job:delete'), (req, res) => {
    const db = getDb();
    const jobIdParam = String(req.query.jobId ?? '').trim();
    const jobId = jobIdParam ? Number(jobIdParam) : null;
    const before = db.jobLogs.length;
    if (jobId && Number.isFinite(jobId)) {
      db.jobLogs = db.jobLogs.filter((l) => l.jobId !== jobId);
    } else {
      db.jobLogs = [];
    }
    const removed = before - db.jobLogs.length;
    persistDb(db);
    sendResponse(res, 200, `已清空 ${removed} 条执行日志`, { removed });
  });

  router.get('/jobs', requirePermission('system:job:list'), (req, res) => {
    const db = getDb();
    const { page, pageSize } = parsePagination(req.query);
    const keyword = String(req.query.keyword ?? '').trim().toLowerCase();
    const jobGroup = String(req.query.jobGroup ?? '').trim();
    const statusFilter = String(req.query.status ?? '').trim();

    const filtered = db.jobs
      .filter((j) => {
        if (jobGroup && j.jobGroup !== jobGroup) return false;
        if ((statusFilter === '0' || statusFilter === '1') && String(j.status) !== statusFilter) {
          return false;
        }
        if (keyword) {
          return (
            j.jobName.toLowerCase().includes(keyword) ||
            j.invokeTarget.toLowerCase().includes(keyword) ||
            j.cronExpr.toLowerCase().includes(keyword) ||
            j.remark.toLowerCase().includes(keyword)
          );
        }
        return true;
      })
      .sort((a, b) => a.id - b.id);

    const start = (page - 1) * pageSize;
    sendResponse(
      res,
      200,
      'success',
      filtered.slice(start, start + pageSize).map(serializeJob),
      filtered.length,
    );
  });

  router.post('/jobs', requirePermission('system:job:create'), (req, res) => {
    const parsed = jobSchema.safeParse(req.body);
    if (!parsed.success) {
      sendResponse(res, 400, parsed.error.issues[0]?.message ?? '参数校验失败', null);
      return;
    }
    const db = getDb();
    const nowIso = new Date().toISOString();
    db.seq.jobs += 1;
    const job: JobRecord = {
      id: db.seq.jobs,
      jobName: parsed.data.jobName,
      jobGroup: parsed.data.jobGroup,
      invokeTarget: parsed.data.invokeTarget,
      cronExpr: parsed.data.cronExpr,
      status: parsed.data.status,
      remark: parsed.data.remark,
      runCount: 0,
      failCount: 0,
      lastRunAt: null,
      lastRunStatus: null,
      lastRunMessage: '',
      createdBy: req.auth!.user.username,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    db.jobs.push(job);
    persistDb(db);
    sendResponse(res, 200, '定时任务已创建', serializeJob(job));
  });

  router.put('/jobs/:id', requirePermission('system:job:update'), (req, res) => {
    const id = Number(req.params.id);
    const parsed = jobSchema.safeParse(req.body);
    if (!parsed.success) {
      sendResponse(res, 400, parsed.error.issues[0]?.message ?? '参数校验失败', null);
      return;
    }
    const db = getDb();
    const job = db.jobs.find((j) => j.id === id);
    if (!job) {
      sendResponse(res, 404, '定时任务不存在', null);
      return;
    }
    job.jobName = parsed.data.jobName;
    job.jobGroup = parsed.data.jobGroup;
    job.invokeTarget = parsed.data.invokeTarget;
    job.cronExpr = parsed.data.cronExpr;
    job.status = parsed.data.status;
    job.remark = parsed.data.remark;
    job.updatedAt = new Date().toISOString();
    persistDb(db);
    sendResponse(res, 200, '定时任务已更新', serializeJob(job));
  });

  router.patch('/jobs/:id/status', requirePermission('system:job:update'), (req, res) => {
    const id = Number(req.params.id);
    const parsed = z.object({ status: z.union([z.literal(0), z.literal(1)]) }).safeParse(req.body);
    if (!parsed.success) {
      sendResponse(res, 400, '状态参数不合法', null);
      return;
    }
    const db = getDb();
    const job = db.jobs.find((j) => j.id === id);
    if (!job) {
      sendResponse(res, 404, '定时任务不存在', null);
      return;
    }
    job.status = parsed.data.status;
    job.updatedAt = new Date().toISOString();
    persistDb(db);
    sendResponse(res, 200, job.status === 1 ? '任务已启用调度' : '任务已暂停调度', serializeJob(job));
  });

  router.post('/jobs/:id/run', requirePermission('system:job:run'), (req, res) => {
    const id = Number(req.params.id);
    const result = runJobById(id, 'manual', req.auth!.user.username);
    if (!result) {
      sendResponse(res, 404, '定时任务不存在', null);
      return;
    }
    sendResponse(res, 200, result.log.message, {
      job: serializeJob(result.job),
      log: result.log,
    });
  });

  router.delete('/jobs/:id', requirePermission('system:job:delete'), (req, res) => {
    const id = Number(req.params.id);
    const db = getDb();
    const idx = db.jobs.findIndex((j) => j.id === id);
    if (idx === -1) {
      sendResponse(res, 404, '定时任务不存在', null);
      return;
    }
    db.jobs.splice(idx, 1);
    db.jobLogs = db.jobLogs.filter((l) => l.jobId !== id);
    persistDb(db);
    sendResponse(res, 200, '定时任务已删除', null);
  });

  startJobScheduler();

  // ==================== API KEYS & ACCESS TOKENS ====================
  const serializeApiKey = (k: ApiKeyRecord) => ({
    id: k.id,
    name: k.name,
    keyPrefix: k.keyPrefix,
    keyMasked: k.keyMasked,
    ownerId: k.ownerId,
    ownerUsername: k.ownerUsername,
    scopes: k.scopes,
    allowedIps: k.allowedIps,
    status: k.status,
    expiresAt: k.expiresAt,
    usageCount: k.usageCount,
    lastUsedAt: k.lastUsedAt,
    lastUsedIp: k.lastUsedIp,
    remark: k.remark,
    createdBy: k.createdBy,
    createdAt: k.createdAt,
    updatedAt: k.updatedAt,
  });

  const apiKeySchema = z.object({
    name: z.string().trim().min(2, '密钥名称至少 2 个字符').max(60, '密钥名称不能超过 60 字'),
    scopes: z.array(z.string().trim().min(1)).min(1, '请至少选择 1 个授权权限范围').max(40),
    allowedIps: z.array(z.string().trim().min(2)).max(20).optional().default([]),
    expiresAt: z.string().trim().nullable().optional().default(null),
    remark: z.string().trim().max(200).optional().default(''),
  });

  const validateAllowedIps = (ips: string[]): string[] | null => {
    const out: string[] = [];
    for (const raw of ips) {
      const normalized = normalizeIp(raw);
      if (!normalized) continue;
      if (!isValidIpOrCidr(normalized)) return null;
      if (!out.includes(normalized)) out.push(normalized);
    }
    return out;
  };

  const getAvailableApiKeyScopes = () => {
    const db = getDb();
    return db.menus
      .filter((m) => m.status === 1 && m.permissionKey && m.permissionKey !== 'system:directory' && m.type !== 'directory')
      .map((m) => ({
        key: m.permissionKey,
        label: m.name,
        type: m.type,
      }))
      .filter((item, idx, arr) => arr.findIndex((x) => x.key === item.key) === idx)
      .sort((a, b) => a.key.localeCompare(b.key));
  };

  router.get('/api-keys/stats', requirePermission('system:api_key:list'), (_req, res) => {
    const db = getDb();
    const nowMs = Date.now();
    let activeKeys = 0;
    let revokedKeys = 0;
    let expiredKeys = 0;
    let totalUsage = 0;
    for (const k of db.apiKeys) {
      totalUsage += k.usageCount;
      const isExpired = Boolean(k.expiresAt && new Date(k.expiresAt).getTime() <= nowMs);
      if (isExpired) expiredKeys += 1;
      else if (k.status === 1) activeKeys += 1;
      else revokedKeys += 1;
    }
    sendResponse(res, 200, 'success', {
      totalKeys: db.apiKeys.length,
      activeKeys,
      revokedKeys,
      expiredKeys,
      totalUsage,
      availableScopes: getAvailableApiKeyScopes(),
    });
  });

  router.get('/api-keys', requirePermission('system:api_key:list'), (req, res) => {
    const db = getDb();
    const { page, pageSize } = parsePagination(req.query);
    const keyword = String(req.query.keyword ?? '').trim().toLowerCase();
    const statusFilter = String(req.query.status ?? '').trim();

    const filtered = db.apiKeys
      .filter((k) => {
        if ((statusFilter === '0' || statusFilter === '1') && String(k.status) !== statusFilter) {
          return false;
        }
        if (keyword) {
          return (
            k.name.toLowerCase().includes(keyword) ||
            k.keyPrefix.toLowerCase().includes(keyword) ||
            k.ownerUsername.toLowerCase().includes(keyword) ||
            k.remark.toLowerCase().includes(keyword) ||
            k.scopes.some((s) => s.toLowerCase().includes(keyword))
          );
        }
        return true;
      })
      .sort((a, b) => b.id - a.id);

    const start = (page - 1) * pageSize;
    sendResponse(
      res,
      200,
      'success',
      filtered.slice(start, start + pageSize).map(serializeApiKey),
      filtered.length,
    );
  });

  router.post('/api-keys', requirePermission('system:api_key:create'), (req, res) => {
    const parsed = apiKeySchema.safeParse(req.body);
    if (!parsed.success) {
      sendResponse(res, 400, parsed.error.issues[0]?.message ?? '参数校验失败', null);
      return;
    }
    const allowedIps = validateAllowedIps(parsed.data.allowedIps);
    if (allowedIps === null) {
      sendResponse(res, 400, '允许访问 IP 列表中包含无效的 IP 或 CIDR 格式', null);
      return;
    }
    let expiresAt: string | null = null;
    if (parsed.data.expiresAt) {
      const ms = new Date(parsed.data.expiresAt).getTime();
      if (!Number.isFinite(ms)) {
        sendResponse(res, 400, '过期时间格式不合法', null);
        return;
      }
      expiresAt = new Date(ms).toISOString();
    }

    const caller = req.auth!;
    const uniqueScopes = Array.from(new Set(parsed.data.scopes));
    if (!caller.isSuperAdmin) {
      const unauthorized = uniqueScopes.find((s) => !caller.permissions.includes(s));
      if (unauthorized) {
        sendResponse(res, 403, `不可授予超出本人权限范围的标识：${unauthorized}`, null);
        return;
      }
    }

    const db = getDb();
    const validPermKeys = new Set(getAvailableApiKeyScopes().map((s) => s.key));
    const invalidScope = uniqueScopes.find((s) => !validPermKeys.has(s));
    if (invalidScope) {
      sendResponse(res, 400, `未知的权限标识：${invalidScope}`, null);
      return;
    }

    const generated = generateApiKey();
    const nowIso = new Date().toISOString();
    db.seq.apiKeys += 1;
    const record: ApiKeyRecord = {
      id: db.seq.apiKeys,
      name: parsed.data.name,
      keyPrefix: generated.keyPrefix,
      keyMasked: generated.keyMasked,
      keyHash: generated.keyHash,
      ownerId: caller.user.id,
      ownerUsername: caller.user.username,
      scopes: uniqueScopes,
      allowedIps,
      status: 1,
      expiresAt,
      usageCount: 0,
      lastUsedAt: null,
      lastUsedIp: '',
      remark: parsed.data.remark,
      createdBy: caller.user.username,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    db.apiKeys.push(record);
    persistDb(db);
    dispatchWebhookEvent(
      'api_key.created',
      { id: record.id, name: record.name, keyPrefix: record.keyPrefix, scopeCount: record.scopes.length },
      caller.user.username,
    );
    sendResponse(res, 200, 'API 密钥已创建，请立即保存（关闭后将无法再次查看明文）', {
      apiKey: serializeApiKey(record),
      plainKey: generated.plainKey,
    });
  });

  router.put('/api-keys/:id', requirePermission('system:api_key:update'), (req, res) => {
    const id = Number(req.params.id);
    const parsed = apiKeySchema.safeParse(req.body);
    if (!parsed.success) {
      sendResponse(res, 400, parsed.error.issues[0]?.message ?? '参数校验失败', null);
      return;
    }
    const allowedIps = validateAllowedIps(parsed.data.allowedIps);
    if (allowedIps === null) {
      sendResponse(res, 400, '允许访问 IP 列表中包含无效的 IP 或 CIDR 格式', null);
      return;
    }
    let expiresAt: string | null = null;
    if (parsed.data.expiresAt) {
      const ms = new Date(parsed.data.expiresAt).getTime();
      if (!Number.isFinite(ms)) {
        sendResponse(res, 400, '过期时间格式不合法', null);
        return;
      }
      expiresAt = new Date(ms).toISOString();
    }

    const db = getDb();
    const record = db.apiKeys.find((k) => k.id === id);
    if (!record) {
      sendResponse(res, 404, 'API 密钥不存在', null);
      return;
    }

    const caller = req.auth!;
    const uniqueScopes = Array.from(new Set(parsed.data.scopes));
    if (!caller.isSuperAdmin) {
      const unauthorized = uniqueScopes.find((s) => !caller.permissions.includes(s));
      if (unauthorized) {
        sendResponse(res, 403, `不可授予超出本人权限范围的标识：${unauthorized}`, null);
        return;
      }
    }
    const validPermKeys = new Set(getAvailableApiKeyScopes().map((s) => s.key));
    const invalidScope = uniqueScopes.find((s) => !validPermKeys.has(s));
    if (invalidScope) {
      sendResponse(res, 400, `未知的权限标识：${invalidScope}`, null);
      return;
    }

    record.name = parsed.data.name;
    record.scopes = uniqueScopes;
    record.allowedIps = allowedIps;
    record.expiresAt = expiresAt;
    record.remark = parsed.data.remark;
    record.updatedAt = new Date().toISOString();
    persistDb(db);
    sendResponse(res, 200, 'API 密钥配置已更新', serializeApiKey(record));
  });

  router.patch('/api-keys/:id/status', requirePermission('system:api_key:update'), (req, res) => {
    const id = Number(req.params.id);
    const parsed = z.object({ status: z.union([z.literal(0), z.literal(1)]) }).safeParse(req.body);
    if (!parsed.success) {
      sendResponse(res, 400, '状态参数不合法', null);
      return;
    }
    const db = getDb();
    const record = db.apiKeys.find((k) => k.id === id);
    if (!record) {
      sendResponse(res, 404, 'API 密钥不存在', null);
      return;
    }
    record.status = parsed.data.status;
    record.updatedAt = new Date().toISOString();
    persistDb(db);
    sendResponse(res, 200, record.status === 1 ? 'API 密钥已启用' : 'API 密钥已停用', serializeApiKey(record));
  });

  router.post('/api-keys/:id/rotate', requirePermission('system:api_key:update'), (req, res) => {
    const id = Number(req.params.id);
    const db = getDb();
    const record = db.apiKeys.find((k) => k.id === id);
    if (!record) {
      sendResponse(res, 404, 'API 密钥不存在', null);
      return;
    }
    const generated = generateApiKey();
    record.keyPrefix = generated.keyPrefix;
    record.keyMasked = generated.keyMasked;
    record.keyHash = generated.keyHash;
    record.status = 1;
    record.updatedAt = new Date().toISOString();
    persistDb(db);
    dispatchWebhookEvent(
      'api_key.rotated',
      { id: record.id, name: record.name, keyPrefix: record.keyPrefix },
      req.auth!.user.username,
    );
    sendResponse(res, 200, '密钥已轮换，旧密钥立即失效，请立即保存新明文密钥', {
      apiKey: serializeApiKey(record),
      plainKey: generated.plainKey,
    });
  });

  router.delete('/api-keys/:id', requirePermission('system:api_key:delete'), (req, res) => {
    const id = Number(req.params.id);
    const db = getDb();
    const idx = db.apiKeys.findIndex((k) => k.id === id);
    if (idx === -1) {
      sendResponse(res, 404, 'API 密钥不存在', null);
      return;
    }
    db.apiKeys.splice(idx, 1);
    persistDb(db);
    sendResponse(res, 200, 'API 密钥已永久删除', null);
  });

  // ==================== WEBHOOK SUBSCRIPTIONS & DELIVERIES ====================

  const serializeWebhook = (w: WebhookRecord) => ({
    id: w.id,
    name: w.name,
    url: w.url,
    secretMasked: w.secretMasked,
    hasSecret: Boolean(w.secretEnc),
    events: w.events,
    status: w.status,
    remark: w.remark,
    deliveryCount: w.deliveryCount,
    failCount: w.failCount,
    lastDeliveryAt: w.lastDeliveryAt,
    lastDeliveryStatus: w.lastDeliveryStatus,
    lastStatusCode: w.lastStatusCode,
    createdBy: w.createdBy,
    createdAt: w.createdAt,
    updatedAt: w.updatedAt,
  });

  const webhookSchema = z.object({
    name: z.string().trim().min(2, '订阅名称长度需在 2-60 字之间').max(60, '订阅名称长度需在 2-60 字之间'),
    url: z.string().trim().min(8, '请输入合法的回调 URL').max(512, 'URL 长度不能超过 512 字符'),
    events: z.array(z.string().trim().min(1)).min(1, '请至少订阅 1 个事件').max(20, '订阅事件不能超过 20 个'),
    remark: z.string().trim().max(200, '备注长度不能超过 200 字').optional().default(''),
  });

  router.get('/webhooks/stats', requirePermission('system:webhook:list'), (_req, res) => {
    const db = getDb();
    const todayPrefix = new Date().toISOString().slice(0, 10);
    let activeWebhooks = 0;
    for (const w of db.webhooks) {
      if (w.status === 1) activeWebhooks += 1;
    }
    let todayDeliveries = 0;
    let todayFailed = 0;
    for (const d of db.webhookDeliveries) {
      if (d.deliveredAt.startsWith(todayPrefix)) {
        todayDeliveries += 1;
        if (d.status === 'failed') todayFailed += 1;
      }
    }
    sendResponse(res, 200, 'success', {
      totalWebhooks: db.webhooks.length,
      activeWebhooks,
      todayDeliveries,
      todayFailed,
      availableEvents: WEBHOOK_EVENTS,
    });
  });

  router.get('/webhooks/deliveries', requirePermission('system:webhook:list'), (req, res) => {
    const db = getDb();
    const { page, pageSize } = parsePagination(req.query);
    const webhookId = req.query.webhookId ? Number(req.query.webhookId) : 0;
    const event = String(req.query.event ?? '').trim();
    const status = String(req.query.status ?? '').trim();
    const keyword = String(req.query.keyword ?? '').trim().toLowerCase();

    const filtered = db.webhookDeliveries.filter((d) => {
      if (webhookId > 0 && d.webhookId !== webhookId) return false;
      if (event && d.event !== event) return false;
      if ((status === 'success' || status === 'failed') && d.status !== status) return false;
      if (
        keyword &&
        !d.webhookName.toLowerCase().includes(keyword) &&
        !d.event.toLowerCase().includes(keyword) &&
        !d.url.toLowerCase().includes(keyword) &&
        !d.errorMessage.toLowerCase().includes(keyword)
      ) {
        return false;
      }
      return true;
    });
    const total = filtered.length;
    const items = filtered.slice((page - 1) * pageSize, page * pageSize);
    sendResponse(res, 200, 'success', items, total);
  });

  router.post('/webhooks/deliveries/:id/retry', requirePermission('system:webhook:update'), async (req, res) => {
    const id = Number(req.params.id);
    const db = getDb();
    const prev = db.webhookDeliveries.find((d) => d.id === id);
    if (!prev) {
      sendResponse(res, 404, '投递记录不存在', null);
      return;
    }
    const webhook = db.webhooks.find((w) => w.id === prev.webhookId);
    if (!webhook) {
      sendResponse(res, 404, '关联的 Webhook 订阅已不存在', null);
      return;
    }
    let payloadData: unknown = { retriedFromDeliveryId: prev.id };
    try {
      const parsedPayload = JSON.parse(prev.requestPayload) as { data?: unknown };
      if (parsedPayload && typeof parsedPayload === 'object' && 'data' in parsedPayload) {
        payloadData = parsedPayload.data;
      }
    } catch {
      // Keep fallback retry payload
    }
    const delivery = await deliverWebhook(
      webhook,
      prev.event,
      payloadData,
      'retry',
      req.auth!.user.username,
    );
    sendResponse(
      res,
      200,
      delivery.status === 'success' ? '重试投递成功' : `重试投递失败：${delivery.errorMessage || '目标异常'}`,
      delivery,
    );
  });

  router.delete('/webhooks/deliveries/clear', requirePermission('system:webhook:delete'), (req, res) => {
    const db = getDb();
    const webhookId = req.query.webhookId ? Number(req.query.webhookId) : 0;
    const before = db.webhookDeliveries.length;
    if (webhookId > 0) {
      db.webhookDeliveries = db.webhookDeliveries.filter((d) => d.webhookId !== webhookId);
    } else {
      db.webhookDeliveries = [];
    }
    persistDb(db);
    sendResponse(res, 200, `已清空 ${before - db.webhookDeliveries.length} 条投递记录`, {
      removed: before - db.webhookDeliveries.length,
    });
  });

  router.get('/webhooks', requirePermission('system:webhook:list'), (req, res) => {
    const db = getDb();
    const { page, pageSize } = parsePagination(req.query);
    const keyword = String(req.query.keyword ?? '').trim().toLowerCase();
    const status = String(req.query.status ?? '').trim();

    const filtered = db.webhooks
      .filter((w) => {
        if ((status === '0' || status === '1') && String(w.status) !== status) return false;
        if (
          keyword &&
          !w.name.toLowerCase().includes(keyword) &&
          !w.url.toLowerCase().includes(keyword) &&
          !w.remark.toLowerCase().includes(keyword) &&
          !w.events.some((ev) => ev.toLowerCase().includes(keyword))
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => b.id - a.id);

    const total = filtered.length;
    const items = filtered.slice((page - 1) * pageSize, page * pageSize).map(serializeWebhook);
    sendResponse(res, 200, 'success', items, total);
  });

  router.post('/webhooks', requirePermission('system:webhook:create'), async (req, res) => {
    const parsed = webhookSchema.safeParse(req.body);
    if (!parsed.success) {
      sendResponse(res, 400, parsed.error.issues[0]?.message ?? '参数校验失败', null);
      return;
    }
    const events = Array.from(new Set(parsed.data.events));
    for (const ev of events) {
      if (!WEBHOOK_EVENT_SET.has(ev)) {
        sendResponse(res, 400, `未知的订阅事件：${ev}`, null);
        return;
      }
    }
    const targetCheck = await resolveAndValidateWebhookTarget(parsed.data.url);
    if (!targetCheck.ok) {
      sendResponse(res, 400, targetCheck.error, null);
      return;
    }
    const { plainSecret, secretMasked } = generateWebhookSecret();
    const secretEnc = encryptWebhookSecret(plainSecret);
    const now = new Date().toISOString();
    const db = getDb();
    db.seq.webhooks += 1;
    const record: WebhookRecord = {
      id: db.seq.webhooks,
      name: parsed.data.name,
      url: parsed.data.url,
      secretMasked,
      secretEnc,
      events,
      status: 1,
      remark: parsed.data.remark,
      deliveryCount: 0,
      failCount: 0,
      lastDeliveryAt: null,
      lastDeliveryStatus: null,
      lastStatusCode: null,
      createdBy: req.auth!.user.username,
      createdAt: now,
      updatedAt: now,
    };
    db.webhooks.push(record);
    persistDb(db);
    sendResponse(res, 200, 'Webhook 已创建，请立即保存签名密钥（关闭后将无法再次查看明文）', {
      webhook: serializeWebhook(record),
      plainSecret,
    });
  });

  router.put('/webhooks/:id', requirePermission('system:webhook:update'), async (req, res) => {
    const id = Number(req.params.id);
    const parsed = webhookSchema.safeParse(req.body);
    if (!parsed.success) {
      sendResponse(res, 400, parsed.error.issues[0]?.message ?? '参数校验失败', null);
      return;
    }
    const events = Array.from(new Set(parsed.data.events));
    for (const ev of events) {
      if (!WEBHOOK_EVENT_SET.has(ev)) {
        sendResponse(res, 400, `未知的订阅事件：${ev}`, null);
        return;
      }
    }
    const targetCheck = await resolveAndValidateWebhookTarget(parsed.data.url);
    if (!targetCheck.ok) {
      sendResponse(res, 400, targetCheck.error, null);
      return;
    }
    const db = getDb();
    const record = db.webhooks.find((w) => w.id === id);
    if (!record) {
      sendResponse(res, 404, 'Webhook 订阅不存在', null);
      return;
    }
    record.name = parsed.data.name;
    record.url = parsed.data.url;
    record.events = events;
    record.remark = parsed.data.remark;
    record.updatedAt = new Date().toISOString();
    persistDb(db);
    sendResponse(res, 200, 'Webhook 订阅配置已更新', serializeWebhook(record));
  });

  router.patch('/webhooks/:id/status', requirePermission('system:webhook:update'), (req, res) => {
    const id = Number(req.params.id);
    const parsed = z.object({ status: z.union([z.literal(0), z.literal(1)]) }).safeParse(req.body);
    if (!parsed.success) {
      sendResponse(res, 400, '状态参数不合法', null);
      return;
    }
    const db = getDb();
    const record = db.webhooks.find((w) => w.id === id);
    if (!record) {
      sendResponse(res, 404, 'Webhook 订阅不存在', null);
      return;
    }
    if (parsed.data.status === 1 && !record.secretEnc) {
      sendResponse(res, 400, '该示例订阅尚未置入签名密钥，请先执行「轮换密钥」后再启用', null);
      return;
    }
    record.status = parsed.data.status;
    record.updatedAt = new Date().toISOString();
    persistDb(db);
    sendResponse(res, 200, record.status === 1 ? 'Webhook 订阅已启用' : 'Webhook 订阅已停用', serializeWebhook(record));
  });

  router.post('/webhooks/:id/rotate-secret', requirePermission('system:webhook:update'), (req, res) => {
    const id = Number(req.params.id);
    const db = getDb();
    const record = db.webhooks.find((w) => w.id === id);
    if (!record) {
      sendResponse(res, 404, 'Webhook 订阅不存在', null);
      return;
    }
    const { plainSecret, secretMasked } = generateWebhookSecret();
    record.secretMasked = secretMasked;
    record.secretEnc = encryptWebhookSecret(plainSecret);
    record.updatedAt = new Date().toISOString();
    persistDb(db);
    sendResponse(res, 200, '签名密钥已轮换，请立即保存新明文密钥', {
      webhook: serializeWebhook(record),
      plainSecret,
    });
  });

  router.post('/webhooks/:id/test', requirePermission('system:webhook:update'), async (req, res) => {
    const id = Number(req.params.id);
    const db = getDb();
    const record = db.webhooks.find((w) => w.id === id);
    if (!record) {
      sendResponse(res, 404, 'Webhook 订阅不存在', null);
      return;
    }
    const delivery = await deliverWebhook(
      record,
      'webhook.ping',
      { message: 'ping', webhookId: record.id, webhookName: record.name },
      'test',
      req.auth!.user.username,
    );
    sendResponse(
      res,
      200,
      delivery.status === 'success' ? '测试事件已成功投递' : `测试投递失败：${delivery.errorMessage || '目标异常'}`,
      delivery,
    );
  });

  router.delete('/webhooks/:id', requirePermission('system:webhook:delete'), (req, res) => {
    const id = Number(req.params.id);
    const db = getDb();
    const idx = db.webhooks.findIndex((w) => w.id === id);
    if (idx === -1) {
      sendResponse(res, 404, 'Webhook 订阅不存在', null);
      return;
    }
    db.webhooks.splice(idx, 1);
    db.webhookDeliveries = db.webhookDeliveries.filter((d) => d.webhookId !== id);
    persistDb(db);
    sendResponse(res, 200, 'Webhook 订阅及关联投递记录已删除', null);
  });

  // API 404 fallback
  router.use((_req, res) => {
    sendResponse(res, 404, '接口不存在', null);
  });

  return router;
}
