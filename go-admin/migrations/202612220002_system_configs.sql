-- +goose Up
-- +goose StatementBegin
CREATE TABLE IF NOT EXISTS system_configs (
  id BIGSERIAL PRIMARY KEY,
  config_key VARCHAR(100) NOT NULL UNIQUE,
  config_name VARCHAR(80) NOT NULL,
  config_value TEXT NOT NULL DEFAULT '',
  config_group VARCHAR(32) NOT NULL DEFAULT 'system' CHECK (config_group IN ('site', 'security', 'system')),
  value_type VARCHAR(20) NOT NULL DEFAULT 'string' CHECK (value_type IN ('string', 'number', 'boolean', 'select')),
  is_system BOOLEAN NOT NULL DEFAULT FALSE,
  remark VARCHAR(255) DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_system_configs_group ON system_configs(config_group);

INSERT INTO system_configs (config_key, config_name, config_value, config_group, value_type, is_system, remark) VALUES
  ('sys.site.name', '站点名称', 'go-shadcn-admin', 'site', 'string', TRUE, '展示在登录页、侧边栏顶部与浏览器标签页标题'),
  ('sys.site.subtitle', '站点副标题', '企业通用后台管理平台', 'site', 'string', TRUE, '展示在登录页品牌区域主标题'),
  ('sys.ui.defaultRange', '大盘默认时间跨度', '7d', 'site', 'select', TRUE, '可选 7d（近 7 天）或 30d（近 30 天）'),
  ('sys.security.jwtExpireHours', '令牌有效期（小时）', '8', 'security', 'number', TRUE, '新签发 JWT Access Token 的有效时长（1-168 小时）'),
  ('sys.security.loginMaxAttempts', '登录最大失败次数', '5', 'security', 'number', TRUE, '同一账号 + IP 连续输错密码达到阈值后触发临时锁定'),
  ('sys.security.loginLockMinutes', '登录锁定时长（分钟）', '10', 'security', 'number', TRUE, '触发登录失败锁定后需等待的分钟数'),
  ('sys.security.passwordMinLength', '密码最小长度', '6', 'security', 'number', TRUE, '密码策略最短长度（6-32 位）'),
  ('sys.log.retentionCap', '操作日志保留上限', '2000', 'system', 'number', TRUE, '审计日志保留条数上限（200-10000）')
ON CONFLICT (config_key) DO NOTHING;
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DROP TABLE IF EXISTS system_configs;
-- +goose StatementEnd
