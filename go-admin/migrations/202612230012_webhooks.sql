-- +goose Up
-- +goose StatementBegin
CREATE TABLE IF NOT EXISTS webhooks (
  id BIGSERIAL PRIMARY KEY,
  name VARCHAR(60) NOT NULL,
  url VARCHAR(512) NOT NULL,
  secret_masked VARCHAR(48) NOT NULL,
  secret_enc TEXT NOT NULL DEFAULT '',
  events_json TEXT NOT NULL DEFAULT '[]',
  status SMALLINT NOT NULL DEFAULT 1,
  remark VARCHAR(200) NOT NULL DEFAULT '',
  delivery_count BIGINT NOT NULL DEFAULT 0,
  fail_count BIGINT NOT NULL DEFAULT 0,
  last_delivery_at TIMESTAMPTZ,
  last_delivery_status VARCHAR(16),
  last_status_code INT,
  created_by VARCHAR(50) NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_webhooks_status ON webhooks(status);

CREATE TABLE IF NOT EXISTS webhook_deliveries (
  id BIGSERIAL PRIMARY KEY,
  webhook_id BIGINT NOT NULL,
  webhook_name VARCHAR(60) NOT NULL,
  url VARCHAR(512) NOT NULL,
  event VARCHAR(64) NOT NULL,
  delivery_id VARCHAR(64) NOT NULL,
  trigger_type VARCHAR(16) NOT NULL DEFAULT 'event',
  status VARCHAR(16) NOT NULL DEFAULT 'success',
  status_code INT,
  duration_ms INT NOT NULL DEFAULT 0,
  request_payload TEXT NOT NULL DEFAULT '{}',
  response_snippet VARCHAR(512) NOT NULL DEFAULT '',
  error_message VARCHAR(512) NOT NULL DEFAULT '',
  triggered_by VARCHAR(50) NOT NULL DEFAULT '',
  delivered_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_webhook_id ON webhook_deliveries(webhook_id);
CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_event ON webhook_deliveries(event);
CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_status ON webhook_deliveries(status);
CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_delivered_at ON webhook_deliveries(delivered_at);

INSERT INTO webhooks (id, name, url, secret_masked, secret_enc, events_json, status, remark, delivery_count, fail_count, last_delivery_at, last_delivery_status, last_status_code, created_by)
VALUES
  (1, '安全告警机器人回调', 'https://hooks.example.com/security-events', 'whsec_****...8a1f', '', '["ip_rule.created","api_key.created","api_key.rotated"]', 0, '示例订阅（默认停用且未置入密钥，请在轮换密钥并替换真实 HTTPS 回调地址后启用）', 2, 0, NOW() - INTERVAL '1 hour', 'success', 200, 'admin'),
  (2, '协同平台公告推送', 'https://hooks.example.com/notices', 'whsec_****...3d9c', '', '["notice.published","role.updated"]', 0, '示例订阅（默认停用，可配置飞书/钉钉/自研网关回调地址）', 1, 1, NOW() - INTERVAL '1 day', 'failed', 502, 'admin')
ON CONFLICT (id) DO NOTHING;

SELECT setval(pg_get_serial_sequence('webhooks', 'id'), COALESCE((SELECT MAX(id) FROM webhooks), 1));

INSERT INTO webhook_deliveries (id, webhook_id, webhook_name, url, event, delivery_id, trigger_type, status, status_code, duration_ms, request_payload, response_snippet, error_message, triggered_by, delivered_at)
VALUES
  (1, 1, '安全告警机器人回调', 'https://hooks.example.com/security-events', 'api_key.created', 'demo-deliv-0001', 'event', 'success', 200, 118, '{"event":"api_key.created","data":{"name":"SIEM 审计日志采集"}}', '{"ok":true}', '', 'admin', NOW() - INTERVAL '1 hour'),
  (2, 1, '安全告警机器人回调', 'https://hooks.example.com/security-events', 'webhook.ping', 'demo-deliv-0002', 'test', 'success', 200, 92, '{"event":"webhook.ping","data":{"message":"ping"}}', '{"ok":true}', '', 'admin', NOW() - INTERVAL '2 hours'),
  (3, 2, '协同平台公告推送', 'https://hooks.example.com/notices', 'notice.published', 'demo-deliv-0003', 'event', 'failed', 502, 304, '{"event":"notice.published","data":{"title":"本周五 23:00 例行数据库维护窗口通知"}}', 'Bad Gateway', '目标返回非 2xx 状态码（HTTP 502）', 'admin', NOW() - INTERVAL '1 day')
ON CONFLICT (id) DO NOTHING;

SELECT setval(pg_get_serial_sequence('webhook_deliveries', 'id'), COALESCE((SELECT MAX(id) FROM webhook_deliveries), 1));

INSERT INTO menus (id, parent_id, name, type, path, component, icon, permission_key, sort, hidden, keep_alive, status)
VALUES
  (144, 2, 'Webhook 订阅', 'menu', '/system/webhooks', 'pages/webhook', 'Webhook', 'system:webhook:list', 13, FALSE, TRUE, 1),
  (145, 144, '新增 Webhook', 'button', '', '', '', 'system:webhook:create', 1, FALSE, FALSE, 1),
  (146, 144, '编辑与测试', 'button', '', '', '', 'system:webhook:update', 2, FALSE, FALSE, 1),
  (147, 144, '删除 Webhook', 'button', '', '', '', 'system:webhook:delete', 3, FALSE, FALSE, 1)
ON CONFLICT (id) DO NOTHING;

INSERT INTO role_menus (role_id, menu_id)
SELECT r.id, m.id
FROM roles r
CROSS JOIN (VALUES (144), (145), (146), (147)) AS m(id)
WHERE r.role_code = 'super_admin'
ON CONFLICT DO NOTHING;

INSERT INTO role_menus (role_id, menu_id)
SELECT r.id, m.id
FROM roles r
CROSS JOIN (VALUES (144), (145), (146)) AS m(id)
WHERE r.role_code = 'ops_admin'
ON CONFLICT DO NOTHING;

INSERT INTO role_menus (role_id, menu_id)
SELECT r.id, 144
FROM roles r
WHERE r.role_code = 'auditor'
ON CONFLICT DO NOTHING;

SELECT setval(pg_get_serial_sequence('menus', 'id'), COALESCE((SELECT MAX(id) FROM menus), 1));
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DELETE FROM role_menus WHERE menu_id IN (144, 145, 146, 147);
DELETE FROM menus WHERE id IN (144, 145, 146, 147);
DROP TABLE IF EXISTS webhook_deliveries;
DROP TABLE IF EXISTS webhooks;
-- +goose StatementEnd
