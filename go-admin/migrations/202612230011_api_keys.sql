-- +goose Up
-- +goose StatementBegin
CREATE TABLE IF NOT EXISTS api_keys (
  id BIGSERIAL PRIMARY KEY,
  name VARCHAR(60) NOT NULL,
  key_prefix VARCHAR(32) NOT NULL UNIQUE,
  key_masked VARCHAR(48) NOT NULL,
  key_hash VARCHAR(64) NOT NULL UNIQUE,
  owner_id BIGINT NOT NULL,
  owner_username VARCHAR(50) NOT NULL DEFAULT '',
  scopes_json TEXT NOT NULL DEFAULT '[]',
  allowed_ips_json TEXT NOT NULL DEFAULT '[]',
  status SMALLINT NOT NULL DEFAULT 1,
  expires_at TIMESTAMPTZ,
  usage_count BIGINT NOT NULL DEFAULT 0,
  last_used_at TIMESTAMPTZ,
  last_used_ip VARCHAR(64) NOT NULL DEFAULT '',
  remark VARCHAR(200) NOT NULL DEFAULT '',
  created_by VARCHAR(50) NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_api_keys_owner_id ON api_keys(owner_id);
CREATE INDEX IF NOT EXISTS idx_api_keys_status ON api_keys(status);
CREATE INDEX IF NOT EXISTS idx_api_keys_expires_at ON api_keys(expires_at);

INSERT INTO api_keys (id, name, key_prefix, key_masked, key_hash, owner_id, owner_username, scopes_json, allowed_ips_json, status, expires_at, usage_count, last_used_at, last_used_ip, remark, created_by)
VALUES
  (1, 'SIEM 审计日志采集', 'gsk_demo0001siem', 'gsk_demo0001siem...9f2a', 'ba296775f95fa185a3c014193c581122f9e9ce052a29dac1e9712cfb246a080e', 1, 'admin', '["system:log:list","system:login_log:list","dashboard:view"]', '["10.24.0.0/16"]', 1, NULL, 384, NOW() - INTERVAL '2 hours', '10.24.10.12', '示例只读审计采集密钥（种子占位哈希，请新建或轮换后调用）', 'admin'),
  (2, '旧版 BI 同步任务', 'gsk_demo0002bi01', 'gsk_demo0002bi01...3c7e', '4cb984124657f71b48c8b07e36b0e2e3968cfbeb7a780739fde65acd8aa15d93', 1, 'admin', '["system:user:list","system:dept:list"]', '[]', 0, NOW() - INTERVAL '2 days', 52, NOW() - INTERVAL '3 days', '192.168.10.8', '历史迁移停用密钥示例', 'admin')
ON CONFLICT (id) DO NOTHING;

SELECT setval(pg_get_serial_sequence('api_keys', 'id'), COALESCE((SELECT MAX(id) FROM api_keys), 1));

INSERT INTO menus (id, parent_id, name, type, path, component, icon, permission_key, sort, hidden, keep_alive, status)
VALUES
  (140, 2, 'API 密钥', 'menu', '/system/api-keys', 'pages/api-key', 'KeyRound', 'system:api_key:list', 12, FALSE, TRUE, 1),
  (141, 140, '新增密钥', 'button', '', '', '', 'system:api_key:create', 1, FALSE, FALSE, 1),
  (142, 140, '编辑与轮换', 'button', '', '', '', 'system:api_key:update', 2, FALSE, FALSE, 1),
  (143, 140, '删除密钥', 'button', '', '', '', 'system:api_key:delete', 3, FALSE, FALSE, 1)
ON CONFLICT (id) DO NOTHING;

INSERT INTO role_menus (role_id, menu_id)
SELECT r.id, m.id
FROM roles r
CROSS JOIN (VALUES (140), (141), (142), (143)) AS m(id)
WHERE r.role_code = 'super_admin'
ON CONFLICT DO NOTHING;

INSERT INTO role_menus (role_id, menu_id)
SELECT r.id, m.id
FROM roles r
CROSS JOIN (VALUES (140), (141), (142)) AS m(id)
WHERE r.role_code = 'ops_admin'
ON CONFLICT DO NOTHING;

INSERT INTO role_menus (role_id, menu_id)
SELECT r.id, 140
FROM roles r
WHERE r.role_code = 'auditor'
ON CONFLICT DO NOTHING;

SELECT setval(pg_get_serial_sequence('menus', 'id'), COALESCE((SELECT MAX(id) FROM menus), 1));
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DELETE FROM role_menus WHERE menu_id IN (140, 141, 142, 143);
DELETE FROM menus WHERE id IN (140, 141, 142, 143);
DROP TABLE IF EXISTS api_keys;
-- +goose StatementEnd
