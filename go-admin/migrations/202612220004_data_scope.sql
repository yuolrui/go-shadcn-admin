-- +goose Up
-- +goose StatementBegin
ALTER TABLE roles
  ADD COLUMN IF NOT EXISTS data_scope VARCHAR(24) NOT NULL DEFAULT 'dept_and_child'
    CHECK (data_scope IN ('all', 'dept_and_child', 'dept', 'self', 'custom'));

CREATE TABLE IF NOT EXISTS role_departments (
  role_id BIGINT NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  dept_id BIGINT NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  PRIMARY KEY (role_id, dept_id)
);
CREATE INDEX IF NOT EXISTS idx_role_departments_dept_id ON role_departments(dept_id);

UPDATE roles SET data_scope = 'all' WHERE role_code IN ('super_admin', 'auditor');
UPDATE roles SET data_scope = 'dept_and_child' WHERE role_code IN ('ops_admin', 'user_viewer');
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DROP TABLE IF EXISTS role_departments;
ALTER TABLE roles DROP COLUMN IF EXISTS data_scope;
-- +goose StatementEnd
