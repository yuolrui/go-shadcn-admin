-- +goose Up
-- +goose StatementBegin
CREATE TABLE IF NOT EXISTS users (
  id BIGSERIAL PRIMARY KEY,
  username VARCHAR(50) NOT NULL UNIQUE,
  password VARCHAR(255) NOT NULL,
  nickname VARCHAR(60) NOT NULL,
  phone VARCHAR(30) DEFAULT '',
  email VARCHAR(120) DEFAULT '',
  gender VARCHAR(4) DEFAULT '0',
  status SMALLINT NOT NULL DEFAULT 1,
  remark VARCHAR(255) DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ NULL
);
CREATE INDEX IF NOT EXISTS idx_users_username ON users(username);

CREATE TABLE IF NOT EXISTS roles (
  id BIGSERIAL PRIMARY KEY,
  role_name VARCHAR(60) NOT NULL,
  role_code VARCHAR(60) NOT NULL UNIQUE,
  sort INT NOT NULL DEFAULT 1,
  status SMALLINT NOT NULL DEFAULT 1,
  remark VARCHAR(255) DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ NULL
);
CREATE INDEX IF NOT EXISTS idx_roles_code ON roles(role_code);

CREATE TABLE IF NOT EXISTS user_roles (
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_id BIGINT NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, role_id)
);

CREATE TABLE IF NOT EXISTS menus (
  id BIGSERIAL PRIMARY KEY,
  parent_id BIGINT NOT NULL DEFAULT 0,
  name VARCHAR(60) NOT NULL,
  type VARCHAR(20) NOT NULL CHECK (type IN ('directory', 'menu', 'button')),
  path VARCHAR(160) DEFAULT '',
  component VARCHAR(160) DEFAULT '',
  icon VARCHAR(60) DEFAULT '',
  permission_key VARCHAR(100) DEFAULT '',
  sort INT NOT NULL DEFAULT 1,
  hidden BOOLEAN NOT NULL DEFAULT FALSE,
  keep_alive BOOLEAN NOT NULL DEFAULT FALSE,
  status SMALLINT NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_menus_parent_id ON menus(parent_id);

CREATE TABLE IF NOT EXISTS role_menus (
  role_id BIGINT NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  menu_id BIGINT NOT NULL REFERENCES menus(id) ON DELETE CASCADE,
  PRIMARY KEY (role_id, menu_id)
);

CREATE TABLE IF NOT EXISTS dict_types (
  id BIGSERIAL PRIMARY KEY,
  dict_code VARCHAR(80) NOT NULL UNIQUE,
  dict_name VARCHAR(80) NOT NULL,
  status SMALLINT NOT NULL DEFAULT 1,
  remark VARCHAR(255) DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS dict_items (
  id BIGSERIAL PRIMARY KEY,
  dict_code VARCHAR(80) NOT NULL REFERENCES dict_types(dict_code) ON UPDATE CASCADE ON DELETE CASCADE,
  label VARCHAR(80) NOT NULL,
  value VARCHAR(80) NOT NULL,
  sort INT NOT NULL DEFAULT 1,
  status SMALLINT NOT NULL DEFAULT 1,
  tag_style VARCHAR(30) DEFAULT 'default',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS operation_logs (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL DEFAULT 0,
  username VARCHAR(50) NOT NULL DEFAULT '',
  ip VARCHAR(64) NOT NULL DEFAULT '',
  method VARCHAR(16) NOT NULL,
  path VARCHAR(255) NOT NULL,
  params TEXT DEFAULT '{}',
  status_code INT NOT NULL,
  duration_ms INT NOT NULL DEFAULT 0,
  user_agent VARCHAR(512) DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_operation_logs_created_at ON operation_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_operation_logs_user_id ON operation_logs(user_id);

-- Initial RBAC roles
INSERT INTO roles (id, role_name, role_code, sort, status, remark) VALUES
  (1, '超级管理员', 'super_admin', 1, 1, '拥有系统全部权限，不可删除或修改权限'),
  (2, '运维管理员', 'ops_admin', 2, 1, '负责用户账号、字典配置与日常系统运维'),
  (3, '安全审计员', 'auditor', 3, 1, '仅具备数据大盘与操作日志审计查看权限'),
  (4, '用户查看员', 'user_viewer', 4, 1, '仅可访问数据大盘和用户列表')
ON CONFLICT (role_code) DO NOTHING;

-- Initial dictionaries
INSERT INTO dict_types (dict_code, dict_name, status, remark) VALUES
  ('sys_user_status', '用户状态', 1, '用户账号启用或禁用状态'),
  ('sys_common_status', '通用状态', 1, '角色、菜单、字典等通用状态'),
  ('sys_user_gender', '用户性别', 1, '用户性别字典项'),
  ('sys_http_method', '请求方法', 1, '操作日志 HTTP 请求方法'),
  ('sys_menu_type', '菜单类型', 1, '目录、页面菜单、按钮权限')
ON CONFLICT (dict_code) DO NOTHING;

INSERT INTO dict_items (dict_code, label, value, sort, status, tag_style) VALUES
  ('sys_user_status', '启用', '1', 1, 1, 'success'),
  ('sys_user_status', '禁用', '0', 2, 1, 'danger'),
  ('sys_common_status', '正常', '1', 1, 1, 'success'),
  ('sys_common_status', '停用', '0', 2, 1, 'muted'),
  ('sys_user_gender', '男', '1', 1, 1, 'default'),
  ('sys_user_gender', '女', '2', 2, 1, 'default'),
  ('sys_user_gender', '保密', '0', 3, 1, 'muted');
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DROP TABLE IF EXISTS operation_logs;
DROP TABLE IF EXISTS dict_items;
DROP TABLE IF EXISTS dict_types;
DROP TABLE IF EXISTS role_menus;
DROP TABLE IF EXISTS menus;
DROP TABLE IF EXISTS user_roles;
DROP TABLE IF EXISTS roles;
DROP TABLE IF EXISTS users;
-- +goose StatementEnd
