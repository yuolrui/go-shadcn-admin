-- +goose Up
-- +goose StatementBegin
CREATE TABLE IF NOT EXISTS user_sessions (
  jti VARCHAR(64) PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  username VARCHAR(50) NOT NULL DEFAULT '',
  nickname VARCHAR(60) NOT NULL DEFAULT '',
  dept_id BIGINT,
  ip VARCHAR(64) NOT NULL DEFAULT '',
  user_agent VARCHAR(512) NOT NULL DEFAULT '',
  browser VARCHAR(64) NOT NULL DEFAULT '',
  os VARCHAR(64) NOT NULL DEFAULT '',
  login_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_active_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  revoked_by VARCHAR(50) NOT NULL DEFAULT '',
  status VARCHAR(16) NOT NULL DEFAULT 'active'
);

CREATE INDEX IF NOT EXISTS idx_user_sessions_user_id ON user_sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_user_sessions_status ON user_sessions(status);
CREATE INDEX IF NOT EXISTS idx_user_sessions_expires_at ON user_sessions(expires_at);
CREATE INDEX IF NOT EXISTS idx_user_sessions_last_active_at ON user_sessions(last_active_at DESC);

INSERT INTO menus (id, parent_id, name, type, path, component, icon, permission_key, sort, hidden, keep_alive, status)
VALUES
  (100, 2, '在线会话', 'menu', '/system/sessions', 'pages/session', 'MonitorCheck', 'system:session:list', 8, FALSE, TRUE, 1),
  (101, 100, '强退会话', 'button', '', '', '', 'system:session:revoke', 1, FALSE, FALSE, 1)
ON CONFLICT (id) DO NOTHING;

INSERT INTO role_menus (role_id, menu_id)
SELECT r.id, m.id
FROM roles r
CROSS JOIN (VALUES (100), (101)) AS m(id)
WHERE r.role_code IN ('super_admin', 'ops_admin')
ON CONFLICT DO NOTHING;

INSERT INTO role_menus (role_id, menu_id)
SELECT r.id, 100
FROM roles r
WHERE r.role_code = 'auditor'
ON CONFLICT DO NOTHING;

SELECT setval(pg_get_serial_sequence('menus', 'id'), COALESCE((SELECT MAX(id) FROM menus), 1));
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DELETE FROM role_menus WHERE menu_id IN (100, 101);
DELETE FROM menus WHERE id IN (100, 101);
DROP TABLE IF EXISTS user_sessions;
-- +goose StatementEnd
