-- +goose Up
-- +goose StatementBegin
CREATE TABLE IF NOT EXISTS ip_rules (
  id BIGSERIAL PRIMARY KEY,
  ip_cidr VARCHAR(64) NOT NULL,
  rule_type VARCHAR(16) NOT NULL CHECK (rule_type IN ('allow', 'deny')),
  status SMALLINT NOT NULL DEFAULT 1,
  expires_at TIMESTAMPTZ,
  hit_count BIGINT NOT NULL DEFAULT 0,
  last_hit_at TIMESTAMPTZ,
  remark VARCHAR(200) NOT NULL DEFAULT '',
  created_by VARCHAR(50) NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ip_rules_rule_type ON ip_rules(rule_type);
CREATE INDEX IF NOT EXISTS idx_ip_rules_status ON ip_rules(status);
CREATE INDEX IF NOT EXISTS idx_ip_rules_expires_at ON ip_rules(expires_at);
CREATE UNIQUE INDEX IF NOT EXISTS uidx_ip_rules_cidr_type ON ip_rules(LOWER(ip_cidr), rule_type);

INSERT INTO ip_rules (id, ip_cidr, rule_type, status, expires_at, hit_count, last_hit_at, remark, created_by)
VALUES
  (1, '10.24.0.0/16', 'allow', 1, NULL, 142, NOW() - INTERVAL '1 hour', '办公内网与堡垒机出口白名单网段', 'admin'),
  (2, '198.51.100.23', 'deny', 1, NULL, 18, NOW() - INTERVAL '30 minutes', '历史暴力破解告警来源 IP，永久封禁', 'admin'),
  (3, '203.0.113.0/24', 'deny', 0, NULL, 3, NOW() - INTERVAL '2 days', '测试环境扫描来源网段（当前已停用）', 'admin')
ON CONFLICT (id) DO NOTHING;

SELECT setval(pg_get_serial_sequence('ip_rules', 'id'), COALESCE((SELECT MAX(id) FROM ip_rules), 1));

INSERT INTO menus (id, parent_id, name, type, path, component, icon, permission_key, sort, hidden, keep_alive, status)
VALUES
  (120, 2, 'IP 访问控制', 'menu', '/system/ip-rules', 'pages/ip-rule', 'ShieldBan', 'system:ip_rule:list', 10, FALSE, FALSE, 1),
  (121, 120, '新增规则', 'button', '', '', '', 'system:ip_rule:create', 1, FALSE, FALSE, 1),
  (122, 120, '编辑规则', 'button', '', '', '', 'system:ip_rule:update', 2, FALSE, FALSE, 1),
  (123, 120, '删除规则', 'button', '', '', '', 'system:ip_rule:delete', 3, FALSE, FALSE, 1)
ON CONFLICT (id) DO NOTHING;

INSERT INTO role_menus (role_id, menu_id)
SELECT r.id, m.id
FROM roles r
CROSS JOIN (VALUES (120), (121), (122), (123)) AS m(id)
WHERE r.role_code = 'super_admin'
ON CONFLICT DO NOTHING;

INSERT INTO role_menus (role_id, menu_id)
SELECT r.id, m.id
FROM roles r
CROSS JOIN (VALUES (120), (121), (122)) AS m(id)
WHERE r.role_code = 'ops_admin'
ON CONFLICT DO NOTHING;

INSERT INTO role_menus (role_id, menu_id)
SELECT r.id, 120
FROM roles r
WHERE r.role_code = 'auditor'
ON CONFLICT DO NOTHING;

SELECT setval(pg_get_serial_sequence('menus', 'id'), COALESCE((SELECT MAX(id) FROM menus), 1));
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DELETE FROM role_menus WHERE menu_id IN (120, 121, 122, 123);
DELETE FROM menus WHERE id IN (120, 121, 122, 123);
DROP TABLE IF EXISTS ip_rules;
-- +goose StatementEnd
