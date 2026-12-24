export type MenuType = 'directory' | 'menu' | 'button';
export type DataScope = 'all' | 'dept_and_child' | 'dept' | 'self' | 'custom';

export interface UserRecord {
  id: number;
  username: string;
  passwordHash: string;
  nickname: string;
  phone: string;
  email: string;
  gender: string;
  status: number; // 1 enabled, 0 disabled
  deptId: number | null;
  remark: string;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface DeptRecord {
  id: number;
  parentId: number; // 0 for root
  deptName: string;
  deptCode: string;
  leader: string;
  phone: string;
  sort: number;
  status: number; // 1 enabled, 0 disabled
  remark: string;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface DeptTreeNode extends DeptRecord {
  children: DeptTreeNode[];
  userCount?: number;
  totalUserCount?: number;
}

export interface RoleRecord {
  id: number;
  roleName: string;
  roleCode: string;
  sort: number;
  status: number; // 1 enabled, 0 disabled
  dataScope: DataScope;
  dataScopeDeptIds: number[];
  remark: string;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface UserRoleRecord {
  userId: number;
  roleId: number;
}

export interface MenuRecord {
  id: number;
  parentId: number; // 0 for root
  name: string;
  type: MenuType;
  path: string;
  component: string;
  icon: string;
  permissionKey: string;
  sort: number;
  hidden: boolean;
  keepAlive: boolean;
  status: number; // 1 enabled, 0 disabled
  createdAt: string;
  updatedAt: string;
}

export interface MenuTreeNode extends MenuRecord {
  children: MenuTreeNode[];
}

export interface RoleMenuRecord {
  roleId: number;
  menuId: number;
}

export interface DictTypeRecord {
  id: number;
  dictCode: string;
  dictName: string;
  status: number; // 1 enabled, 0 disabled
  remark: string;
  createdAt: string;
  updatedAt: string;
}

export interface DictItemRecord {
  id: number;
  dictCode: string;
  label: string;
  value: string;
  sort: number;
  status: number; // 1 enabled, 0 disabled
  tagStyle: string;
  createdAt: string;
  updatedAt: string;
}

export interface OperationLogRecord {
  id: number;
  userId: number;
  username: string;
  nickname: string;
  ip: string;
  method: string;
  path: string;
  action: string;
  params: string;
  statusCode: number;
  durationMs: number;
  userAgent: string;
  createdAt: string;
}

export type ConfigGroup = 'site' | 'security' | 'system';
export type ConfigValueType = 'string' | 'number' | 'boolean' | 'select';

export interface ConfigRecord {
  id: number;
  configKey: string;
  configName: string;
  configValue: string;
  group: ConfigGroup;
  valueType: ConfigValueType;
  isSystem: boolean;
  remark: string;
  createdAt: string;
  updatedAt: string;
}

export type NoticeType = 'notice' | 'announcement' | 'alert';
export type NoticeLevel = 'normal' | 'important' | 'urgent';
export type NoticeTargetType = 'all' | 'dept';

export interface NoticeRecord {
  id: number;
  title: string;
  content: string;
  type: NoticeType;
  level: NoticeLevel;
  targetType: NoticeTargetType;
  targetDeptIds: number[];
  status: number; // 1 published, 0 draft
  publisherId: number;
  publisherName: string;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface NoticeReadRecord {
  noticeId: number;
  userId: number;
  readAt: string;
}

export type SessionStatus = 'active' | 'revoked' | 'expired';

export interface SessionRecord {
  jti: string;
  userId: number;
  username: string;
  nickname: string;
  deptId: number | null;
  ip: string;
  userAgent: string;
  browser: string;
  os: string;
  loginAt: string;
  lastActiveAt: string;
  expiresAt: string;
  revokedAt: string | null;
  revokedBy: string | null;
  status: 'active' | 'revoked';
}

export type LoginLogStatus = 'success' | 'failed' | 'locked' | 'disabled' | 'logout';

export interface LoginLogRecord {
  id: number;
  userId: number | null;
  username: string;
  nickname: string;
  deptId: number | null;
  ip: string;
  userAgent: string;
  browser: string;
  os: string;
  status: LoginLogStatus;
  message: string;
  createdAt: string;
}

export type IpRuleType = 'allow' | 'deny';

export interface IpRuleRecord {
  id: number;
  ipCidr: string;
  ruleType: IpRuleType;
  status: number; // 1 enabled, 0 disabled
  expiresAt: string | null;
  hitCount: number;
  lastHitAt: string | null;
  remark: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export type JobGroup = 'system' | 'security' | 'audit' | 'notify';
export type JobRunStatus = 'success' | 'failed';
export type JobTriggerType = 'auto' | 'manual';

export interface JobRecord {
  id: number;
  jobName: string;
  jobGroup: JobGroup;
  invokeTarget: string;
  cronExpr: string;
  status: number; // 1 enabled, 0 paused
  remark: string;
  runCount: number;
  failCount: number;
  lastRunAt: string | null;
  lastRunStatus: JobRunStatus | null;
  lastRunMessage: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface JobLogRecord {
  id: number;
  jobId: number;
  jobName: string;
  jobGroup: JobGroup;
  invokeTarget: string;
  triggerType: JobTriggerType;
  status: JobRunStatus;
  message: string;
  durationMs: number;
  triggeredBy: string;
  executedAt: string;
}

export interface ApiKeyRecord {
  id: number;
  name: string;
  keyPrefix: string;
  keyMasked: string;
  keyHash: string;
  ownerId: number;
  ownerUsername: string;
  scopes: string[];
  allowedIps: string[];
  status: number; // 1 enabled, 0 disabled
  expiresAt: string | null;
  usageCount: number;
  lastUsedAt: string | null;
  lastUsedIp: string;
  remark: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export type WebhookDeliveryStatus = 'success' | 'failed';
export type WebhookTriggerType = 'event' | 'test' | 'retry';

export interface WebhookRecord {
  id: number;
  name: string;
  url: string;
  secretMasked: string;
  secretEnc: string;
  events: string[];
  status: number; // 1 enabled, 0 disabled
  remark: string;
  deliveryCount: number;
  failCount: number;
  lastDeliveryAt: string | null;
  lastDeliveryStatus: WebhookDeliveryStatus | null;
  lastStatusCode: number | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface WebhookDeliveryRecord {
  id: number;
  webhookId: number;
  webhookName: string;
  url: string;
  event: string;
  deliveryId: string;
  triggerType: WebhookTriggerType;
  status: WebhookDeliveryStatus;
  statusCode: number | null;
  durationMs: number;
  requestPayload: string;
  responseSnippet: string;
  errorMessage: string;
  triggeredBy: string;
  deliveredAt: string;
}

export interface DatabaseState {
  seq: {
    users: number;
    roles: number;
    menus: number;
    depts: number;
    dictTypes: number;
    dictItems: number;
    operationLogs: number;
    configs: number;
    notices: number;
    loginLogs: number;
    ipRules: number;
    jobs: number;
    jobLogs: number;
    apiKeys: number;
    webhooks: number;
    webhookDeliveries: number;
  };
  users: UserRecord[];
  roles: RoleRecord[];
  userRoles: UserRoleRecord[];
  menus: MenuRecord[];
  roleMenus: RoleMenuRecord[];
  depts: DeptRecord[];
  dictTypes: DictTypeRecord[];
  dictItems: DictItemRecord[];
  operationLogs: OperationLogRecord[];
  configs: ConfigRecord[];
  notices: NoticeRecord[];
  noticeReads: NoticeReadRecord[];
  sessions: SessionRecord[];
  loginLogs: LoginLogRecord[];
  ipRules: IpRuleRecord[];
  jobs: JobRecord[];
  jobLogs: JobLogRecord[];
  apiKeys: ApiKeyRecord[];
  webhooks: WebhookRecord[];
  webhookDeliveries: WebhookDeliveryRecord[];
}
