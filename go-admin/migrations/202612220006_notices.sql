-- +goose Up
-- +goose StatementBegin
CREATE TABLE IF NOT EXISTS notices (
  id BIGSERIAL PRIMARY KEY,
  title VARCHAR(120) NOT NULL,
  content TEXT NOT NULL,
  type VARCHAR(20) NOT NULL DEFAULT 'notice',
  level VARCHAR(20) NOT NULL DEFAULT 'normal',
  target_type VARCHAR(16) NOT NULL DEFAULT 'all',
  status SMALLINT NOT NULL DEFAULT 0,
  publisher_id BIGINT NOT NULL DEFAULT 0,
  publisher_name VARCHAR(60) NOT NULL DEFAULT '',
  published_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_notices_status ON notices(status);
CREATE INDEX IF NOT EXISTS idx_notices_published_at ON notices(published_at DESC);
CREATE INDEX IF NOT EXISTS idx_notices_deleted_at ON notices(deleted_at);

CREATE TABLE IF NOT EXISTS notice_departments (
  notice_id BIGINT NOT NULL REFERENCES notices(id) ON DELETE CASCADE,
  dept_id BIGINT NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  PRIMARY KEY (notice_id, dept_id)
);

CREATE INDEX IF NOT EXISTS idx_notice_departments_dept_id ON notice_departments(dept_id);

CREATE TABLE IF NOT EXISTS notice_reads (
  notice_id BIGINT NOT NULL REFERENCES notices(id) ON DELETE CASCADE,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  read_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (notice_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_notice_reads_user_id ON notice_reads(user_id);

INSERT INTO menus (id, parent_id, name, type, path, component, icon, permission_key, sort, hidden, keep_alive, status)
VALUES
  (90, 2, '通知公告', 'menu', '/system/notices', 'pages/notice', 'Bell', 'system:notice:list', 7, FALSE, TRUE, 1),
  (91, 90, '新增公告', 'button', '', '', '', 'system:notice:create', 1, FALSE, FALSE, 1),
  (92, 90, '编辑公告', 'button', '', '', '', 'system:notice:update', 2, FALSE, FALSE, 1),
  (93, 90, '删除公告', 'button', '', '', '', 'system:notice:delete', 3, FALSE, FALSE, 1),
  (94, 90, '发布公告', 'button', '', '', '', 'system:notice:publish', 4, FALSE, FALSE, 1)
ON CONFLICT (id) DO NOTHING;

INSERT INTO role_menus (role_id, menu_id)
SELECT r.id, m.id
FROM roles r
CROSS JOIN (VALUES (90), (91), (92), (93), (94)) AS m(id)
WHERE r.role_code = 'super_admin'
ON CONFLICT DO NOTHING;

INSERT INTO role_menus (role_id, menu_id)
SELECT r.id, m.id
FROM roles r
CROSS JOIN (VALUES (90), (91), (92), (94)) AS m(id)
WHERE r.role_code = 'ops_admin'
ON CONFLICT DO NOTHING;

INSERT INTO role_menus (role_id, menu_id)
SELECT r.id, 90
FROM roles r
WHERE r.role_code = 'auditor'
ON CONFLICT DO NOTHING;

SELECT setval(pg_get_serial_sequence('menus', 'id'), COALESCE((SELECT MAX(id) FROM menus), 1));
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DELETE FROM role_menus WHERE menu_id IN (90, 91, 92, 93, 94);
DELETE FROM menus WHERE id IN (90, 91, 92, 93, 94);
DROP TABLE IF EXISTS notice_reads;
DROP TABLE IF EXISTS notice_departments;
DROP TABLE IF EXISTS notices;
-- +goose StatementEnd
