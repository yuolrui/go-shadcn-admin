# Docker Compose 部署与运维说明

## 一、环境依赖

- Docker Engine >= 24.0
- Docker Compose v2

## 二、首次部署

```bash
cd deploy
cp .env.example .env
# 修改 POSTGRES_PASSWORD 与 JWT_SECRET（建议 >= 32 字节随机串）
docker compose up -d --build
```

启动完成后访问 `http://localhost`（或 `WEB_PORT` 指定端口）。

## 三、常用运维命令

```bash
# 查看状态 / 日志
docker compose ps
docker compose logs -f api

# 版本升级（保留数据库命名卷）
git pull && docker compose up -d --build api web

# 手动执行迁移
docker compose run --rm migrate

# 数据库备份 / 恢复
docker compose exec db pg_dump -U $POSTGRES_USER $POSTGRES_DB > backup_$(date +%F).sql
docker compose exec -T db psql -U $POSTGRES_USER $POSTGRES_DB < backup.sql

# 停止服务（保留数据）
docker compose down
```

## 四、常见问题

- **端口占用**：修改 `.env` 中的 `WEB_PORT`（例如 `8088`）。
- **迁移失败**：确认 `db` 容器健康状态 `docker compose ps`，查看 `docker compose logs migrate`。
- **容器连不上库**：检查 `.env` 中的 `POSTGRES_PASSWORD` 与 `DB_HOST=db` 是否一致。
