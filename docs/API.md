# go-shadcn-admin 接口文档

统一前缀：`/api/v1`  
认证方式：HTTP Header `Authorization: Bearer <token>`（登录接口除外）  
时间格式：RFC3339 (UTC)

## 统一响应结构

```json
{
  "code": 200,
  "msg": "success",
  "data": {},
  "total": 0
}
```

## 接口清单

| 模块 | 方法 | 路径 | 权限标识 | 说明 |
| --- | --- | --- | --- | --- |
| 健康检查 | GET | `/healthz` | 公开 | 服务健康检查 |
| 认证 | POST | `/api/v1/auth/login` | 公开 | 登录并返回 JWT（含 5 次失败锁定 10 分钟） |
| 认证 | GET | `/api/v1/auth/profile` | 登录 | 获取用户信息、权限标识集合、动态菜单树 |
| 认证 | PUT | `/api/v1/auth/profile` | 登录 | 更新本人昵称、手机号、邮箱、性别 |
| 认证 | POST | `/api/v1/auth/logout` | 登录 | 退出登录并吊销当前令牌 |
| 认证 | PUT | `/api/v1/auth/password` | 登录 | 校验原密码后修改本人密码 |
| 大盘 | GET | `/api/v1/dashboard/summary?range=7d\|30d` | 登录 | 统计卡片、趋势折线、角色饼图、最近 10 条日志 |
| 字典读取 | GET | `/api/v1/dicts/batch?codes=a,b` | 登录 | 批量读取启用字典项 |
| 用户 | GET | `/api/v1/users` | `system:user:list` | 分页列表（keyword, status, roleId, deptId, page, pageSize；deptId 含下级部门） |
| 用户 | POST | `/api/v1/users` | `system:user:create` | 新增用户（支持绑定 `deptId`） |
| 用户 | PUT | `/api/v1/users/:id` | `system:user:update` | 编辑用户（支持变更 `deptId`） |
| 用户 | DELETE | `/api/v1/users/:id` | `system:user:delete` | 删除用户（不可删自己/超管） |
| 用户 | PATCH | `/api/v1/users/:id/status` | `system:user:status` | 启用/禁用 |
| 用户 | PUT | `/api/v1/users/:id/roles` | `system:user:assign_role` | 分配多角色 |
| 用户 | PUT | `/api/v1/users/:id/password` | `system:user:reset_password` | 管理员重置密码 |
| 用户 | GET | `/api/v1/users/export` | `system:user:export` | 导出 CSV（UTF-8 BOM，含所属部门） |
| 部门 | GET | `/api/v1/depts/options` | `system:user:list` / `system:dept:list` | 部门树与扁平下拉选项（含子部门成员统计） |
| 部门 | GET/POST/PUT/DELETE | `/api/v1/depts[/:id]` | `system:dept:*` | 树形组织架构管理（防环校验、子部门/成员关联删除保护） |
| 角色 | GET | `/api/v1/roles` | `system:role:list` | 分页列表 |
| 角色 | POST/PUT/DELETE | `/api/v1/roles[/:id]` | `system:role:*` | 新增/编辑/删除（超管保护、关联校验） |
| 角色 | GET/PUT | `/api/v1/roles/:id/menus` | `system:role:assign_menu` | 查询/保存角色菜单与按钮权限 |
| 角色 | GET/PUT | `/api/v1/roles/:id/data-scope` | `system:role:data_scope` | 查询/保存角色数据权限范围（all/dept_and_child/dept/self/custom） |
| 菜单 | GET/POST/PUT/DELETE | `/api/v1/menus[/:id]` | `system:menu:*` | 树形菜单与按钮权限管理 |
| 字典 | GET/POST/PUT/DELETE | `/api/v1/dicts[/:id]` | `system:dict:*` | 字典类型 CRUD |
| 字典 | GET/POST/PUT/DELETE | `/api/v1/dicts/:code/items[/:id]` | `system:dict:*` | 字典项 CRUD |
| 配置 | GET | `/api/v1/public/site-config` | 公开 | 站点名称、副标题、默认跨度与最小密码长度 |
| 配置 | GET/POST/PUT/DELETE | `/api/v1/configs[/:id]` | `system:config:*` | 系统配置查询、新增、更新、删除（内置参数不可删除） |
| 日志 | GET | `/api/v1/logs` | `system:log:list` | 只读多条件查询（按数据权限范围过滤，无删除接口，敏感字段脱敏为 `***`） |
| 日志 | GET | `/api/v1/logs/export` | `system:log:export` | 按当前筛选条件与数据权限范围导出脱敏 CSV（UTF-8 BOM） |
| 公告 | GET | `/api/v1/notices/inbox` | 登录 | 获取当前用户可见的已发布公告及未读数（按全员/部门及下级过滤） |
| 公告 | POST | `/api/v1/notices/read-all` | 登录 | 将当前用户可见的已发布公告全部标记为已读 |
| 公告 | POST | `/api/v1/notices/:id/read` | 登录 | 标记单条可见公告为已读并记录阅读回执 |
| 公告 | GET/POST/PUT/DELETE | `/api/v1/notices[/:id]` | `system:notice:*` | 公告分页查询、新增、编辑、删除（支持指定部门及下级定向触达与阅读进度统计） |
| 公告 | PATCH | `/api/v1/notices/:id/status` | `system:notice:publish` | 发布公告或撤回为草稿 |
| 会话 | GET | `/api/v1/auth/sessions` | 登录 | 查询本人近期登录设备与会话列表（标记 `isCurrent`） |
| 会话 | DELETE | `/api/v1/auth/sessions/:jti` | 登录 | 下线本人指定设备会话（立即失效对应 JWT） |
| 会话 | GET | `/api/v1/sessions/stats` | `system:session:list` | 按数据权限统计在线会话数、在线账号数、已强退数、已过期数 |
| 会话 | GET | `/api/v1/sessions` | `system:session:list` | 在线会话分页查询（keyword, status；按数据权限范围过滤） |
| 会话 | DELETE | `/api/v1/sessions/:jti` | `system:session:revoke` | 强制下线单个会话（校验数据权限与超管保护） |
| 会话 | POST | `/api/v1/sessions/user/:userId/revoke-all` | `system:session:revoke` | 强退指定账号全部活跃会话（本人操作保留当前会话） |
| 登录日志 | GET | `/api/v1/login-logs/stats` | `system:login_log:list` | 按数据权限统计今日登录尝试/成功/异常、累计锁定告警及去重 IP 数 |
| 登录日志 | GET | `/api/v1/login-logs` | `system:login_log:list` | 只读安全审计分页查询（keyword, status, startDate, endDate；按数据权限过滤） |
| 登录日志 | GET | `/api/v1/login-logs/export` | `system:login_log:export` | 按当前筛选条件与数据权限导出 CSV（UTF-8 BOM，防公式注入） |
| IP 访问控制 | GET | `/api/v1/ip-rules/stats` | `system:ip_rule:list` | 统计规则总数、生效白/黑名单数、累计命中次数与当前请求 `clientIp` |
| IP 访问控制 | POST | `/api/v1/ip-rules/test` | `system:ip_rule:list` | 在线测试单个 IP 命中结果（白名单优先于黑名单，默认放行） |
| IP 访问控制 | GET | `/api/v1/ip-rules` | `system:ip_rule:list` | IP/CIDR 规则分页查询（keyword, ruleType, status） |
| IP 访问控制 | POST | `/api/v1/ip-rules` | `system:ip_rule:create` | 新增白/黑名单规则（含防误锁本人 IP 校验与可选过期时间） |
| IP 访问控制 | PUT | `/api/v1/ip-rules/:id` | `system:ip_rule:update` | 编辑 IP/CIDR 规则（含防误锁本人 IP 校验） |
| IP 访问控制 | PATCH | `/api/v1/ip-rules/:id/status` | `system:ip_rule:update` | 启用/停用 IP 访问规则（启用黑名单时执行防误锁校验） |
| IP 访问控制 | DELETE | `/api/v1/ip-rules/:id` | `system:ip_rule:delete` | 删除 IP 访问规则 |
| 定时任务 | GET | `/api/v1/jobs/stats` | `system:job:list` | 统计任务总数、运行中/暂停数、今日执行/失败数及白名单处理器清单 |
| 定时任务 | GET | `/api/v1/jobs/logs` | `system:job:list` | 执行日志分页查询（jobId, status, triggerType, keyword） |
| 定时任务 | DELETE | `/api/v1/jobs/logs/clear` | `system:job:delete` | 清空任务执行日志（支持可选 `?jobId=` 仅清空单任务） |
| 定时任务 | GET | `/api/v1/jobs` | `system:job:list` | 定时任务分页查询（keyword, jobGroup, status；附带 `nextRunAt` 预测） |
| 定时任务 | POST | `/api/v1/jobs` | `system:job:create` | 新增定时任务（校验 5 段 Cron 与安全白名单处理器） |
| 定时任务 | PUT | `/api/v1/jobs/:id` | `system:job:update` | 编辑定时任务 |
| 定时任务 | PATCH | `/api/v1/jobs/:id/status` | `system:job:update` | 启用或暂停任务调度 |
| 定时任务 | POST | `/api/v1/jobs/:id/run` | `system:job:run` | 立即手动触发一次任务并返回最新任务状态与执行日志 |
| 定时任务 | DELETE | `/api/v1/jobs/:id` | `system:job:delete` | 删除定时任务及其关联执行日志 |
| API 密钥 | GET | `/api/v1/api-keys/stats` | `system:api_key:list` | 统计密钥总数、生效/停用/过期数、累计调用次数及可选授权范围 |
| API 密钥 | GET | `/api/v1/api-keys` | `system:api_key:list` | API 密钥分页查询（keyword, status；永不返回明文或哈希） |
| API 密钥 | POST | `/api/v1/api-keys` | `system:api_key:create` | 新增 API 密钥（仅返回一次明文 `plainKey`，数据库仅存 SHA-256 摘要） |
| API 密钥 | PUT | `/api/v1/api-keys/:id` | `system:api_key:update` | 编辑名称、授权范围、允许来源 IP、过期时间及备注 |
| API 密钥 | PATCH | `/api/v1/api-keys/:id/status` | `system:api_key:update` | 启用或停用 API 密钥 |
| API 密钥 | POST | `/api/v1/api-keys/:id/rotate` | `system:api_key:update` | 轮换密钥（旧密钥立即失效，仅返回一次新明文 `plainKey`） |
| API 密钥 | DELETE | `/api/v1/api-keys/:id` | `system:api_key:delete` | 永久删除 API 密钥 |
| Webhook | GET | `/api/v1/webhooks/stats` | `system:webhook:list` | 统计订阅总数、启用数、今日投递/失败数及可选事件清单 |
| Webhook | GET | `/api/v1/webhooks/deliveries` | `system:webhook:list` | 投递日志分页查询（webhookId, event, status, keyword） |
| Webhook | POST | `/api/v1/webhooks/deliveries/:id/retry` | `system:webhook:update` | 手动重试单次投递并记录新回执 |
| Webhook | DELETE | `/api/v1/webhooks/deliveries/clear` | `system:webhook:delete` | 清空投递日志（支持可选 `?webhookId=` 仅清空单订阅） |
| Webhook | GET | `/api/v1/webhooks` | `system:webhook:list` | 订阅分页查询（keyword, status；永不返回签名密钥） |
| Webhook | POST | `/api/v1/webhooks` | `system:webhook:create` | 新增订阅（SSRF 校验 + 仅返回一次 `plainSecret`） |
| Webhook | PUT | `/api/v1/webhooks/:id` | `system:webhook:update` | 编辑名称、回调 URL、订阅事件及备注 |
| Webhook | PATCH | `/api/v1/webhooks/:id/status` | `system:webhook:update` | 启用或停用订阅 |
| Webhook | POST | `/api/v1/webhooks/:id/rotate-secret` | `system:webhook:update` | 轮换签名密钥（仅返回一次新 `plainSecret`） |
| Webhook | POST | `/api/v1/webhooks/:id/test` | `system:webhook:update` | 发送签名测试事件 `webhook.ping` 并返回投递回执 |
| Webhook | DELETE | `/api/v1/webhooks/:id` | `system:webhook:delete` | 删除订阅及其关联投递日志 |

> **开放接口鉴权**：外部集成可在请求头传递 `X-API-Key: gsk_...` 替代 Bearer JWT。服务端仅按「密钥授权范围 ∩ 所属账号权限」校验（不继承超管绕过），并实时校验启停状态、过期时间及来源 IP 白名单。  
> **Webhook 验签**：出站请求携带 `X-Webhook-Event`、`X-Webhook-Delivery`、`X-Webhook-Timestamp`、`X-Webhook-Signature`（`sha256=HMAC_SHA256(secret, timestamp + "." + rawBody)`）。服务端强制拦截回环/私网/链路本地/保留地址及 3xx 重定向。
