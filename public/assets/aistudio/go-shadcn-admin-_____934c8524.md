# Go + shadcn/ui Admin 后台管理系统需求文档

> 版本：v1.2（完整版，含 Dashboard 数据大盘；Docker 容器化交付）
> 用途：交付给实现智能体，按本文档完成前后端分离工程开发
> 定位：企业通用后台管理平台，轻量、可二次开发，不做重框架封装

---

## 一、项目目标

开发一套企业通用后台管理平台（Admin），具备以下能力：

1. 完整的 RBAC 权限体系（用户 → 角色 → 菜单/按钮权限）。
2. 系统基础管理模块：用户、角色、菜单、字典、操作日志。
3. 登录态管理与路由守卫，前端动态菜单渲染。
4. Dashboard 数据大盘，提供系统运行概览与趋势图表。
5. 前端基于 shadcn/ui，后端基于 Go，前后端完全分离。
6. 工程结构清晰、接口规范统一，便于二期扩展业务模块。

**非目标（一期不做）**：文件上传管理、消息通知、定时任务、多租户、工作流引擎。

---

## 二、技术栈

### 2.1 前端（web-admin）

| 项目 | 选型 | 说明 |
| --- | --- | --- |
| 框架 | React 18 + TypeScript | 函数组件 + Hooks |
| UI 组件 | shadcn/ui | 原生复制到 `components/ui`，不修改内部源码 |
| 样式 | Tailwind CSS | 配合 shadcn 主题变量 |
| 路由 | React Router v6 | 配合动态路由与守卫 |
| 数据请求 | TanStack Query | 缓存、重试、失效刷新 |
| 表格 | TanStack Table | 配合 shadcn Table 封装 |
| 表单 | react-hook-form + zod | 校验规则与后端对齐 |
| 图表 | Recharts | Dashboard 折线图、饼图 |
| 图标 | lucide-react | shadcn 默认图标库 |
| 构建 | Vite | 开发与打包 |
| 代码规范 | ESLint + Prettier | 统一风格 |

**具备的通用能力**：暗黑模式切换、侧边栏折叠、面包屑、全局 Toast、确认弹窗、分页组件、表格导出 CSV、按钮级权限控制。

### 2.2 后端（go-admin）

| 项目 | 选型 | 说明 |
| --- | --- | --- |
| 语言 | Go >= 1.22 | 使用标准 module 管理 |
| Web 框架 | Gin | 路由、中间件、参数绑定 |
| ORM | GORM | 模型定义与查询 |
| 数据库 | PostgreSQL 14+ | 生产库；开发环境可切换 SQLite |
| 迁移 | goose | 版本化迁移脚本，生产禁用 auto-migrate |
| 认证 | JWT | HS256，Access Token |
| 配置 | viper + .env | 环境区分 dev / prod |
| 日志 | zap | 结构化日志，按级别与文件切割 |
| 参数校验 | go-playground/validator | 结构体 tag 校验 |
| 密码加密 | bcrypt | 禁止明文或 md5 |
| 缓存 | Redis（可选） | 配置开关控制，用于 token 黑名单/字典缓存 |
| 接口文档 | Swagger（可选） | 仅开发环境开启 |

### 2.3 公共约定

- 接口风格：RESTful，资源名词复数，动作用 HTTP Method 表达。
- 返回结构统一，错误码统一。
- 分页参数统一为 `page` / `pageSize`。
- 时间统一使用 RFC3339（UTC 存储，前端本地化展示）。
- 跨域：开发环境全放开，生产环境按白名单域名。

---

## 三、项目结构

### 3.1 前端 web-admin

```
web-admin/
├── public/
├── src/
│   ├── components/
│   │   ├── ui/                     # shadcn 原生组件（button/table/dialog/form...）
│   │   └── business/               # 业务封装组件
│   │       ├── data-table.tsx      # 通用表格（分页/排序/列显隐）
│   │       ├── search-bar.tsx      # 通用搜索筛选栏
│   │       ├── auth-button.tsx     # 按钮级权限控制
│   │       ├── stat-card.tsx       # 统计卡片
│   │       ├── confirm-dialog.tsx  # 二次确认弹窗
│   │       └── pagination.tsx      # 统一分页
│   ├── pages/
│   │   ├── login/                  # 登录页
│   │   ├── dashboard/              # 数据大盘
│   │   ├── user/                   # 用户管理
│   │   ├── role/                   # 角色管理
│   │   ├── menu/                   # 菜单管理
│   │   ├── dict/                   # 字典管理
│   │   ├── log/                    # 操作日志
│   │   ├── profile/                # 个人中心
│   │   └── error/                  # 403 / 404
│   ├── lib/
│   │   ├── request.ts              # axios 封装：注入 token、401/403 统一处理
│   │   ├── schemas.ts              # zod 校验规则
│   │   └── utils.ts                # 工具函数（cn、格式化等）
│   ├── hooks/
│   │   ├── use-permission.ts       # 权限判断
│   │   ├── use-dict.ts             # 字典读取与缓存
│   │   └── use-theme.ts            # 暗黑模式
│   ├── stores/                     # 轻量状态（用户信息、权限标识）
│   ├── types/                      # TS 类型定义，与后端 DTO 对齐
│   ├── routes/
│   │   ├── index.tsx               # 静态路由 + 动态路由合并
│   │   └── guard.tsx               # 登录守卫、权限守卫
│   ├── layouts/
│   │   ├── default-layout.tsx      # 侧边栏 + 顶栏 + 面包屑
│   │   └── blank-layout.tsx        # 登录页等无布局页面
│   ├── App.tsx
│   └── main.tsx
├── tailwind.config.js
├── components.json                 # shadcn 配置
├── vite.config.ts
├── package.json
├── Dockerfile                      # 多阶段构建：node 构建 → nginx 托管
└── nginx.conf                      # 前端容器内 nginx 配置（history 路由 + /api 反代）
```

### 3.2 后端 go-admin

```
go-admin/
├── cmd/
│   └── server/main.go              # 入口：加载配置、初始化 DB、启动 HTTP
├── internal/
│   ├── config/                     # viper 配置结构体与加载
│   ├── router/                     # 路由注册、分组（public / auth / admin）
│   ├── handler/                    # HTTP 层：参数绑定、调用 service、返回响应
│   │   ├── auth_handler.go
│   │   ├── user_handler.go
│   │   ├── role_handler.go
│   │   ├── menu_handler.go
│   │   ├── dict_handler.go
│   │   ├── log_handler.go
│   │   └── dashboard_handler.go
│   ├── service/                    # 业务逻辑：事务、校验、组装
│   ├── repo/                       # 持久层：GORM 查询封装
│   ├── model/                      # 数据库模型
│   ├── dto/                        # 请求/响应结构体 + validator tag
│   └── middleware/
│       ├── jwt.go                  # 解析 token、写入上下文
│       ├── permission.go           # 接口级权限校验
│       ├── operation_log.go        # 操作日志自动记录
│       ├── cors.go
│       ├── recovery.go             # panic 兜底
│       └── request_id.go
├── pkg/
│   ├── response/                   # 统一响应封装
│   ├── hash/                       # bcrypt 封装
│   ├── jwt/                        # 签发与解析
│   └── tree/                       # 菜单树构建工具
├── migrations/                     # goose 迁移脚本（按时间戳命名）
├── docs/                           # swagger 生成文件
├── .env.example
├── Makefile                        # 常用命令：run / migrate / build
├── Dockerfile                      # 多阶段构建：golang 编译 → alpine 运行（CGO_ENABLED=0）
└── go.mod
```

### 3.3 部署编排（仓库根目录）

```
deploy/
├── docker-compose.yml              # 生产编排：postgres + api + web
├── docker-compose.dev.yml          # 开发编排：仅 postgres + redis，前后端本地跑
├── .env.example                    # compose 用环境变量模板
└── README.md                       # 一键启动 / 升级 / 备份说明
```

---

## 四、功能清单

### 4.1 登录与认证

| 功能 | 说明 |
| --- | --- |
| 账号密码登录 | 校验 bcrypt 密码，签发 JWT（默认有效期 8h，可配置） |
| Token 携带 | 前端存 localStorage，请求头 `Authorization: Bearer <token>` |
| 登录态校验 | `GET /api/v1/auth/profile` 返回用户信息 + 权限标识集合 + 菜单树 |
| 路由守卫 | 未登录或 token 过期 → 跳转登录页并保留原地址 |
| 退出登录 | 清空本地 token 与缓存，跳转登录页 |
| 单点登录限制（可选） | Redis 记录 token 版本号，新登录使旧 token 失效 |
| 密码安全 | bcrypt 加密存储；连续失败 5 次锁定 10 分钟（可配置） |

### 4.2 Dashboard 数据大盘

| 区块 | 内容 |
| --- | --- |
| 统计卡片 | 用户总数、启用用户数、角色数、今日操作次数 |
| 趋势图表 | 近 7 / 30 天每日操作次数折线图（可按时间范围切换） |
| 分布图表 | 各角色用户占比饼图 |
| 快捷列表 | 最近 10 条操作日志（操作人、时间、动作、IP） |
| 交互 | 支持手动刷新 + 60s 自动轮询刷新；无数据时展示空状态 |
| 权限 | 登录即可访问 |

后端提供聚合接口 `GET /api/v1/dashboard/summary`，一次返回全部区块数据，支持 `range=7d|30d`。

### 4.3 用户管理

- 列表：分页 + 用户名/昵称模糊搜索 + 状态筛选 + 角色筛选。
- 新增 / 编辑：用户名唯一校验，昵称、手机号、邮箱、状态、备注。
- 启用 / 禁用：禁用后无法登录。
- 分配角色：支持多角色，保存时同步 `user_roles`。
- 重置密码：管理员输入新密码，后端 bcrypt 后写入。
- 导出：按当前筛选条件导出 CSV（用户名、昵称、角色、状态、创建时间）。
- 删除保护：不可删除当前登录账号；超级管理员账号仅超管可操作。

### 4.4 角色管理（RBAC）

- 列表：分页 + 角色名称/编码搜索。
- 新增 / 编辑：角色名称、角色编码（唯一）、排序、状态、备注。
- 权限分配：树形勾选菜单与按钮权限，支持父子联动（半选状态）。
- 删除：存在关联用户时禁止删除，需提示先解绑。
- 超级管理员角色（`role_code = super_admin`）不可删除、不可修改权限。

### 4.5 菜单管理（动态路由）

- 树形结构展示，节点类型三种：`directory`（目录）、`menu`（页面）、`button`（按钮权限）。
- 字段：父级 ID、名称、类型、路由路径、组件路径、图标、排序、权限标识（`permission_key`）、是否隐藏、是否缓存、状态。
- 操作：新增、编辑、删除（有子节点时禁止删除）、同级排序。
- 动态渲染：登录后按用户权限返回菜单树，前端映射为路由 + 侧边栏。
- 按钮权限：`permission_key` 用于 `use-permission` 判断按钮显隐。
- 安全要求：前端显隐仅为体验优化，后端接口必须独立校验权限。

### 4.6 字典管理

- 字典类型：编码（唯一）、名称、状态、备注。
- 字典项：所属类型、标签、值、排序、状态、样式（可选 tag 颜色）。
- 前端全局缓存字典，页面下拉框通过 `use-dict(code)` 读取。
- 支持按字典编码批量获取字典项接口，减少请求次数。

### 4.7 操作日志

- 自动记录字段：操作人、操作账号、IP、请求方法、请求路径、请求参数（脱敏）、响应码、耗时(ms)、User-Agent、操作时间。
- 列表：分页 + 操作人 / 时间范围 / 请求路径 / 状态码筛选。
- 只读：前端不提供删除入口；后端不开放删除接口（保留策略由 DBA 按需归档）。
- 敏感字段（密码、token）入库前必须脱敏为 `***`。

### 4.8 个人中心

- 查看个人资料（用户名、昵称、角色、创建时间）。
- 修改密码：旧密码校验 + 新密码强度校验。
- 修改昵称、手机号、邮箱。

### 4.9 全局 UI 能力

- 可折叠侧边栏（折叠状态本地持久化）。
- 面包屑依据路由层级自动生成。
- 全局 loading、Toast、确认弹窗统一封装。
- 暗黑 / 亮色主题切换，跟随系统可选。
- 403 / 404 错误页。
- 表格空状态、加载骨架屏。

---

## 五、数据库表设计

| 表名 | 说明 | 关键字段 |
| --- | --- | --- |
| `users` | 用户表 | id, username(唯一), password, nickname, phone, email, status, remark, created_at, updated_at, deleted_at |
| `roles` | 角色表 | id, role_name, role_code(唯一), sort, status, remark |
| `user_roles` | 用户-角色关联 | user_id, role_id（联合唯一） |
| `menus` | 菜单/权限表 | id, parent_id, name, type(directory/menu/button), path, component, icon, permission_key, sort, hidden, status |
| `role_menus` | 角色-菜单关联 | role_id, menu_id（联合唯一） |
| `dict_types` | 字典类型 | id, dict_code(唯一), dict_name, status, remark |
| `dict_items` | 字典项 | id, dict_code(关联), label, value, sort, status, tag_style |
| `operation_logs` | 操作日志 | id, user_id, username, ip, method, path, params(text), status_code, duration_ms, user_agent, created_at |

补充要求：

- 所有表带 `created_at` / `updated_at`，用户与角色表支持软删除 `deleted_at`。
- 高频查询字段建立索引：`users.username`、`roles.role_code`、`menus.parent_id`、`operation_logs.created_at`、`operation_logs.user_id`。
- 初始化数据：超级管理员账号 1 个、基础菜单树、基础字典（状态、性别等）随迁移脚本插入。

---

## 六、接口规范

### 6.1 统一响应结构

```json
{
  "code": 200,
  "msg": "success",
  "data": {},
  "total": 0
}
```

| 字段 | 说明 |
| --- | --- |
| code | 业务状态码，与 HTTP 状态码保持一致 |
| msg | 提示信息，可直接展示给用户 |
| data | 业务数据，列表时为数组，详情时为对象 |
| total | 仅分页列表返回，总条数 |

### 6.2 状态码定义

| code | 含义 |
| --- | --- |
| 200 | 成功 |
| 400 | 参数校验失败 |
| 401 | 未登录或 token 失效 |
| 403 | 权限不足 |
| 404 | 资源不存在 |
| 409 | 资源冲突（如用户名重复） |
| 500 | 服务内部异常 |

### 6.3 接口清单

| 模块 | 方法 | 路径 | 说明 |
| --- | --- | --- | --- |
| 认证 | POST | `/api/v1/auth/login` | 登录，返回 token + 用户信息 |
| 认证 | GET | `/api/v1/auth/profile` | 当前用户信息、权限标识、菜单树 |
| 认证 | POST | `/api/v1/auth/logout` | 退出登录 |
| 认证 | PUT | `/api/v1/auth/password` | 修改本人密码 |
| 大盘 | GET | `/api/v1/dashboard/summary?range=7d` | 统计卡片 + 折线 + 饼图 + 最近日志 |
| 用户 | GET | `/api/v1/users` | 分页列表（keyword, status, roleId, page, pageSize） |
| 用户 | POST | `/api/v1/users` | 新增 |
| 用户 | PUT | `/api/v1/users/:id` | 编辑 |
| 用户 | DELETE | `/api/v1/users/:id` | 删除 |
| 用户 | PATCH | `/api/v1/users/:id/status` | 启用/禁用 |
| 用户 | PUT | `/api/v1/users/:id/roles` | 分配角色 |
| 用户 | PUT | `/api/v1/users/:id/password` | 重置密码 |
| 用户 | GET | `/api/v1/users/export` | 导出 CSV |
| 角色 | GET | `/api/v1/roles` | 分页列表 |
| 角色 | POST / PUT / DELETE | `/api/v1/roles[/:id]` | 新增 / 编辑 / 删除 |
| 角色 | GET | `/api/v1/roles/:id/menus` | 角色已有菜单权限 |
| 角色 | PUT | `/api/v1/roles/:id/menus` | 保存角色菜单权限 |
| 菜单 | GET | `/api/v1/menus` | 菜单树（管理端全量） |
| 菜单 | POST / PUT / DELETE | `/api/v1/menus[/:id]` | 新增 / 编辑 / 删除 |
| 字典 | GET | `/api/v1/dicts` | 字典类型列表 |
| 字典 | POST / PUT / DELETE | `/api/v1/dicts[/:id]` | 类型新增 / 编辑 / 删除 |
| 字典 | GET | `/api/v1/dicts/:code/items` | 字典项列表 |
| 字典 | POST / PUT / DELETE | `/api/v1/dicts/:code/items[/:id]` | 字典项新增 / 编辑 / 删除 |
| 日志 | GET | `/api/v1/logs` | 分页列表（多条件筛选） |

### 6.4 分页约定

请求参数：`page`（默认 1，最小 1）、`pageSize`（默认 10，最大 100）。

响应示例：

```json
{
  "code": 200,
  "msg": "success",
  "data": [ { "id": 1, "username": "admin" } ],
  "total": 128
}
```

### 6.5 其他规范

- 所有请求体、查询参数必须经过 validator / zod 双向校验，规则保持一致。
- 时间字段出入参统一 RFC3339（如 `2026-12-22T10:00:00+08:00`）。
- 敏感字段（password）只入不出，响应中永不返回。
- 接口变更需同步更新 Swagger / 文档说明。

---

## 七、权限体系（RBAC）

### 7.1 模型

```
用户 users ──< user_roles >── 角色 roles ──< role_menus >── 菜单/权限 menus
```

- 一个用户可绑定多个角色，权限取并集。
- 一个角色可绑定多个菜单节点，包含目录、页面、按钮三类。
- 每个菜单节点有唯一 `permission_key`，如 `system:user:create`。

### 7.2 校验规则

1. **后端强制校验**：所有管理接口在 `permission` 中间件检查当前用户权限标识，缺失返回 403。
2. **前端仅做显隐**：`<AuthButton permission="system:user:create">` 控制按钮是否渲染，不作为安全边界。
3. **超管豁免**：`super_admin` 角色跳过权限判断，拥有全部权限。
4. **菜单过滤**：`profile` 接口只返回当前用户有权限的菜单节点，前端据此生成路由与侧边栏。

### 7.3 权限标识命名规范

`模块:资源:动作`，动作取值 `list / detail / create / update / delete / export`。

示例：`system:user:list`、`system:user:create`、`system:role:update`、`system:log:export`。

---

## 八、部署要求（Docker）

统一使用 Docker + Docker Compose 交付，不依赖宿主机安装 Nginx、Go、Node、PostgreSQL。生产与开发共用同一套编排，仅通过不同 compose 文件区分。

### 8.1 本地开发

开发期数据库跑在容器里，前后端用本机热更新，兼顾效率与一致性。

```bash
# 1) 只启依赖（PostgreSQL + 可选 Redis）
cd deploy
cp .env.example .env
docker compose -f docker-compose.dev.yml up -d

# 2) 后端，本机跑（连接容器内 DB）
cd ../go-admin
cp .env.example .env            # DB_HOST=127.0.0.1, DB_PORT=5432
make migrate
make run                        # :8080

# 3) 前端，本机跑（代理 /api 到 :8080）
cd ../web-admin
npm install && npm run dev      # :5173
```

可选：`docker compose -f docker-compose.dev.yml up -d` 同时带起 `pgadmin` / `redis-commander` 等调试容器（非必需）。

### 8.2 镜像构建要求

**后端镜像（go-admin/Dockerfile）**

| 要求 | 说明 |
| --- | --- |
| 多阶段构建 | 阶段 1 `golang:1.22-alpine` 编译；阶段 2 `alpine:3.20` 运行，仅拷贝二进制 |
| 静态编译 | `CGO_ENABLED=0 GOOS=linux go build -ldflags="-s -w"`，产物单文件 |
| 非 root 运行 | 创建 `app` 用户并以该用户启动 |
| 基础层 | 镜像内不含 gcc、git、源码，暴露 `8080` |
| 健康检查 | `HEALTHCHECK` 调用 `/healthz` |
| 迁移方式 | 迁移脚本编入镜像，通过独立的一次性容器 `goose up` 执行，应用启动不自动迁移 |

**前端镜像（web-admin/Dockerfile）**

| 要求 | 说明 |
| --- | --- |
| 多阶段构建 | 阶段 1 `node:20-alpine` 执行 `npm ci && npm run build`；阶段 2 `nginx:1.27-alpine` |
| 产物 | 仅拷贝 `dist/` 到 `/usr/share/nginx/html` |
| nginx 配置 | `try_files $uri $uri/ /index.html` 支持 React Router；`/api` 反代到 `api:8080`；开启 gzip；静态资源 `Cache-Control` 长缓存，`index.html` 不缓存 |
| 构建参数 | 通过 `ARG` 注入 API base path，避免硬编码域名 |

### 8.3 生产编排（deploy/docker-compose.yml）

服务清单与要点：

| 服务 | 镜像/构建 | 关键配置 |
| --- | --- | --- |
| `db` | `postgres:16-alpine` | 命名卷 `pgdata` 持久化；仅内网暴露，不映射宿主机端口；配置 `POSTGRES_DB/USER/PASSWORD` 来自 .env；设置健康检查 `pg_isready` |
| `redis` | `redis:7-alpine`（可选，`profiles: [cache]`） | 开启 AOF，命名卷持久化，设置密码 |
| `migrate` | 后端镜像，`command: goose up` | `depends_on: db: condition: service_healthy`，`restart: "no"`，执行完即退出的初始化容器 |
| `api` | 后端镜像 | `depends_on` migrate 完成；`restart: unless-stopped`；环境变量全部由 .env 注入，不写进镜像；暴露 `8080` 仅容器网络 |
| `web` | 前端镜像 | 唯一对外暴露端口（默认 `80:80`，可通过 `WEB_PORT` 改）；`depends_on: api` |

编排硬性要求：

1. **网络分层**：自定义 bridge 网络；`db`、`redis` 不发布端口，只允许 `api` 访问。
2. **数据持久化**：`pgdata`、`redis-data` 使用命名卷，禁止 bind mount 到宿主机目录以外位置；数据库容器重建不丢数据。
3. **健康依赖**：`api` 必须 `depends_on db: condition: service_healthy`，避免启动期连库失败。
4. **资源限制**：`api` 设 `deploy.resources.limits`（CPU / 内存），适配 2 核 2G 小规格主机。
5. **日志**：所有服务配置 `logging: driver: json-file, max-size: 50m, max-file: 5`，防止磁盘打满。
6. **重启策略**：业务容器 `unless-stopped`，迁移容器 `no`。
7. **时区与编码**：容器统一 `TZ=Asia/Shanghai`，Postgres 指定 `--encoding=UTF8`。
8. **不暴露敏感信息**：compose 文件内不出现明文密码，全部通过 `.env` 引用。

### 8.4 常用命令

```bash
cd deploy

# 首次部署
cp .env.example .env && vim .env          # 改数据库密码、JWT_SECRET
docker compose up -d --build

# 查看状态 / 日志
docker compose ps
docker compose logs -f api

# 版本升级（只重建业务镜像，数据保留）
git pull && docker compose up -d --build api web

# 数据库迁移（单独执行）
docker compose run --rm migrate

# 备份 / 恢复
docker compose exec db pg_dump -U $POSTGRES_USER $POSTGRES_DB > backup_$(date +%F).sql
docker compose exec -T db psql -U $POSTGRES_USER $POSTGRES_DB < backup.sql

# 停止（保留数据）
docker compose down
# 停止并删除数据卷（谨慎）
docker compose down -v
```

### 8.5 环境变量清单（deploy/.env.example）

```
# 通用
TZ=Asia/Shanghai
APP_ENV=prod

# 对外访问
WEB_PORT=80
WEB_API_BASE=/api

# 数据库
POSTGRES_DB=go_admin
POSTGRES_USER=admin
POSTGRES_PASSWORD=please-change-me
DB_HOST=db
DB_PORT=5432

# Redis（启用 profile cache 时生效）
REDIS_ENABLE=false
REDIS_PASSWORD=please-change-me

# 应用
APP_PORT=8080
JWT_SECRET=please-change-me-at-least-32-bytes
JWT_EXPIRE_HOURS=8
CORS_ALLOW_ORIGINS=https://admin.example.com
LOG_LEVEL=info

# 资源限制
API_CPU_LIMIT=1.5
API_MEM_LIMIT=1G
```

### 8.6 安全与运维基线

| 项 | 要求 |
| --- | --- |
| 镜像来源 | 仅使用官方基础镜像，不用 `latest` 标签，锁定小版本 |
| 机密管理 | `.env` 不入版本库；生产密钥通过环境变量或 Docker secret 注入 |
| 端口暴露 | 仅 `web` 端口对外；`api`、`db`、`redis` 均不映射宿主机 |
| HTTPS | 前置一层 Nginx / 云负载均衡或 Traefik 反代到 `web:80` 并负责证书，应用容器内不做 TLS |
| 切换能力 | `/healthz` 健康检查；建议前置层配置失败重试 |
| 可观测 | `docker compose logs` 保留 5 × 50MB；日志按天切割保留 30 天 |
| 备份 | pgdata 每日逻辑备份（pg_dump）+ 卷快照，保留 7 天 |
| 审计 | 生产关闭 Swagger、关闭 CORS 通配 |


---

## 九、交付要求

1. **可运行工程**：前后端各一套完整源码 + `deploy/` 编排目录，执行 `docker compose up -d --build` 一条命令即可全栈启动（含数据库与迁移）。
2. **镜像与编排文件**必须齐全：`go-admin/Dockerfile`、`web-admin/Dockerfile`、`web-admin/nginx.conf`、`deploy/docker-compose.yml`、`deploy/docker-compose.dev.yml`、`deploy/.env.example`。
3. **README.md** 必须包含：环境依赖（仅需 Docker 与 Docker Compose）、首次部署步骤、默认管理员账号（如 `admin / Admin@123`）、容器服务说明与端口、目录结构、升级与备份命令、常见问题（端口占用、迁移失败、容器连不上库）。
4. **接口文档**：Swagger 或 Markdown 版接口清单，覆盖全部接口的入参、出参、错误码。
5. **初始化数据**：迁移脚本内置超管账号、完整菜单树与按钮权限、基础字典，保证首次 `compose up` 后即可用；迁移由独立 `migrate` 容器执行。
6. **代码规范**：
   - 前端 TypeScript 严格模式，无 `any` 滥用；组件、hooks 命名语义化。
   - 后端分层清晰（handler / service / repo），禁止 handler 直连 DB。
   - 错误统一通过 `pkg/response` 输出，禁止散落 `c.JSON`。
7. **验收标准**：
   - 干净机器上 `docker compose up -d --build` 后 5 分钟内可访问前端并登录。
   - `docker compose down` 再 `up` 后数据不丢失（命名卷生效）。
   - 超管登录后可见完整菜单，可完成用户新增、分配角色、分配菜单权限的全链路操作。
   - 新建普通角色并仅授予「用户列表」权限，该角色用户登录后：侧边栏只显示对应菜单，直接调用未授权接口返回 403。
   - Dashboard 四个区块数据正确，切换 7d / 30d 图表刷新正常。
   - 操作日志能自动记录上述所有写操作，且密码字段已脱敏。
   - `docker compose logs api` 可在 5 个 50MB 文件内滚动，不占满磁盘。
8. **二期预留**：在目录与路由层预留模块扩展位（文件管理、定时任务、系统配置），本期不实现。

---

## 十、给实现智能体的执行说明

> 请基于本文档实现一套 Go + shadcn/ui 的后台管理系统，前后端分离，**全栈以 Docker Compose 方式交付**。按第 3 节目录结构组织代码（含 `deploy/` 编排目录与两个 Dockerfile），按第 6 节统一接口规范返回数据，按第 7 节实现 RBAC 权限（后端强制校验为安全边界），完成第 4 节全部 MVP 功能（含 Dashboard 数据大盘），按第 8 节完成镜像构建与编排要求。最终交付可一条命令跑通的工程代码、迁移脚本、README 与接口文档。实现过程中如需取舍，优先保证：登录鉴权链路 → 用户/角色/菜单权限闭环 → Dashboard → 字典与日志。

> （注：部分内容由豆包 AI 生成）