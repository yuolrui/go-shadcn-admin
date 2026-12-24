export interface ApiResponse<T> {
  code: number;
  msg: string;
  data: T;
  total?: number;
}

export type DataScope = 'all' | 'dept_and_child' | 'dept' | 'self' | 'custom';

export interface DataScopeSummary {
  isAll: boolean;
  scopes: DataScope[];
  allowedDeptIds: number[];
  includeSelf: boolean;
  summaryLabel: string;
}

export interface RoleSummary {
  id: number;
  roleName: string;
  roleCode: string;
  status?: number;
}

export interface UserDTO {
  id: number;
  username: string;
  nickname: string;
  phone: string;
  email: string;
  gender: string;
  status: number;
  deptId: number | null;
  deptName: string;
  remark: string;
  roleIds: number[];
  roles: RoleSummary[];
  createdAt: string;
  updatedAt: string;
}

export interface DeptDTO {
  id: number;
  parentId: number;
  deptName: string;
  deptCode: string;
  leader: string;
  phone: string;
  sort: number;
  status: number;
  remark: string;
  userCount?: number;
  totalUserCount?: number;
  createdAt: string;
  updatedAt: string;
  children: DeptDTO[];
}

export interface DeptOptionDTO {
  id: number;
  parentId: number;
  deptName: string;
  deptCode: string;
  status: number;
}

export interface RoleDTO {
  id: number;
  roleName: string;
  roleCode: string;
  sort: number;
  status: number;
  dataScope: DataScope;
  dataScopeDeptIds: number[];
  remark: string;
  userCount?: number;
  menuCount?: number;
  createdAt: string;
  updatedAt: string;
}

export type MenuNodeType = 'directory' | 'menu' | 'button';

export interface MenuDTO {
  id: number;
  parentId: number;
  name: string;
  type: MenuNodeType;
  path: string;
  component: string;
  icon: string;
  permissionKey: string;
  sort: number;
  hidden: boolean;
  keepAlive: boolean;
  status: number;
  createdAt: string;
  updatedAt: string;
  children: MenuDTO[];
}

export interface DictTypeDTO {
  id: number;
  dictCode: string;
  dictName: string;
  status: number;
  remark: string;
  itemCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface DictItemDTO {
  id: number;
  dictCode: string;
  label: string;
  value: string;
  sort: number;
  status: number;
  tagStyle: 'default' | 'success' | 'warning' | 'danger' | 'info' | 'muted' | string;
  createdAt: string;
  updatedAt: string;
}

export interface OperationLogDTO {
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

export interface AuthProfileDTO {
  user: UserDTO;
  roles: RoleSummary[];
  isSuperAdmin: boolean;
  permissions: string[];
  menus: MenuDTO[];
  dataScope: DataScopeSummary;
}

export interface DashboardSummaryDTO {
  range: '7d' | '30d';
  stats: {
    totalUsers: number;
    enabledUsers: number;
    totalRoles: number;
    todayOperations: number;
  };
  trend: Array<{
    date: string;
    label: string;
    count: number;
  }>;
  roleDistribution: Array<{
    roleId: number;
    roleName: string;
    roleCode: string;
    count: number;
  }>;
  recentLogs: OperationLogDTO[];
}

export type ConfigGroup = 'site' | 'security' | 'system';
export type ConfigValueType = 'string' | 'number' | 'boolean' | 'select';

export interface ConfigDTO {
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

export interface PublicSiteConfigDTO {
  siteName: string;
  siteSubtitle: string;
  defaultRange: '7d' | '30d';
  passwordMinLength: number;
}

export type NoticeType = 'notice' | 'announcement' | 'alert';
export type NoticeLevel = 'normal' | 'important' | 'urgent';
export type NoticeTargetType = 'all' | 'dept';

export interface NoticeDTO {
  id: number;
  title: string;
  content: string;
  type: NoticeType;
  level: NoticeLevel;
  targetType: NoticeTargetType;
  targetDeptIds: number[];
  targetDeptNames: string[];
  status: number;
  publisherId: number;
  publisherName: string;
  publishedAt: string | null;
  readCount: number;
  totalCount: number;
  isRead: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface NoticeInboxDTO {
  unreadCount: number;
  total: number;
  items: NoticeDTO[];
}

export type SessionStatus = 'active' | 'revoked' | 'expired';

export interface SessionDTO {
  jti: string;
  jtiShort: string;
  userId: number;
  username: string;
  nickname: string;
  deptId: number | null;
  deptName: string;
  ip: string;
  browser: string;
  os: string;
  loginAt: string;
  lastActiveAt: string;
  expiresAt: string;
  revokedAt: string | null;
  revokedBy: string;
  status: SessionStatus;
  isCurrent: boolean;
}

export interface SessionStatsDTO {
  activeSessions: number;
  activeUsers: number;
  revokedSessions: number;
  expiredSessions: number;
}

export type LoginLogStatus = 'success' | 'failed' | 'locked' | 'disabled' | 'logout';

export interface LoginLogDTO {
  id: number;
  userId: number | null;
  username: string;
  nickname: string;
  deptId: number | null;
  deptName: string;
  ip: string;
  browser: string;
  os: string;
  status: LoginLogStatus;
  message: string;
  createdAt: string;
}

export interface LoginLogStatsDTO {
  todayTotal: number;
  todaySuccess: number;
  todayFailed: number;
  lockedCount: number;
  uniqueIps: number;
}

export type IpRuleType = 'allow' | 'deny';

export interface IpRuleDTO {
  id: number;
  ipCidr: string;
  ruleType: IpRuleType;
  status: number;
  expiresAt: string | null;
  hitCount: number;
  lastHitAt: string | null;
  remark: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface IpRuleStatsDTO {
  totalRules: number;
  activeAllow: number;
  activeDeny: number;
  totalHits: number;
  clientIp: string;
}

export interface IpRuleTestResultDTO {
  ip: string;
  allowed: boolean;
  reason: string;
  matchedRule: IpRuleDTO | null;
}

export type JobGroup = 'system' | 'security' | 'audit' | 'notify';
export type JobRunStatus = 'success' | 'failed';
export type JobTriggerType = 'auto' | 'manual';

export interface JobTargetDTO {
  target: string;
  label: string;
  group: JobGroup;
  description: string;
  defaultCron: string;
}

export interface JobDTO {
  id: number;
  jobName: string;
  jobGroup: JobGroup;
  invokeTarget: string;
  cronExpr: string;
  status: number;
  remark: string;
  runCount: number;
  failCount: number;
  lastRunAt: string | null;
  lastRunStatus: JobRunStatus | null;
  lastRunMessage: string;
  nextRunAt: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface JobLogDTO {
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

export interface JobStatsDTO {
  totalJobs: number;
  activeJobs: number;
  pausedJobs: number;
  todayRuns: number;
  todayFailed: number;
  targets: JobTargetDTO[];
}

export interface ApiKeyScopeDTO {
  key: string;
  label: string;
  type: string;
}

export interface ApiKeyDTO {
  id: number;
  name: string;
  keyPrefix: string;
  keyMasked: string;
  ownerId: number;
  ownerUsername: string;
  scopes: string[];
  allowedIps: string[];
  status: number;
  expiresAt: string | null;
  usageCount: number;
  lastUsedAt: string | null;
  lastUsedIp: string;
  remark: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface ApiKeyStatsDTO {
  totalKeys: number;
  activeKeys: number;
  revokedKeys: number;
  expiredKeys: number;
  totalUsage: number;
  availableScopes: ApiKeyScopeDTO[];
}

export interface ApiKeySecretResultDTO {
  apiKey: ApiKeyDTO;
  plainKey: string;
}

export type WebhookDeliveryStatus = 'success' | 'failed';
export type WebhookTriggerType = 'event' | 'test' | 'retry';

export interface WebhookEventDTO {
  key: string;
  label: string;
  description: string;
}

export interface WebhookDTO {
  id: number;
  name: string;
  url: string;
  secretMasked: string;
  hasSecret: boolean;
  events: string[];
  status: number;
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

export interface WebhookDeliveryDTO {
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

export interface WebhookStatsDTO {
  totalWebhooks: number;
  activeWebhooks: number;
  todayDeliveries: number;
  todayFailed: number;
  availableEvents: WebhookEventDTO[];
}

export interface WebhookSecretResultDTO {
  webhook: WebhookDTO;
  plainSecret: string;
}
