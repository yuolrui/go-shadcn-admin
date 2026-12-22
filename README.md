# go-shadcn-admin

企业级通用后台管理平台，完整实现 RBAC 权限体系（用户 → 角色 → 菜单/按钮权限）、动态菜单渲染、Dashboard 数据大盘、字典管理、只读操作审计日志与 Docker Compose 容器化交付。

## 默认账号（含权限验证）

| 角色 | 用户名 | 密码 | 权限范围 |
| --- | --- | --- | --- |
| 超级管理员 | `admin` | `Admin@123` | 全部菜单与接口权限 |
| 用户查看员 | `operator` | `Operator@123` | 仅数据大盘与用户列表（只读，用于验证 403 与菜单过滤） |
| 安全审计员 | `auditor` | `Auditor@123` | 数据大盘、字典只读、操作日志 |

## 目录结构

```
├── src/                # React + TypeScript + Tailwind + shadcn/ui 前端控制台
├── server/             # 本地预览 Express 后端（完整实现 /api/v1/* 与 RBAC 鉴权）
├── go-admin/           # Go 1.22 + Gin + GORM + goose 迁移脚本与多阶段 Dockerfile
├── web-admin/          # 前端多阶段构建 Dockerfile 与 nginx.conf
├── deploy/             # docker-compose.yml / docker-compose.dev.yml / .env.example
└── docs/API.md         # RESTful 接口清单与错误码规范
```

## 快速启动（在线预览）

```bash
npm install
npm run dev
```

访问 `http://localhost:3000`。

## Docker Compose 部署

详见 `deploy/README.md`：

```bash
cd deploy
cp .env.example .env
docker compose up -d --build
```
