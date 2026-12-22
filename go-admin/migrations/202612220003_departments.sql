-- +goose Up
-- +goose StatementBegin
CREATE TABLE IF NOT EXISTS departments (
  id BIGSERIAL PRIMARY KEY,
  parent_id BIGINT NOT NULL DEFAULT 0,
  dept_name VARCHAR(50) NOT NULL,
  dept_code VARCHAR(40) NOT NULL,
  leader VARCHAR(40) NOT NULL DEFAULT '',
  phone VARCHAR(20) NOT NULL DEFAULT '',
  sort INT NOT NULL DEFAULT 1,
  status SMALLINT NOT NULL DEFAULT 1 CHECK (status IN (0, 1)),
  remark VARCHAR(200) NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ NULL
);

CREATE INDEX IF NOT EXISTS idx_departments_parent_id ON departments(parent_id);
CREATE UNIQUE INDEX IF NOT EXISTS uidx_departments_code_active
  ON departments(dept_code)
  WHERE deleted_at IS NULL;

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS dept_id BIGINT NULL REFERENCES departments(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_users_dept_id ON users(dept_id);

INSERT INTO departments (id, parent_id, dept_name, dept_code, leader, phone, sort, status, remark) VALUES
  (1, 0, '总公司', 'hq', '系统管理员', '13800138000', 1, 1, '集团总部顶级组织节点'),
  (2, 1, '技术研发中心', 'tech', '张伟', '13911223344', 1, 1, '核心平台架构、前端与运维体系'),
  (3, 2, '平台架构组', 'arch', '徐涛', '13366778899', 1, 1, '后端服务、权限中心与数据底座'),
  (4, 2, '前端体验组', 'fe', '黄丽', '13477889900', 2, 1, '中后台设计系统与交互研发'),
  (5, 2, '安全与运维部', 'sec_ops', '周磊', '13622334456', 3, 1, '云基础设施、SRE 与应急响应'),
  (6, 1, '产品运营中心', 'ops', '刘洋', '13755667788', 2, 1, '产品规划、区域运营与增长支持'),
  (7, 6, '客户支持组', 'support', '吴静', '13588990011', 1, 1, '客户工单与一线问题响应'),
  (8, 1, '合规与审计部', 'audit', '陈建国', '13800138002', 3, 1, '安全合规审查与内控审计')
ON CONFLICT (id) DO NOTHING;

SELECT setval(pg_get_serial_sequence('departments', 'id'), COALESCE((SELECT MAX(id) FROM departments), 1));
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DROP INDEX IF EXISTS idx_users_dept_id;
ALTER TABLE users DROP COLUMN IF EXISTS dept_id;
DROP TABLE IF EXISTS departments;
-- +goose StatementEnd
