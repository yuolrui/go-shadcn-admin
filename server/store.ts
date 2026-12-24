import fs from 'node:fs';
import path from 'node:path';
import { hashApiKey, hashPassword } from './crypto.ts';
import type {
  ApiKeyRecord,
  ConfigRecord,
  DatabaseState,
  DeptRecord,
  DictItemRecord,
  DictTypeRecord,
  IpRuleRecord,
  JobLogRecord,
  JobRecord,
  LoginLogRecord,
  MenuRecord,
  NoticeReadRecord,
  NoticeRecord,
  OperationLogRecord,
  RoleMenuRecord,
  RoleRecord,
  SessionRecord,
  UserRecord,
  UserRoleRecord,
  WebhookDeliveryRecord,
  WebhookRecord,
} from './types.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_PATH = path.resolve(DATA_DIR, 'store.json');

function daysAgoIso(daysAgo: number, hourOffset = 10, minuteOffset = 15): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - daysAgo);
  d.setUTCHours(hourOffset, minuteOffset, 0, 0);
  return d.toISOString();
}

function createDefaultConfigs(baseTime: string): ConfigRecord[] {
  return [
    {
      id: 1,
      configKey: 'sys.site.name',
      configName: '站点名称',
      configValue: 'go-shadcn-admin',
      group: 'site',
      valueType: 'string',
      isSystem: true,
      remark: '展示在登录页、侧边栏顶部与浏览器标签页标题',
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 2,
      configKey: 'sys.site.subtitle',
      configName: '站点副标题',
      configValue: '企业通用后台管理平台',
      group: 'site',
      valueType: 'string',
      isSystem: true,
      remark: '展示在登录页品牌区域主标题',
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 3,
      configKey: 'sys.ui.defaultRange',
      configName: '大盘默认时间跨度',
      configValue: '7d',
      group: 'site',
      valueType: 'select',
      isSystem: true,
      remark: '可选 7d（近 7 天）或 30d（近 30 天）',
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 4,
      configKey: 'sys.security.jwtExpireHours',
      configName: '令牌有效期（小时）',
      configValue: String(Math.max(1, Number(process.env.JWT_EXPIRE_HOURS) || 8)),
      group: 'security',
      valueType: 'number',
      isSystem: true,
      remark: '新签发 JWT Access Token 的有效时长（1-168 小时）',
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 5,
      configKey: 'sys.security.loginMaxAttempts',
      configName: '登录最大失败次数',
      configValue: String(Math.max(3, Number(process.env.LOGIN_MAX_ATTEMPTS) || 5)),
      group: 'security',
      valueType: 'number',
      isSystem: true,
      remark: '同一账号 + IP 连续输错密码达到阈值后触发临时锁定',
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 6,
      configKey: 'sys.security.loginLockMinutes',
      configName: '登录锁定时长（分钟）',
      configValue: String(Math.max(1, Number(process.env.LOGIN_LOCK_MINUTES) || 10)),
      group: 'security',
      valueType: 'number',
      isSystem: true,
      remark: '触发登录失败锁定后需等待的分钟数',
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 7,
      configKey: 'sys.security.passwordMinLength',
      configName: '密码最小长度',
      configValue: '6',
      group: 'security',
      valueType: 'number',
      isSystem: true,
      remark: '新建用户、重置密码与个人中心修改密码时的最短长度校验',
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 8,
      configKey: 'sys.log.retentionCap',
      configName: '操作日志保留上限',
      configValue: '2000',
      group: 'system',
      valueType: 'number',
      isSystem: true,
      remark: '本地预览存储中保留的最近审计日志条数（200-10000）',
      createdAt: baseTime,
      updatedAt: baseTime,
    },
  ];
}

function createPhase2ConfigMenus(baseTime: string): MenuRecord[] {
  return [
    {
      id: 70,
      parentId: 2,
      name: '系统配置',
      type: 'menu',
      path: '/system/configs',
      component: 'pages/config',
      icon: 'SlidersHorizontal',
      permissionKey: 'system:config:list',
      sort: 6,
      hidden: false,
      keepAlive: true,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 71,
      parentId: 70,
      name: '新增配置',
      type: 'button',
      path: '',
      component: '',
      icon: '',
      permissionKey: 'system:config:create',
      sort: 1,
      hidden: false,
      keepAlive: false,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 72,
      parentId: 70,
      name: '修改配置',
      type: 'button',
      path: '',
      component: '',
      icon: '',
      permissionKey: 'system:config:update',
      sort: 2,
      hidden: false,
      keepAlive: false,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 73,
      parentId: 70,
      name: '删除配置',
      type: 'button',
      path: '',
      component: '',
      icon: '',
      permissionKey: 'system:config:delete',
      sort: 3,
      hidden: false,
      keepAlive: false,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
  ];
}

const DEFAULT_USER_DEPT_MAP: Record<number, number> = {
  1: 1, // admin -> 总公司
  2: 7, // operator -> 客户支持组
  3: 8, // auditor -> 合规与审计部
  4: 5, // zhangwei -> 安全与运维部
  5: 5, // linfang -> 安全与运维部
  6: 6, // liuyang -> 产品运营中心
  7: 8, // zhaoyun -> 合规与审计部
  8: 7, // sunhao -> 客户支持组
  9: 5, // zhoulei -> 安全与运维部
  10: 7, // wujing -> 客户支持组
  11: 8, // zhengkai -> 合规与审计部
  12: 4, // huangli -> 前端体验组
  13: 3, // xutao -> 平台架构组
  14: 6, // gaoxue -> 产品运营中心
};

function createDefaultDepts(baseTime: string): DeptRecord[] {
  return [
    {
      id: 1,
      parentId: 0,
      deptName: '总公司',
      deptCode: 'hq',
      leader: '系统管理员',
      phone: '13800138000',
      sort: 1,
      status: 1,
      remark: '集团总部顶级组织节点',
      createdAt: baseTime,
      updatedAt: baseTime,
      deletedAt: null,
    },
    {
      id: 2,
      parentId: 1,
      deptName: '技术研发中心',
      deptCode: 'tech',
      leader: '张伟',
      phone: '13911223344',
      sort: 1,
      status: 1,
      remark: '核心平台架构、前端与运维体系',
      createdAt: baseTime,
      updatedAt: baseTime,
      deletedAt: null,
    },
    {
      id: 3,
      parentId: 2,
      deptName: '平台架构组',
      deptCode: 'arch',
      leader: '徐涛',
      phone: '13366778899',
      sort: 1,
      status: 1,
      remark: '后端服务、权限中心与数据底座',
      createdAt: baseTime,
      updatedAt: baseTime,
      deletedAt: null,
    },
    {
      id: 4,
      parentId: 2,
      deptName: '前端体验组',
      deptCode: 'fe',
      leader: '黄丽',
      phone: '13477889900',
      sort: 2,
      status: 1,
      remark: '中后台设计系统与交互研发',
      createdAt: baseTime,
      updatedAt: baseTime,
      deletedAt: null,
    },
    {
      id: 5,
      parentId: 2,
      deptName: '安全与运维部',
      deptCode: 'sec_ops',
      leader: '周磊',
      phone: '13622334456',
      sort: 3,
      status: 1,
      remark: '云基础设施、SRE 与应急响应',
      createdAt: baseTime,
      updatedAt: baseTime,
      deletedAt: null,
    },
    {
      id: 6,
      parentId: 1,
      deptName: '产品运营中心',
      deptCode: 'ops',
      leader: '刘洋',
      phone: '13755667788',
      sort: 2,
      status: 1,
      remark: '产品规划、区域运营与增长支持',
      createdAt: baseTime,
      updatedAt: baseTime,
      deletedAt: null,
    },
    {
      id: 7,
      parentId: 6,
      deptName: '客户支持组',
      deptCode: 'support',
      leader: '吴静',
      phone: '13588990011',
      sort: 1,
      status: 1,
      remark: '客户工单与一线问题响应',
      createdAt: baseTime,
      updatedAt: baseTime,
      deletedAt: null,
    },
    {
      id: 8,
      parentId: 1,
      deptName: '合规与审计部',
      deptCode: 'audit',
      leader: '陈建国',
      phone: '13800138002',
      sort: 3,
      status: 1,
      remark: '安全合规审查与内控审计',
      createdAt: baseTime,
      updatedAt: baseTime,
      deletedAt: null,
    },
  ];
}

function createPhase2DeptMenus(baseTime: string): MenuRecord[] {
  return [
    {
      id: 80,
      parentId: 2,
      name: '部门管理',
      type: 'menu',
      path: '/system/depts',
      component: 'pages/dept',
      icon: 'Building2',
      permissionKey: 'system:dept:list',
      sort: 1,
      hidden: false,
      keepAlive: true,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 81,
      parentId: 80,
      name: '新增部门',
      type: 'button',
      path: '',
      component: '',
      icon: '',
      permissionKey: 'system:dept:create',
      sort: 1,
      hidden: false,
      keepAlive: false,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 82,
      parentId: 80,
      name: '编辑部门',
      type: 'button',
      path: '',
      component: '',
      icon: '',
      permissionKey: 'system:dept:update',
      sort: 2,
      hidden: false,
      keepAlive: false,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 83,
      parentId: 80,
      name: '删除部门',
      type: 'button',
      path: '',
      component: '',
      icon: '',
      permissionKey: 'system:dept:delete',
      sort: 3,
      hidden: false,
      keepAlive: false,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
  ];
}

function createPhase2NoticeMenus(baseTime: string): MenuRecord[] {
  return [
    {
      id: 90,
      parentId: 2,
      name: '通知公告',
      type: 'menu',
      path: '/system/notices',
      component: 'pages/notice',
      icon: 'Bell',
      permissionKey: 'system:notice:list',
      sort: 7,
      hidden: false,
      keepAlive: true,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 91,
      parentId: 90,
      name: '新增公告',
      type: 'button',
      path: '',
      component: '',
      icon: '',
      permissionKey: 'system:notice:create',
      sort: 1,
      hidden: false,
      keepAlive: false,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 92,
      parentId: 90,
      name: '编辑公告',
      type: 'button',
      path: '',
      component: '',
      icon: '',
      permissionKey: 'system:notice:update',
      sort: 2,
      hidden: false,
      keepAlive: false,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 93,
      parentId: 90,
      name: '删除公告',
      type: 'button',
      path: '',
      component: '',
      icon: '',
      permissionKey: 'system:notice:delete',
      sort: 3,
      hidden: false,
      keepAlive: false,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 94,
      parentId: 90,
      name: '发布公告',
      type: 'button',
      path: '',
      component: '',
      icon: '',
      permissionKey: 'system:notice:publish',
      sort: 4,
      hidden: false,
      keepAlive: false,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
  ];
}

function createPhase2SessionMenus(baseTime: string): MenuRecord[] {
  return [
    {
      id: 100,
      parentId: 2,
      name: '在线会话',
      type: 'menu',
      path: '/system/sessions',
      component: 'pages/session',
      icon: 'MonitorCheck',
      permissionKey: 'system:session:list',
      sort: 8,
      hidden: false,
      keepAlive: true,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 101,
      parentId: 100,
      name: '强退会话',
      type: 'button',
      path: '',
      component: '',
      icon: '',
      permissionKey: 'system:session:revoke',
      sort: 1,
      hidden: false,
      keepAlive: false,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
  ];
}

function createPhase2LoginLogMenus(baseTime: string): MenuRecord[] {
  return [
    {
      id: 110,
      parentId: 2,
      name: '登录日志',
      type: 'menu',
      path: '/system/login-logs',
      component: 'pages/login-log',
      icon: 'ShieldAlert',
      permissionKey: 'system:login_log:list',
      sort: 9,
      hidden: false,
      keepAlive: false,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 111,
      parentId: 110,
      name: '导出登录日志',
      type: 'button',
      path: '',
      component: '',
      icon: '',
      permissionKey: 'system:login_log:export',
      sort: 1,
      hidden: false,
      keepAlive: false,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
  ];
}

function createPhase2IpRuleMenus(baseTime: string): MenuRecord[] {
  return [
    {
      id: 120,
      parentId: 2,
      name: 'IP 访问控制',
      type: 'menu',
      path: '/system/ip-rules',
      component: 'pages/ip-rule',
      icon: 'ShieldBan',
      permissionKey: 'system:ip_rule:list',
      sort: 10,
      hidden: false,
      keepAlive: false,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 121,
      parentId: 120,
      name: '新增规则',
      type: 'button',
      path: '',
      component: '',
      icon: '',
      permissionKey: 'system:ip_rule:create',
      sort: 1,
      hidden: false,
      keepAlive: false,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 122,
      parentId: 120,
      name: '编辑规则',
      type: 'button',
      path: '',
      component: '',
      icon: '',
      permissionKey: 'system:ip_rule:update',
      sort: 2,
      hidden: false,
      keepAlive: false,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 123,
      parentId: 120,
      name: '删除规则',
      type: 'button',
      path: '',
      component: '',
      icon: '',
      permissionKey: 'system:ip_rule:delete',
      sort: 3,
      hidden: false,
      keepAlive: false,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
  ];
}

function createPhase2JobMenus(baseTime: string): MenuRecord[] {
  return [
    {
      id: 130,
      parentId: 2,
      name: '定时任务',
      type: 'menu',
      path: '/system/jobs',
      component: 'pages/job',
      icon: 'Timer',
      permissionKey: 'system:job:list',
      sort: 11,
      hidden: false,
      keepAlive: true,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 131,
      parentId: 130,
      name: '新增任务',
      type: 'button',
      path: '',
      component: '',
      icon: '',
      permissionKey: 'system:job:create',
      sort: 1,
      hidden: false,
      keepAlive: false,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 132,
      parentId: 130,
      name: '编辑任务',
      type: 'button',
      path: '',
      component: '',
      icon: '',
      permissionKey: 'system:job:update',
      sort: 2,
      hidden: false,
      keepAlive: false,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 133,
      parentId: 130,
      name: '删除任务',
      type: 'button',
      path: '',
      component: '',
      icon: '',
      permissionKey: 'system:job:delete',
      sort: 3,
      hidden: false,
      keepAlive: false,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 134,
      parentId: 130,
      name: '执行任务',
      type: 'button',
      path: '',
      component: '',
      icon: '',
      permissionKey: 'system:job:run',
      sort: 4,
      hidden: false,
      keepAlive: false,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
  ];
}

function createDefaultJobs(baseTime: string): JobRecord[] {
  return [
    {
      id: 1,
      jobName: '过期在线会话清理',
      jobGroup: 'security',
      invokeTarget: 'session.cleanExpired',
      cronExpr: '*/30 * * * *',
      status: 1,
      remark: '每 30 分钟扫描并标记已过期的 JWT 在线会话',
      runCount: 48,
      failCount: 0,
      lastRunAt: daysAgoIso(0, 8, 30),
      lastRunStatus: 'success',
      lastRunMessage: '会话清理完成：标记失效 0 条，当前活跃会话 2 条',
      createdBy: 'admin',
      createdAt: baseTime,
      updatedAt: daysAgoIso(0, 8, 30),
    },
    {
      id: 2,
      jobName: '过期 IP 规则自动停用',
      jobGroup: 'security',
      invokeTarget: 'ipRule.cleanExpired',
      cronExpr: '0 * * * *',
      status: 1,
      remark: '每小时停用已超过有效期的 IP 黑/白名单规则',
      runCount: 24,
      failCount: 0,
      lastRunAt: daysAgoIso(0, 8, 0),
      lastRunStatus: 'success',
      lastRunMessage: 'IP 规则巡检完成：自动停用过期规则 0 条，当前启用规则 2 条',
      createdBy: 'admin',
      createdAt: baseTime,
      updatedAt: daysAgoIso(0, 8, 0),
    },
    {
      id: 3,
      jobName: '审计与登录日志保留裁剪',
      jobGroup: 'audit',
      invokeTarget: 'log.pruneRetention',
      cronExpr: '0 3 * * *',
      status: 1,
      remark: '每日凌晨 03:00（UTC）按系统保留上限裁剪历史审计日志',
      runCount: 15,
      failCount: 0,
      lastRunAt: daysAgoIso(0, 3, 0),
      lastRunStatus: 'success',
      lastRunMessage: '日志裁剪完成（保留上限 2000）：操作日志清理 0 条，登录日志清理 0 条',
      createdBy: 'admin',
      createdAt: baseTime,
      updatedAt: daysAgoIso(0, 3, 0),
    },
    {
      id: 4,
      jobName: '通知公告阅读率汇总',
      jobGroup: 'notify',
      invokeTarget: 'notice.statsDigest',
      cronExpr: '0 9 * * *',
      status: 0,
      remark: '每日汇总已发布公告阅读回执（按需启用）',
      runCount: 5,
      failCount: 0,
      lastRunAt: daysAgoIso(1, 9, 0),
      lastRunStatus: 'success',
      lastRunMessage: '公告汇总完成：已发布 3 篇，启用账号 12 人，累计已读回执 4 次',
      createdBy: 'admin',
      createdAt: baseTime,
      updatedAt: daysAgoIso(1, 9, 5),
    },
    {
      id: 5,
      jobName: '系统核心数据健康巡检',
      jobGroup: 'system',
      invokeTarget: 'system.healthCheck',
      cronExpr: '*/15 * * * *',
      status: 1,
      remark: '每 15 分钟巡检用户、角色、部门与菜单状态完整性',
      runCount: 96,
      failCount: 0,
      lastRunAt: daysAgoIso(0, 8, 45),
      lastRunStatus: 'success',
      lastRunMessage: '系统巡检正常：启用用户 12，角色 4，部门 8，菜单节点 48',
      createdBy: 'admin',
      createdAt: baseTime,
      updatedAt: daysAgoIso(0, 8, 45),
    },
  ];
}

function createDefaultJobLogs(): JobLogRecord[] {
  return [
    {
      id: 1,
      jobId: 3,
      jobName: '审计与登录日志保留裁剪',
      jobGroup: 'audit',
      invokeTarget: 'log.pruneRetention',
      triggerType: 'auto',
      status: 'success',
      message: '日志裁剪完成（保留上限 2000）：操作日志清理 0 条，登录日志清理 0 条',
      durationMs: 4,
      triggeredBy: 'system:scheduler',
      executedAt: daysAgoIso(0, 3, 0),
    },
    {
      id: 2,
      jobId: 2,
      jobName: '过期 IP 规则自动停用',
      jobGroup: 'security',
      invokeTarget: 'ipRule.cleanExpired',
      triggerType: 'auto',
      status: 'success',
      message: 'IP 规则巡检完成：自动停用过期规则 0 条，当前启用规则 2 条',
      durationMs: 2,
      triggeredBy: 'system:scheduler',
      executedAt: daysAgoIso(0, 8, 0),
    },
    {
      id: 3,
      jobId: 1,
      jobName: '过期在线会话清理',
      jobGroup: 'security',
      invokeTarget: 'session.cleanExpired',
      triggerType: 'auto',
      status: 'success',
      message: '会话清理完成：标记失效 0 条，当前活跃会话 2 条',
      durationMs: 2,
      triggeredBy: 'system:scheduler',
      executedAt: daysAgoIso(0, 8, 30),
    },
    {
      id: 4,
      jobId: 5,
      jobName: '系统核心数据健康巡检',
      jobGroup: 'system',
      invokeTarget: 'system.healthCheck',
      triggerType: 'manual',
      status: 'success',
      message: '系统巡检正常：启用用户 12，角色 4，部门 8，菜单节点 48',
      durationMs: 3,
      triggeredBy: 'admin',
      executedAt: daysAgoIso(0, 8, 45),
    },
  ];
}

function createPhase2ApiKeyMenus(baseTime: string): MenuRecord[] {
  return [
    {
      id: 140,
      parentId: 2,
      name: 'API 密钥',
      type: 'menu',
      path: '/system/api-keys',
      component: 'pages/api-key',
      icon: 'KeyRound',
      permissionKey: 'system:api_key:list',
      sort: 12,
      hidden: false,
      keepAlive: true,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 141,
      parentId: 140,
      name: '新增密钥',
      type: 'button',
      path: '',
      component: '',
      icon: '',
      permissionKey: 'system:api_key:create',
      sort: 1,
      hidden: false,
      keepAlive: false,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 142,
      parentId: 140,
      name: '编辑与轮换',
      type: 'button',
      path: '',
      component: '',
      icon: '',
      permissionKey: 'system:api_key:update',
      sort: 2,
      hidden: false,
      keepAlive: false,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 143,
      parentId: 140,
      name: '删除密钥',
      type: 'button',
      path: '',
      component: '',
      icon: '',
      permissionKey: 'system:api_key:delete',
      sort: 3,
      hidden: false,
      keepAlive: false,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
  ];
}

function createDefaultApiKeys(baseTime: string): ApiKeyRecord[] {
  return [
    {
      id: 1,
      name: 'SIEM 审计日志采集',
      keyPrefix: 'gsk_demo0001siem',
      keyMasked: 'gsk_demo0001siem...9f2a',
      keyHash: hashApiKey('placeholder-non-usable-seed-siem-key'),
      ownerId: 1,
      ownerUsername: 'admin',
      scopes: ['system:log:list', 'system:login_log:list', 'dashboard:view'],
      allowedIps: ['10.24.0.0/16'],
      status: 1,
      expiresAt: null,
      usageCount: 384,
      lastUsedAt: daysAgoIso(0, 7, 45),
      lastUsedIp: '10.24.10.12',
      remark: '示例只读审计采集密钥（种子占位哈希，请新建或轮换后调用）',
      createdBy: 'admin',
      createdAt: baseTime,
      updatedAt: daysAgoIso(0, 7, 45),
    },
    {
      id: 2,
      name: '旧版 BI 同步任务',
      keyPrefix: 'gsk_demo0002bi01',
      keyMasked: 'gsk_demo0002bi01...3c7e',
      keyHash: hashApiKey('placeholder-non-usable-seed-bi-key'),
      ownerId: 1,
      ownerUsername: 'admin',
      scopes: ['system:user:list', 'system:dept:list'],
      allowedIps: [],
      status: 0,
      expiresAt: daysAgoIso(2, 0, 0),
      usageCount: 52,
      lastUsedAt: daysAgoIso(3, 18, 20),
      lastUsedIp: '192.168.10.8',
      remark: '历史迁移停用密钥示例',
      createdBy: 'admin',
      createdAt: daysAgoIso(30, 10, 0),
      updatedAt: daysAgoIso(2, 0, 5),
    },
  ];
}

function createPhase2WebhookMenus(baseTime: string): MenuRecord[] {
  return [
    {
      id: 144,
      parentId: 2,
      name: 'Webhook 订阅',
      type: 'menu',
      path: '/system/webhooks',
      component: 'pages/webhook',
      icon: 'Webhook',
      permissionKey: 'system:webhook:list',
      sort: 13,
      hidden: false,
      keepAlive: true,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 145,
      parentId: 144,
      name: '新增 Webhook',
      type: 'button',
      path: '',
      component: '',
      icon: '',
      permissionKey: 'system:webhook:create',
      sort: 1,
      hidden: false,
      keepAlive: false,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 146,
      parentId: 144,
      name: '编辑与测试',
      type: 'button',
      path: '',
      component: '',
      icon: '',
      permissionKey: 'system:webhook:update',
      sort: 2,
      hidden: false,
      keepAlive: false,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 147,
      parentId: 144,
      name: '删除 Webhook',
      type: 'button',
      path: '',
      component: '',
      icon: '',
      permissionKey: 'system:webhook:delete',
      sort: 3,
      hidden: false,
      keepAlive: false,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
  ];
}

function createDefaultWebhooks(baseTime: string): WebhookRecord[] {
  return [
    {
      id: 1,
      name: '安全告警机器人回调',
      url: 'https://hooks.example.com/security-events',
      secretMasked: 'whsec_****...8a1f',
      secretEnc: '',
      events: ['ip_rule.created', 'api_key.created', 'api_key.rotated'],
      status: 0,
      remark: '示例订阅（默认停用且未置入密钥，请在轮换密钥并替换真实 HTTPS 回调地址后启用）',
      deliveryCount: 2,
      failCount: 0,
      lastDeliveryAt: daysAgoIso(0, 8, 10),
      lastDeliveryStatus: 'success',
      lastStatusCode: 200,
      createdBy: 'admin',
      createdAt: baseTime,
      updatedAt: daysAgoIso(0, 8, 10),
    },
    {
      id: 2,
      name: '协同平台公告推送',
      url: 'https://hooks.example.com/notices',
      secretMasked: 'whsec_****...3d9c',
      secretEnc: '',
      events: ['notice.published', 'role.updated'],
      status: 0,
      remark: '示例订阅（默认停用，可配置飞书/钉钉/自研网关回调地址）',
      deliveryCount: 1,
      failCount: 1,
      lastDeliveryAt: daysAgoIso(1, 14, 25),
      lastDeliveryStatus: 'failed',
      lastStatusCode: 502,
      createdBy: 'admin',
      createdAt: daysAgoIso(15, 9, 0),
      updatedAt: daysAgoIso(1, 14, 25),
    },
  ];
}

function createDefaultWebhookDeliveries(): WebhookDeliveryRecord[] {
  return [
    {
      id: 1,
      webhookId: 1,
      webhookName: '安全告警机器人回调',
      url: 'https://hooks.example.com/security-events',
      event: 'api_key.created',
      deliveryId: 'demo-deliv-0001',
      triggerType: 'event',
      status: 'success',
      statusCode: 200,
      durationMs: 118,
      requestPayload: '{"event":"api_key.created","data":{"name":"SIEM 审计日志采集"}}',
      responseSnippet: '{"ok":true}',
      errorMessage: '',
      triggeredBy: 'admin',
      deliveredAt: daysAgoIso(0, 8, 10),
    },
    {
      id: 2,
      webhookId: 1,
      webhookName: '安全告警机器人回调',
      url: 'https://hooks.example.com/security-events',
      event: 'webhook.ping',
      deliveryId: 'demo-deliv-0002',
      triggerType: 'test',
      status: 'success',
      statusCode: 200,
      durationMs: 92,
      requestPayload: '{"event":"webhook.ping","data":{"message":"ping"}}',
      responseSnippet: '{"ok":true}',
      errorMessage: '',
      triggeredBy: 'admin',
      deliveredAt: daysAgoIso(0, 7, 50),
    },
    {
      id: 3,
      webhookId: 2,
      webhookName: '协同平台公告推送',
      url: 'https://hooks.example.com/notices',
      event: 'notice.published',
      deliveryId: 'demo-deliv-0003',
      triggerType: 'event',
      status: 'failed',
      statusCode: 502,
      durationMs: 304,
      requestPayload: '{"event":"notice.published","data":{"title":"本周五 23:00 例行数据库维护窗口通知"}}',
      responseSnippet: 'Bad Gateway',
      errorMessage: '目标返回非 2xx 状态码（HTTP 502）',
      triggeredBy: 'admin',
      deliveredAt: daysAgoIso(1, 14, 25),
    },
  ];
}

function createDefaultIpRules(baseTime: string): IpRuleRecord[] {
  return [
    {
      id: 1,
      ipCidr: '10.24.0.0/16',
      ruleType: 'allow',
      status: 1,
      expiresAt: null,
      hitCount: 142,
      lastHitAt: daysAgoIso(0, 8, 55),
      remark: '公司总部内网管理网段白名单（优先级高于黑名单）',
      createdBy: 'admin',
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 2,
      ipCidr: '198.51.100.23',
      ruleType: 'deny',
      status: 1,
      expiresAt: null,
      hitCount: 18,
      lastHitAt: daysAgoIso(1, 21, 18),
      remark: '连续暴力破解 root 账号触发人工封禁',
      createdBy: 'admin',
      createdAt: daysAgoIso(1, 21, 20),
      updatedAt: daysAgoIso(1, 21, 20),
    },
    {
      id: 3,
      ipCidr: '203.0.113.0/24',
      ruleType: 'deny',
      status: 0,
      expiresAt: null,
      hitCount: 3,
      lastHitAt: daysAgoIso(5, 13, 10),
      remark: '外部扫描器探测来源网段（观察期后已暂存停用）',
      createdBy: 'admin',
      createdAt: daysAgoIso(6, 11, 0),
      updatedAt: daysAgoIso(4, 9, 30),
    },
  ];
}

function createDefaultLoginLogs(): LoginLogRecord[] {
  return [
    {
      id: 1,
      userId: 1,
      username: 'admin',
      nickname: '系统管理员',
      deptId: 1,
      ip: '10.24.12.18',
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/131.0.0.0',
      browser: 'Chrome',
      os: 'macOS',
      status: 'success',
      message: '登录成功',
      createdAt: daysAgoIso(2, 9, 12),
    },
    {
      id: 2,
      userId: 4,
      username: 'zhangwei',
      nickname: '张伟',
      deptId: 2,
      ip: '10.24.12.45',
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Edg/131.0.0.0',
      browser: 'Edge',
      os: 'Windows',
      status: 'success',
      message: '登录成功',
      createdAt: daysAgoIso(2, 10, 4),
    },
    {
      id: 3,
      userId: 8,
      username: 'sunhao',
      nickname: '孙浩',
      deptId: 5,
      ip: '172.16.8.102',
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0.0.0',
      browser: 'Chrome',
      os: 'Windows',
      status: 'disabled',
      message: '账号已被禁用，拒绝登录',
      createdAt: daysAgoIso(1, 16, 40),
    },
    {
      id: 4,
      userId: null,
      username: 'root',
      nickname: '',
      deptId: null,
      ip: '198.51.100.23',
      userAgent: 'curl/8.6.0',
      browser: 'cURL',
      os: '未知系统',
      status: 'failed',
      message: '用户名或密码错误（账号不存在）',
      createdAt: daysAgoIso(1, 21, 15),
    },
    {
      id: 5,
      userId: null,
      username: 'root',
      nickname: '',
      deptId: null,
      ip: '198.51.100.23',
      userAgent: 'curl/8.6.0',
      browser: 'cURL',
      os: '未知系统',
      status: 'locked',
      message: '连续失败 5 次，触发临时锁定 10 分钟',
      createdAt: daysAgoIso(1, 21, 16),
    },
    {
      id: 6,
      userId: 3,
      username: 'auditor',
      nickname: '陈建国（审计）',
      deptId: 8,
      ip: '10.24.15.88',
      userAgent: 'Mozilla/5.0 (X11; Linux x86_64) Firefox/133.0',
      browser: 'Firefox',
      os: 'Linux',
      status: 'success',
      message: '登录成功',
      createdAt: daysAgoIso(0, 8, 55),
    },
    {
      id: 7,
      userId: 2,
      username: 'operator',
      nickname: '王敏（查看员）',
      deptId: 7,
      ip: '192.168.10.31',
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15',
      browser: 'Safari',
      os: 'macOS',
      status: 'failed',
      message: '用户名或密码错误',
      createdAt: daysAgoIso(0, 9, 20),
    },
    {
      id: 8,
      userId: 2,
      username: 'operator',
      nickname: '王敏（查看员）',
      deptId: 7,
      ip: '192.168.10.31',
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15',
      browser: 'Safari',
      os: 'macOS',
      status: 'success',
      message: '登录成功',
      createdAt: daysAgoIso(0, 9, 21),
    },
  ];
}

function createDefaultNotices(): NoticeRecord[] {
  return [
    {
      id: 1,
      title: '平台已完成组织部门树与数据权限升级',
      content:
        '各位同事好：\n\n后台管理平台现已上线组织部门树与角色数据权限（all / dept_and_child / dept / self / custom）能力。各角色默认遵循最小权限原则，如需调整请由超级管理员在「角色管理 → 数据权限」中配置并留痕审计。',
      type: 'announcement',
      level: 'important',
      targetType: 'all',
      targetDeptIds: [],
      status: 1,
      publisherId: 1,
      publisherName: '系统管理员',
      publishedAt: daysAgoIso(2, 9, 0),
      createdAt: daysAgoIso(2, 8, 30),
      updatedAt: daysAgoIso(2, 9, 0),
      deletedAt: null,
    },
    {
      id: 2,
      title: '本周五 23:00 例行数据库维护窗口通知',
      content:
        '技术研发中心计划于本周五 23:00–23:30 执行 PostgreSQL 索引优化与快照校验。期间后台写操作可能出现短暂延迟，请运维与客户支持团队提前安排业务操作窗口。',
      type: 'alert',
      level: 'urgent',
      targetType: 'dept',
      targetDeptIds: [2, 6],
      status: 1,
      publisherId: 1,
      publisherName: '系统管理员',
      publishedAt: daysAgoIso(1, 14, 20),
      createdAt: daysAgoIso(1, 14, 0),
      updatedAt: daysAgoIso(1, 14, 20),
      deletedAt: null,
    },
    {
      id: 3,
      title: '季度账号安全合规与弱口令复查提醒',
      content:
        '根据安全合规要求，请各部门负责人在本月底前核查本部门成员账号启用状态，及时冻结离职或外包到期账号，并确认密码长度不低于系统安全策略要求（默认 6 位，可于系统配置中调高）。',
      type: 'notice',
      level: 'normal',
      targetType: 'all',
      targetDeptIds: [],
      status: 1,
      publisherId: 1,
      publisherName: '系统管理员',
      publishedAt: daysAgoIso(0, 8, 30),
      createdAt: daysAgoIso(0, 8, 10),
      updatedAt: daysAgoIso(0, 8, 30),
      deletedAt: null,
    },
    {
      id: 4,
      title: '【草稿】Q1 审计报告导出模板规范',
      content:
        '拟统一操作日志 CSV 导出字段与留存周期规范，待合规与审计部评审通过后正式发布。',
      type: 'notice',
      level: 'normal',
      targetType: 'dept',
      targetDeptIds: [8],
      status: 0,
      publisherId: 1,
      publisherName: '系统管理员',
      publishedAt: null,
      createdAt: daysAgoIso(0, 10, 0),
      updatedAt: daysAgoIso(0, 10, 0),
      deletedAt: null,
    },
  ];
}

function createInitialSeed(): DatabaseState {
  const baseTime = daysAgoIso(45, 2, 0);

  const roles: RoleRecord[] = [
    {
      id: 1,
      roleName: '超级管理员',
      roleCode: 'super_admin',
      sort: 1,
      status: 1,
      dataScope: 'all',
      dataScopeDeptIds: [],
      remark: '拥有系统全部权限，不可删除或修改权限',
      createdAt: baseTime,
      updatedAt: baseTime,
      deletedAt: null,
    },
    {
      id: 2,
      roleName: '运维管理员',
      roleCode: 'ops_admin',
      sort: 2,
      status: 1,
      dataScope: 'dept_and_child',
      dataScopeDeptIds: [],
      remark: '负责用户账号、字典配置与日常系统运维（默认本部门及下级）',
      createdAt: baseTime,
      updatedAt: baseTime,
      deletedAt: null,
    },
    {
      id: 3,
      roleName: '安全审计员',
      roleCode: 'auditor',
      sort: 3,
      status: 1,
      dataScope: 'all',
      dataScopeDeptIds: [],
      remark: '仅具备数据大盘与操作日志审计查看权限（全局只读审计）',
      createdAt: baseTime,
      updatedAt: baseTime,
      deletedAt: null,
    },
    {
      id: 4,
      roleName: '用户查看员',
      roleCode: 'user_viewer',
      sort: 4,
      status: 1,
      dataScope: 'dept_and_child',
      dataScopeDeptIds: [],
      remark: '仅可访问数据大盘和本部门及下级用户列表（用于权限验证）',
      createdAt: baseTime,
      updatedAt: baseTime,
      deletedAt: null,
    },
  ];

  const menus: MenuRecord[] = [
    {
      id: 1,
      parentId: 0,
      name: '数据大盘',
      type: 'menu',
      path: '/dashboard',
      component: 'pages/dashboard',
      icon: 'LayoutDashboard',
      permissionKey: 'dashboard:view',
      sort: 1,
      hidden: false,
      keepAlive: true,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 2,
      parentId: 0,
      name: '系统管理',
      type: 'directory',
      path: '/system',
      component: 'Layout',
      icon: 'Settings',
      permissionKey: 'system:directory',
      sort: 2,
      hidden: false,
      keepAlive: false,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    // Users
    {
      id: 10,
      parentId: 2,
      name: '用户管理',
      type: 'menu',
      path: '/system/users',
      component: 'pages/user',
      icon: 'Users',
      permissionKey: 'system:user:list',
      sort: 1,
      hidden: false,
      keepAlive: true,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 11,
      parentId: 10,
      name: '新增用户',
      type: 'button',
      path: '',
      component: '',
      icon: '',
      permissionKey: 'system:user:create',
      sort: 1,
      hidden: false,
      keepAlive: false,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 12,
      parentId: 10,
      name: '编辑用户',
      type: 'button',
      path: '',
      component: '',
      icon: '',
      permissionKey: 'system:user:update',
      sort: 2,
      hidden: false,
      keepAlive: false,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 13,
      parentId: 10,
      name: '删除用户',
      type: 'button',
      path: '',
      component: '',
      icon: '',
      permissionKey: 'system:user:delete',
      sort: 3,
      hidden: false,
      keepAlive: false,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 14,
      parentId: 10,
      name: '启停用户',
      type: 'button',
      path: '',
      component: '',
      icon: '',
      permissionKey: 'system:user:status',
      sort: 4,
      hidden: false,
      keepAlive: false,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 15,
      parentId: 10,
      name: '分配角色',
      type: 'button',
      path: '',
      component: '',
      icon: '',
      permissionKey: 'system:user:assign_role',
      sort: 5,
      hidden: false,
      keepAlive: false,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 16,
      parentId: 10,
      name: '重置密码',
      type: 'button',
      path: '',
      component: '',
      icon: '',
      permissionKey: 'system:user:reset_password',
      sort: 6,
      hidden: false,
      keepAlive: false,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 17,
      parentId: 10,
      name: '导出用户',
      type: 'button',
      path: '',
      component: '',
      icon: '',
      permissionKey: 'system:user:export',
      sort: 7,
      hidden: false,
      keepAlive: false,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    // Roles
    {
      id: 20,
      parentId: 2,
      name: '角色管理',
      type: 'menu',
      path: '/system/roles',
      component: 'pages/role',
      icon: 'ShieldCheck',
      permissionKey: 'system:role:list',
      sort: 2,
      hidden: false,
      keepAlive: true,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 21,
      parentId: 20,
      name: '新增角色',
      type: 'button',
      path: '',
      component: '',
      icon: '',
      permissionKey: 'system:role:create',
      sort: 1,
      hidden: false,
      keepAlive: false,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 22,
      parentId: 20,
      name: '编辑角色',
      type: 'button',
      path: '',
      component: '',
      icon: '',
      permissionKey: 'system:role:update',
      sort: 2,
      hidden: false,
      keepAlive: false,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 23,
      parentId: 20,
      name: '删除角色',
      type: 'button',
      path: '',
      component: '',
      icon: '',
      permissionKey: 'system:role:delete',
      sort: 3,
      hidden: false,
      keepAlive: false,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 24,
      parentId: 20,
      name: '分配权限',
      type: 'button',
      path: '',
      component: '',
      icon: '',
      permissionKey: 'system:role:assign_menu',
      sort: 4,
      hidden: false,
      keepAlive: false,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 25,
      parentId: 20,
      name: '数据权限',
      type: 'button',
      path: '',
      component: '',
      icon: '',
      permissionKey: 'system:role:data_scope',
      sort: 5,
      hidden: false,
      keepAlive: false,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    // Menus
    {
      id: 30,
      parentId: 2,
      name: '菜单管理',
      type: 'menu',
      path: '/system/menus',
      component: 'pages/menu',
      icon: 'GitFork',
      permissionKey: 'system:menu:list',
      sort: 3,
      hidden: false,
      keepAlive: true,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 31,
      parentId: 30,
      name: '新增菜单',
      type: 'button',
      path: '',
      component: '',
      icon: '',
      permissionKey: 'system:menu:create',
      sort: 1,
      hidden: false,
      keepAlive: false,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 32,
      parentId: 30,
      name: '编辑菜单',
      type: 'button',
      path: '',
      component: '',
      icon: '',
      permissionKey: 'system:menu:update',
      sort: 2,
      hidden: false,
      keepAlive: false,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 33,
      parentId: 30,
      name: '删除菜单',
      type: 'button',
      path: '',
      component: '',
      icon: '',
      permissionKey: 'system:menu:delete',
      sort: 3,
      hidden: false,
      keepAlive: false,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    // Dicts
    {
      id: 40,
      parentId: 2,
      name: '字典管理',
      type: 'menu',
      path: '/system/dicts',
      component: 'pages/dict',
      icon: 'BookMarked',
      permissionKey: 'system:dict:list',
      sort: 4,
      hidden: false,
      keepAlive: true,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 41,
      parentId: 40,
      name: '新增字典',
      type: 'button',
      path: '',
      component: '',
      icon: '',
      permissionKey: 'system:dict:create',
      sort: 1,
      hidden: false,
      keepAlive: false,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 42,
      parentId: 40,
      name: '编辑字典',
      type: 'button',
      path: '',
      component: '',
      icon: '',
      permissionKey: 'system:dict:update',
      sort: 2,
      hidden: false,
      keepAlive: false,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 43,
      parentId: 40,
      name: '删除字典',
      type: 'button',
      path: '',
      component: '',
      icon: '',
      permissionKey: 'system:dict:delete',
      sort: 3,
      hidden: false,
      keepAlive: false,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    // Logs
    {
      id: 50,
      parentId: 2,
      name: '操作日志',
      type: 'menu',
      path: '/system/logs',
      component: 'pages/log',
      icon: 'ScrollText',
      permissionKey: 'system:log:list',
      sort: 5,
      hidden: false,
      keepAlive: false,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 51,
      parentId: 50,
      name: '导出日志',
      type: 'button',
      path: '',
      component: '',
      icon: '',
      permissionKey: 'system:log:export',
      sort: 1,
      hidden: false,
      keepAlive: false,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    // Profile (hidden from sidebar tree, shown via top-right menu)
    {
      id: 60,
      parentId: 0,
      name: '个人中心',
      type: 'menu',
      path: '/profile',
      component: 'pages/profile',
      icon: 'UserCircle',
      permissionKey: 'profile:view',
      sort: 99,
      hidden: true,
      keepAlive: false,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    // System Configs, Departments, Notices & Sessions (Phase 2)
    ...createPhase2ConfigMenus(baseTime),
    ...createPhase2DeptMenus(baseTime),
    ...createPhase2NoticeMenus(baseTime),
    ...createPhase2SessionMenus(baseTime),
    ...createPhase2LoginLogMenus(baseTime),
    ...createPhase2IpRuleMenus(baseTime),
    ...createPhase2JobMenus(baseTime),
    ...createPhase2ApiKeyMenus(baseTime),
    ...createPhase2WebhookMenus(baseTime),
  ];

  // Role -> Menu bindings
  const roleMenus: RoleMenuRecord[] = [
    // super_admin gets all menus
    ...menus.map((m) => ({ roleId: 1, menuId: m.id })),
    // ops_admin: operational permissions incl. api-keys & webhooks (list/create/update)
    ...[1, 2, 10, 11, 12, 14, 15, 16, 17, 40, 41, 42, 43, 50, 60, 70, 72, 80, 81, 82, 90, 91, 92, 94, 100, 101, 110, 120, 121, 122, 130, 131, 132, 134, 140, 141, 142, 144, 145, 146].map((menuId) => ({ roleId: 2, menuId })),
    // auditor: read-only incl. api-keys & webhooks (list)
    ...[1, 2, 40, 50, 51, 60, 90, 100, 110, 111, 120, 130, 140, 144].map((menuId) => ({ roleId: 3, menuId })),
    // user_viewer: dashboard, users (read ONLY), profile — tests RBAC 403 enforcement!
    ...[1, 2, 10, 60].map((menuId) => ({ roleId: 4, menuId })),
  ];

  const userSpecs = [
    { id: 1, username: 'admin', pw: 'Admin@123', nickname: '系统管理员', phone: '13800138000', email: 'admin@corp.example', gender: '1', status: 1, remark: '默认超级管理员账号', roles: [1], days: 45 },
    { id: 2, username: 'operator', pw: 'Operator@123', nickname: '王敏（查看员）', phone: '13800138001', email: 'wangmin@corp.example', gender: '2', status: 1, remark: '仅拥有用户列表只读权限', roles: [4], days: 40 },
    { id: 3, username: 'auditor', pw: 'Auditor@123', nickname: '陈建国（审计）', phone: '13800138002', email: 'chenjg@corp.example', gender: '1', status: 1, remark: '安全合规与审计日志专员', roles: [3], days: 38 },
    { id: 4, username: 'zhangwei', pw: 'Ops@12345', nickname: '张伟', phone: '13911223344', email: 'zhangwei@corp.example', gender: '1', status: 1, remark: '基础架构运维负责人', roles: [2], days: 35 },
    { id: 5, username: 'linfang', pw: 'Ops@12345', nickname: '林芳', phone: '13911223345', email: 'linfang@corp.example', gender: '2', status: 1, remark: '云平台值班工程师', roles: [2], days: 33 },
    { id: 6, username: 'liuyang', pw: 'User@12345', nickname: '刘洋', phone: '13755667788', email: 'liuyang@corp.example', gender: '1', status: 1, remark: '华东区运营主管', roles: [4], days: 30 },
    { id: 7, username: 'zhaoyun', pw: 'User@12345', nickname: '赵芸', phone: '13755667789', email: 'zhaoyun@corp.example', gender: '2', status: 1, remark: '财务内控对接人', roles: [3], days: 28 },
    { id: 8, username: 'sunhao', pw: 'User@12345', nickname: '孙浩', phone: '13622334455', email: 'sunhao@corp.example', gender: '1', status: 0, remark: '已离职冻结账号', roles: [4], days: 26 },
    { id: 9, username: 'zhoulei', pw: 'User@12345', nickname: '周磊', phone: '13622334456', email: 'zhoulei@corp.example', gender: '1', status: 1, remark: 'SRE 值班工程师', roles: [2, 3], days: 22 },
    { id: 10, username: 'wujing', pw: 'User@12345', nickname: '吴静', phone: '13588990011', email: 'wujing@corp.example', gender: '2', status: 1, remark: '客户支持组长', roles: [4], days: 19 },
    { id: 11, username: 'zhengkai', pw: 'User@12345', nickname: '郑凯', phone: '13588990012', email: 'zhengkai@corp.example', gender: '1', status: 1, remark: '安全合规工程师', roles: [3], days: 15 },
    { id: 12, username: 'huangli', pw: 'User@12345', nickname: '黄丽', phone: '13477889900', email: 'huangli@corp.example', gender: '2', status: 0, remark: '临时外包账号（到期禁用）', roles: [4], days: 11 },
    { id: 13, username: 'xutao', pw: 'User@12345', nickname: '徐涛', phone: '13366778899', email: 'xutao@corp.example', gender: '1', status: 1, remark: '数据研发工程师', roles: [2], days: 7 },
    { id: 14, username: 'gaoxue', pw: 'User@12345', nickname: '高雪', phone: '13366778800', email: 'gaoxue@corp.example', gender: '2', status: 1, remark: '产品运营专员', roles: [4], days: 3 },
  ];

  const users: UserRecord[] = userSpecs.map((u) => {
    const ts = daysAgoIso(u.days, 3, 20);
    return {
      id: u.id,
      username: u.username,
      passwordHash: hashPassword(u.pw),
      nickname: u.nickname,
      phone: u.phone,
      email: u.email,
      gender: u.gender,
      status: u.status,
      deptId: DEFAULT_USER_DEPT_MAP[u.id] ?? 1,
      remark: u.remark,
      createdAt: ts,
      updatedAt: ts,
      deletedAt: null,
    };
  });

  const userRoles: UserRoleRecord[] = userSpecs.flatMap((u) =>
    u.roles.map((roleId) => ({ userId: u.id, roleId })),
  );

  const dictTypes: DictTypeRecord[] = [
    { id: 1, dictCode: 'sys_user_status', dictName: '用户状态', status: 1, remark: '用户账号启用或禁用状态', createdAt: baseTime, updatedAt: baseTime },
    { id: 2, dictCode: 'sys_common_status', dictName: '通用状态', status: 1, remark: '角色、菜单、字典等通用状态', createdAt: baseTime, updatedAt: baseTime },
    { id: 3, dictCode: 'sys_user_gender', dictName: '用户性别', status: 1, remark: '用户性别字典项', createdAt: baseTime, updatedAt: baseTime },
    { id: 4, dictCode: 'sys_http_method', dictName: '请求方法', status: 1, remark: '操作日志 HTTP 请求方法', createdAt: baseTime, updatedAt: baseTime },
    { id: 5, dictCode: 'sys_menu_type', dictName: '菜单类型', status: 1, remark: '目录、页面菜单、按钮权限', createdAt: baseTime, updatedAt: baseTime },
  ];

  const dictItems: DictItemRecord[] = [
    { id: 1, dictCode: 'sys_user_status', label: '启用', value: '1', sort: 1, status: 1, tagStyle: 'success', createdAt: baseTime, updatedAt: baseTime },
    { id: 2, dictCode: 'sys_user_status', label: '禁用', value: '0', sort: 2, status: 1, tagStyle: 'danger', createdAt: baseTime, updatedAt: baseTime },

    { id: 3, dictCode: 'sys_common_status', label: '正常', value: '1', sort: 1, status: 1, tagStyle: 'success', createdAt: baseTime, updatedAt: baseTime },
    { id: 4, dictCode: 'sys_common_status', label: '停用', value: '0', sort: 2, status: 1, tagStyle: 'muted', createdAt: baseTime, updatedAt: baseTime },

    { id: 5, dictCode: 'sys_user_gender', label: '男', value: '1', sort: 1, status: 1, tagStyle: 'default', createdAt: baseTime, updatedAt: baseTime },
    { id: 6, dictCode: 'sys_user_gender', label: '女', value: '2', sort: 2, status: 1, tagStyle: 'default', createdAt: baseTime, updatedAt: baseTime },
    { id: 7, dictCode: 'sys_user_gender', label: '保密', value: '0', sort: 3, status: 1, tagStyle: 'muted', createdAt: baseTime, updatedAt: baseTime },

    { id: 8, dictCode: 'sys_http_method', label: 'GET', value: 'GET', sort: 1, status: 1, tagStyle: 'info', createdAt: baseTime, updatedAt: baseTime },
    { id: 9, dictCode: 'sys_http_method', label: 'POST', value: 'POST', sort: 2, status: 1, tagStyle: 'success', createdAt: baseTime, updatedAt: baseTime },
    { id: 10, dictCode: 'sys_http_method', label: 'PUT', value: 'PUT', sort: 3, status: 1, tagStyle: 'warning', createdAt: baseTime, updatedAt: baseTime },
    { id: 11, dictCode: 'sys_http_method', label: 'PATCH', value: 'PATCH', sort: 4, status: 1, tagStyle: 'warning', createdAt: baseTime, updatedAt: baseTime },
    { id: 12, dictCode: 'sys_http_method', label: 'DELETE', value: 'DELETE', sort: 5, status: 1, tagStyle: 'danger', createdAt: baseTime, updatedAt: baseTime },

    { id: 13, dictCode: 'sys_menu_type', label: '目录', value: 'directory', sort: 1, status: 1, tagStyle: 'info', createdAt: baseTime, updatedAt: baseTime },
    { id: 14, dictCode: 'sys_menu_type', label: '菜单', value: 'menu', sort: 2, status: 1, tagStyle: 'success', createdAt: baseTime, updatedAt: baseTime },
    { id: 15, dictCode: 'sys_menu_type', label: '按钮', value: 'button', sort: 3, status: 1, tagStyle: 'muted', createdAt: baseTime, updatedAt: baseTime },
  ];

  // Generate 30 days of realistic operation logs (deterministic pattern so charts look great)
  const actions = [
    { method: 'POST', path: '/api/v1/auth/login', action: '账号登录', params: '{"username":"{{u}}","password":"***"}', status: 200 },
    { method: 'POST', path: '/api/v1/users', action: '新增用户', params: '{"username":"new_member","status":1}', status: 200 },
    { method: 'PUT', path: '/api/v1/users/6', action: '编辑用户', params: '{"nickname":"刘洋","phone":"13755667788"}', status: 200 },
    { method: 'PATCH', path: '/api/v1/users/8/status', action: '切换用户状态', params: '{"status":0}', status: 200 },
    { method: 'PUT', path: '/api/v1/users/5/roles', action: '分配角色', params: '{"roleIds":[2]}', status: 200 },
    { method: 'PUT', path: '/api/v1/roles/2/menus', action: '分配菜单权限', params: '{"menuIds":[1,2,10,40,50]}', status: 200 },
    { method: 'PUT', path: '/api/v1/users/9/password', action: '重置用户密码', params: '{"password":"***"}', status: 200 },
    { method: 'GET', path: '/api/v1/users/export', action: '导出用户 CSV', params: '{"status":"1"}', status: 200 },
    { method: 'POST', path: '/api/v1/dicts/sys_common_status/items', action: '新增字典项', params: '{"label":"维护中","value":"2"}', status: 200 },
    { method: 'PUT', path: '/api/v1/menus/10', action: '更新菜单排序', params: '{"sort":1,"hidden":false}', status: 200 },
    { method: 'DELETE', path: '/api/v1/users/12', action: '越权删除尝试', params: '{"id":12}', status: 403 },
    { method: 'POST', path: '/api/v1/roles', action: '重复角色编码校验', params: '{"roleCode":"ops_admin"}', status: 409 },
  ];

  const ips = ['10.24.12.18', '10.24.12.45', '172.16.8.102', '192.168.10.31', '10.24.15.88', '172.16.4.19'];
  const uas = [
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/131.0.0.0',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0',
    'Mozilla/5.0 (X11; Linux x86_64) Firefox/133.0',
  ];

  const operationLogs: OperationLogRecord[] = [];
  let logId = 1;
  for (let day = 29; day >= 0; day -= 1) {
    // Realistic weekday/weekend volume wave
    const count = 4 + ((day * 7 + 3) % 7) + (day < 3 ? 3 : 0);
    for (let i = 0; i < count; i += 1) {
      const actor = users[(day + i * 3) % 9];
      const actIndex = (day * 3 + i * 5) % (i % 9 === 8 ? actions.length : 10);
      const act = actions[actIndex];
      const hour = Math.min(22, 1 + ((i * 2 + day) % 14));
      const minute = (i * 11 + day * 7) % 60;
      operationLogs.push({
        id: logId,
        userId: actor.id,
        username: actor.username,
        nickname: actor.nickname,
        ip: ips[(logId + day) % ips.length],
        method: act.method,
        path: act.path,
        action: act.action,
        params: act.params.replace('{{u}}', actor.username),
        statusCode: act.status,
        durationMs: 14 + ((logId * 17 + i * 13) % 145),
        userAgent: uas[logId % uas.length],
        createdAt: daysAgoIso(day, hour, minute),
      });
      logId += 1;
    }
  }

  const configs = createDefaultConfigs(baseTime);
  const depts = createDefaultDepts(baseTime);
  const notices = createDefaultNotices();
  const noticeReads: NoticeReadRecord[] = [
    { noticeId: 1, userId: 1, readAt: daysAgoIso(2, 9, 5) },
    { noticeId: 1, userId: 2, readAt: daysAgoIso(2, 10, 12) },
    { noticeId: 1, userId: 3, readAt: daysAgoIso(1, 11, 0) },
    { noticeId: 2, userId: 1, readAt: daysAgoIso(1, 14, 25) },
  ];

  const loginLogs = createDefaultLoginLogs();
  const ipRules = createDefaultIpRules(baseTime);
  const jobs = createDefaultJobs(baseTime);
  const jobLogs = createDefaultJobLogs();
  const apiKeys = createDefaultApiKeys(baseTime);
  const webhooks = createDefaultWebhooks(baseTime);
  const webhookDeliveries = createDefaultWebhookDeliveries();

  return {
    seq: {
      users: users.length,
      roles: roles.length,
      menus: 147,
      depts: depts.length,
      dictTypes: dictTypes.length,
      dictItems: dictItems.length,
      operationLogs: operationLogs.length,
      configs: configs.length,
      notices: notices.length,
      loginLogs: loginLogs.length,
      ipRules: ipRules.length,
      jobs: jobs.length,
      jobLogs: jobLogs.length,
      apiKeys: apiKeys.length,
      webhooks: webhooks.length,
      webhookDeliveries: webhookDeliveries.length,
    },
    users,
    roles,
    userRoles,
    menus,
    roleMenus,
    depts,
    dictTypes,
    dictItems,
    operationLogs,
    configs,
    notices,
    noticeReads,
    sessions: [] as SessionRecord[],
    loginLogs,
    ipRules,
    jobs,
    jobLogs,
    apiKeys,
    webhooks,
    webhookDeliveries,
  };
}

let cachedDb: DatabaseState | null = null;

function ensurePhase2Migrations(state: DatabaseState): boolean {
  let dirty = false;
  const now = new Date().toISOString();

  if (!Array.isArray(state.configs)) {
    state.configs = createDefaultConfigs(now);
    state.seq.configs = state.configs.length;
    dirty = true;
  }
  if (typeof state.seq.configs !== 'number') {
    state.seq.configs = state.configs.reduce((max, c) => Math.max(max, c.id), 0);
    dirty = true;
  }

  // Ensure System Config menu items exist for existing stores
  const hasConfigMenu = state.menus.some((m) => m.path === '/system/configs');
  if (!hasConfigMenu) {
    const configMenus = createPhase2ConfigMenus(now);
    for (const cm of configMenus) {
      if (!state.menus.some((m) => m.id === cm.id)) {
        state.menus.push(cm);
      }
      if (!state.roleMenus.some((rm) => rm.roleId === 1 && rm.menuId === cm.id)) {
        state.roleMenus.push({ roleId: 1, menuId: cm.id });
      }
    }
    for (const mid of [70, 72]) {
      if (!state.roleMenus.some((rm) => rm.roleId === 2 && rm.menuId === mid)) {
        state.roleMenus.push({ roleId: 2, menuId: mid });
      }
    }
    state.seq.menus = Math.max(state.seq.menus, 73);
    dirty = true;
  }

  // Ensure Departments exist for existing stores
  if (!Array.isArray(state.depts)) {
    state.depts = createDefaultDepts(now);
    state.seq.depts = state.depts.length;
    dirty = true;
  }
  if (typeof state.seq.depts !== 'number') {
    state.seq.depts = state.depts.reduce((max, d) => Math.max(max, d.id), 0);
    dirty = true;
  }

  // Backfill user.deptId for existing users
  for (const user of state.users) {
    if (typeof user.deptId === 'undefined') {
      user.deptId = DEFAULT_USER_DEPT_MAP[user.id] ?? 1;
      dirty = true;
    }
  }

  // Ensure Department menu items exist for existing stores
  const hasDeptMenu = state.menus.some((m) => m.path === '/system/depts');
  if (!hasDeptMenu) {
    const deptMenus = createPhase2DeptMenus(now);
    for (const dm of deptMenus) {
      if (!state.menus.some((m) => m.id === dm.id)) {
        state.menus.push(dm);
      }
      if (!state.roleMenus.some((rm) => rm.roleId === 1 && rm.menuId === dm.id)) {
        state.roleMenus.push({ roleId: 1, menuId: dm.id });
      }
    }
    for (const mid of [80, 81, 82]) {
      if (!state.roleMenus.some((rm) => rm.roleId === 2 && rm.menuId === mid)) {
        state.roleMenus.push({ roleId: 2, menuId: mid });
      }
    }
    state.seq.menus = Math.max(state.seq.menus, 83);
    dirty = true;
  }

  // Ensure role dataScope fields exist for existing stores
  for (const role of state.roles) {
    if (!role.dataScope) {
      if (role.roleCode === 'super_admin' || role.roleCode === 'auditor') {
        role.dataScope = 'all';
      } else {
        role.dataScope = 'dept_and_child';
      }
      dirty = true;
    }
    if (!Array.isArray(role.dataScopeDeptIds)) {
      role.dataScopeDeptIds = [];
      dirty = true;
    }
  }

  // Ensure system:role:data_scope button permission exists
  if (!state.menus.some((m) => m.permissionKey === 'system:role:data_scope')) {
    state.menus.push({
      id: 25,
      parentId: 20,
      name: '数据权限',
      type: 'button',
      path: '',
      component: '',
      icon: '',
      permissionKey: 'system:role:data_scope',
      sort: 5,
      hidden: false,
      keepAlive: false,
      status: 1,
      createdAt: now,
      updatedAt: now,
    });
    if (!state.roleMenus.some((rm) => rm.roleId === 1 && rm.menuId === 25)) {
      state.roleMenus.push({ roleId: 1, menuId: 25 });
    }
    state.seq.menus = Math.max(state.seq.menus, 83);
    dirty = true;
  }

  // Ensure Notices & NoticeReads exist for existing stores
  if (!Array.isArray(state.notices)) {
    state.notices = createDefaultNotices();
    state.seq.notices = state.notices.length;
    dirty = true;
  }
  if (typeof state.seq.notices !== 'number') {
    state.seq.notices = state.notices.reduce((max, n) => Math.max(max, n.id), 0);
    dirty = true;
  }
  if (!Array.isArray(state.noticeReads)) {
    state.noticeReads = [
      { noticeId: 1, userId: 1, readAt: now },
      { noticeId: 2, userId: 1, readAt: now },
    ];
    dirty = true;
  }

  // Ensure Notice menu items exist for existing stores
  const hasNoticeMenu = state.menus.some((m) => m.path === '/system/notices');
  if (!hasNoticeMenu) {
    const noticeMenus = createPhase2NoticeMenus(now);
    for (const nm of noticeMenus) {
      if (!state.menus.some((m) => m.id === nm.id)) {
        state.menus.push(nm);
      }
      if (!state.roleMenus.some((rm) => rm.roleId === 1 && rm.menuId === nm.id)) {
        state.roleMenus.push({ roleId: 1, menuId: nm.id });
      }
    }
    for (const mid of [90, 91, 92, 94]) {
      if (!state.roleMenus.some((rm) => rm.roleId === 2 && rm.menuId === mid)) {
        state.roleMenus.push({ roleId: 2, menuId: mid });
      }
    }
    if (!state.roleMenus.some((rm) => rm.roleId === 3 && rm.menuId === 90)) {
      state.roleMenus.push({ roleId: 3, menuId: 90 });
    }
    state.seq.menus = Math.max(state.seq.menus, 94);
    dirty = true;
  }

  // Ensure Sessions array & Session menu items exist for existing stores
  if (!Array.isArray(state.sessions)) {
    state.sessions = [];
    dirty = true;
  }
  const hasSessionMenu = state.menus.some((m) => m.path === '/system/sessions');
  if (!hasSessionMenu) {
    const sessionMenus = createPhase2SessionMenus(now);
    for (const sm of sessionMenus) {
      if (!state.menus.some((m) => m.id === sm.id)) {
        state.menus.push(sm);
      }
      if (!state.roleMenus.some((rm) => rm.roleId === 1 && rm.menuId === sm.id)) {
        state.roleMenus.push({ roleId: 1, menuId: sm.id });
      }
    }
    for (const mid of [100, 101]) {
      if (!state.roleMenus.some((rm) => rm.roleId === 2 && rm.menuId === mid)) {
        state.roleMenus.push({ roleId: 2, menuId: mid });
      }
    }
    if (!state.roleMenus.some((rm) => rm.roleId === 3 && rm.menuId === 100)) {
      state.roleMenus.push({ roleId: 3, menuId: 100 });
    }
    state.seq.menus = Math.max(state.seq.menus, 101);
    dirty = true;
  }

  // Ensure LoginLogs array & LoginLog menu items exist for existing stores
  if (!Array.isArray(state.loginLogs)) {
    state.loginLogs = createDefaultLoginLogs();
    state.seq.loginLogs = state.loginLogs.length;
    dirty = true;
  }
  if (typeof state.seq.loginLogs !== 'number') {
    state.seq.loginLogs = state.loginLogs.reduce((max, l) => Math.max(max, l.id), 0);
    dirty = true;
  }
  const hasLoginLogMenu = state.menus.some((m) => m.path === '/system/login-logs');
  if (!hasLoginLogMenu) {
    const loginLogMenus = createPhase2LoginLogMenus(now);
    for (const lm of loginLogMenus) {
      if (!state.menus.some((m) => m.id === lm.id)) {
        state.menus.push(lm);
      }
      if (!state.roleMenus.some((rm) => rm.roleId === 1 && rm.menuId === lm.id)) {
        state.roleMenus.push({ roleId: 1, menuId: lm.id });
      }
    }
    if (!state.roleMenus.some((rm) => rm.roleId === 2 && rm.menuId === 110)) {
      state.roleMenus.push({ roleId: 2, menuId: 110 });
    }
    for (const mid of [110, 111]) {
      if (!state.roleMenus.some((rm) => rm.roleId === 3 && rm.menuId === mid)) {
        state.roleMenus.push({ roleId: 3, menuId: mid });
      }
    }
    state.seq.menus = Math.max(state.seq.menus, 111);
    dirty = true;
  }

  // Ensure IpRules array & IpRule menu items exist for existing stores
  if (!Array.isArray(state.ipRules)) {
    state.ipRules = createDefaultIpRules(now);
    state.seq.ipRules = state.ipRules.length;
    dirty = true;
  }
  if (typeof state.seq.ipRules !== 'number') {
    state.seq.ipRules = state.ipRules.reduce((max, r) => Math.max(max, r.id), 0);
    dirty = true;
  }
  const hasIpRuleMenu = state.menus.some((m) => m.path === '/system/ip-rules');
  if (!hasIpRuleMenu) {
    const ipRuleMenus = createPhase2IpRuleMenus(now);
    for (const im of ipRuleMenus) {
      if (!state.menus.some((m) => m.id === im.id)) {
        state.menus.push(im);
      }
      if (!state.roleMenus.some((rm) => rm.roleId === 1 && rm.menuId === im.id)) {
        state.roleMenus.push({ roleId: 1, menuId: im.id });
      }
    }
    for (const mid of [120, 121, 122]) {
      if (!state.roleMenus.some((rm) => rm.roleId === 2 && rm.menuId === mid)) {
        state.roleMenus.push({ roleId: 2, menuId: mid });
      }
    }
    if (!state.roleMenus.some((rm) => rm.roleId === 3 && rm.menuId === 120)) {
      state.roleMenus.push({ roleId: 3, menuId: 120 });
    }
    state.seq.menus = Math.max(state.seq.menus, 123);
    dirty = true;
  }

  // Ensure Scheduled Jobs & JobLogs exist for existing stores
  if (!Array.isArray(state.jobs)) {
    state.jobs = createDefaultJobs(now);
    state.seq.jobs = state.jobs.length;
    dirty = true;
  }
  if (typeof state.seq.jobs !== 'number') {
    state.seq.jobs = state.jobs.reduce((max, j) => Math.max(max, j.id), 0);
    dirty = true;
  }
  if (!Array.isArray(state.jobLogs)) {
    state.jobLogs = createDefaultJobLogs();
    state.seq.jobLogs = state.jobLogs.length;
    dirty = true;
  }
  if (typeof state.seq.jobLogs !== 'number') {
    state.seq.jobLogs = state.jobLogs.reduce((max, l) => Math.max(max, l.id), 0);
    dirty = true;
  }
  const hasJobMenu = state.menus.some((m) => m.path === '/system/jobs');
  if (!hasJobMenu) {
    const jobMenus = createPhase2JobMenus(now);
    for (const jm of jobMenus) {
      if (!state.menus.some((m) => m.id === jm.id)) {
        state.menus.push(jm);
      }
      if (!state.roleMenus.some((rm) => rm.roleId === 1 && rm.menuId === jm.id)) {
        state.roleMenus.push({ roleId: 1, menuId: jm.id });
      }
    }
    for (const mid of [130, 131, 132, 134]) {
      if (!state.roleMenus.some((rm) => rm.roleId === 2 && rm.menuId === mid)) {
        state.roleMenus.push({ roleId: 2, menuId: mid });
      }
    }
    if (!state.roleMenus.some((rm) => rm.roleId === 3 && rm.menuId === 130)) {
      state.roleMenus.push({ roleId: 3, menuId: 130 });
    }
    state.seq.menus = Math.max(state.seq.menus, 134);
    dirty = true;
  }

  // Ensure API Keys & menus exist for existing stores
  if (!Array.isArray(state.apiKeys)) {
    state.apiKeys = createDefaultApiKeys(now);
    state.seq.apiKeys = state.apiKeys.length;
    dirty = true;
  }
  if (typeof state.seq.apiKeys !== 'number') {
    state.seq.apiKeys = state.apiKeys.reduce((max, k) => Math.max(max, k.id), 0);
    dirty = true;
  }
  const hasApiKeyMenu = state.menus.some((m) => m.path === '/system/api-keys');
  if (!hasApiKeyMenu) {
    const apiKeyMenus = createPhase2ApiKeyMenus(now);
    for (const am of apiKeyMenus) {
      if (!state.menus.some((m) => m.id === am.id)) {
        state.menus.push(am);
      }
      if (!state.roleMenus.some((rm) => rm.roleId === 1 && rm.menuId === am.id)) {
        state.roleMenus.push({ roleId: 1, menuId: am.id });
      }
    }
    for (const mid of [140, 141, 142]) {
      if (!state.roleMenus.some((rm) => rm.roleId === 2 && rm.menuId === mid)) {
        state.roleMenus.push({ roleId: 2, menuId: mid });
      }
    }
    if (!state.roleMenus.some((rm) => rm.roleId === 3 && rm.menuId === 140)) {
      state.roleMenus.push({ roleId: 3, menuId: 140 });
    }
    state.seq.menus = Math.max(state.seq.menus, 143);
    dirty = true;
  }

  // Ensure Webhooks, deliveries & menus exist for existing stores
  if (!Array.isArray(state.webhooks)) {
    state.webhooks = createDefaultWebhooks(now);
    state.seq.webhooks = state.webhooks.length;
    dirty = true;
  }
  if (typeof state.seq.webhooks !== 'number') {
    state.seq.webhooks = state.webhooks.reduce((max, w) => Math.max(max, w.id), 0);
    dirty = true;
  }
  if (!Array.isArray(state.webhookDeliveries)) {
    state.webhookDeliveries = createDefaultWebhookDeliveries();
    state.seq.webhookDeliveries = state.webhookDeliveries.length;
    dirty = true;
  }
  if (typeof state.seq.webhookDeliveries !== 'number') {
    state.seq.webhookDeliveries = state.webhookDeliveries.reduce((max, d) => Math.max(max, d.id), 0);
    dirty = true;
  }
  const hasWebhookMenu = state.menus.some((m) => m.path === '/system/webhooks');
  if (!hasWebhookMenu) {
    const webhookMenus = createPhase2WebhookMenus(now);
    for (const wm of webhookMenus) {
      if (!state.menus.some((m) => m.id === wm.id)) {
        state.menus.push(wm);
      }
      if (!state.roleMenus.some((rm) => rm.roleId === 1 && rm.menuId === wm.id)) {
        state.roleMenus.push({ roleId: 1, menuId: wm.id });
      }
    }
    for (const mid of [144, 145, 146]) {
      if (!state.roleMenus.some((rm) => rm.roleId === 2 && rm.menuId === mid)) {
        state.roleMenus.push({ roleId: 2, menuId: mid });
      }
    }
    if (!state.roleMenus.some((rm) => rm.roleId === 3 && rm.menuId === 144)) {
      state.roleMenus.push({ roleId: 3, menuId: 144 });
    }
    state.seq.menus = Math.max(state.seq.menus, 147);
    dirty = true;
  }

  return dirty;
}

export function getDb(): DatabaseState {
  if (cachedDb) return cachedDb;

  try {
    if (fs.existsSync(STORE_PATH)) {
      const raw = fs.readFileSync(STORE_PATH, 'utf8');
      const parsed = JSON.parse(raw) as DatabaseState;
      if (parsed && Array.isArray(parsed.users) && Array.isArray(parsed.roles)) {
        const migrated = ensurePhase2Migrations(parsed);
        cachedDb = parsed;
        if (migrated) persistDb(cachedDb);
        return cachedDb;
      }
    }
  } catch {
    // Fall back to fresh seed if file is corrupted
  }

  cachedDb = createInitialSeed();
  persistDb(cachedDb);
  return cachedDb;
}

export function getConfigValue(key: string, fallback = ''): string {
  const db = getDb();
  const found = db.configs.find((c) => c.configKey === key);
  return found ? found.configValue : fallback;
}

export function getConfigNumber(key: string, fallback: number, min: number, max: number): number {
  const raw = getConfigValue(key, String(fallback));
  const num = Number.parseInt(raw, 10);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

export function persistDb(state: DatabaseState = getDb()): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmpPath = `${STORE_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2), 'utf8');
  fs.renameSync(tmpPath, STORE_PATH);
}
