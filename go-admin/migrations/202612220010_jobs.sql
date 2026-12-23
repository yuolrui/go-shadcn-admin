-- +goose Up
-- +goose StatementBegin
CREATE TABLE IF NOT EXISTS jobs (
  id BIGSERIAL PRIMARY KEY,
  job_name VARCHAR(60) NOT NULL,
  job_group VARCHAR(20) NOT NULL DEFAULT 'system' CHECK (job_group IN ('system', 'security', 'audit', 'notify')),
  invoke_target VARCHAR(80) NOT NULL,
  cron_expr VARCHAR(64) NOT NULL,
  status SMALLINT NOT NULL DEFAULT 1,
  remark VARCHAR(200) NOT NULL DEFAULT '',
  run_count BIGINT NOT NULL DEFAULT 0,
  fail_count BIGINT NOT NULL DEFAULT 0,
  last_run_at TIMESTAMPTZ,
  last_run_status VARCHAR(16),
  last_run_message VARCHAR(512) NOT NULL DEFAULT '',
  created_by VARCHAR(50) NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_jobs_group ON jobs(job_group);
CREATE INDEX IF NOT EXISTS idx_jobs_status ON jobs(status);

CREATE TABLE IF NOT EXISTS job_logs (
  id BIGSERIAL PRIMARY KEY,
  job_id BIGINT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  job_name VARCHAR(60) NOT NULL,
  job_group VARCHAR(20) NOT NULL DEFAULT 'system',
  invoke_target VARCHAR(80) NOT NULL,
  trigger_type VARCHAR(16) NOT NULL DEFAULT 'auto' CHECK (trigger_type IN ('auto', 'manual')),
  status VARCHAR(16) NOT NULL DEFAULT 'success' CHECK (status IN ('success', 'failed')),
  message VARCHAR(512) NOT NULL DEFAULT '',
  duration_ms INT NOT NULL DEFAULT 0,
  triggered_by VARCHAR(50) NOT NULL DEFAULT '',
  executed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_job_logs_job_id ON job_logs(job_id);
CREATE INDEX IF NOT EXISTS idx_job_logs_status ON job_logs(status);
CREATE INDEX IF NOT EXISTS idx_job_logs_executed_at ON job_logs(executed_at DESC);

INSERT INTO jobs (id, job_name, job_group, invoke_target, cron_expr, status, remark, run_count, fail_count, last_run_at, last_run_status, last_run_message, created_by)
VALUES
  (1, '过期在线会话清理', 'security', 'session.cleanExpired', '*/30 * * * *', 1, '每 30 分钟扫描并标记已过期的 JWT 在线会话', 48, 0, NOW() - INTERVAL '30 minutes', 'success', '会话清理完成：标记失效 0 条', 'admin'),
  (2, '过期 IP 规则自动停用', 'security', 'ipRule.cleanExpired', '0 * * * *', 1, '每小时停用已超过有效期的 IP 黑/白名单规则', 24, 0, NOW() - INTERVAL '1 hour', 'success', 'IP 规则巡检完成：自动停用过期规则 0 条', 'admin'),
  (3, '审计与登录日志保留裁剪', 'audit', 'log.pruneRetention', '0 3 * * *', 1, '每日凌晨 03:00（UTC）按系统保留上限裁剪历史审计日志', 15, 0, NOW() - INTERVAL '6 hours', 'success', '日志裁剪完成（保留上限 2000）', 'admin'),
  (4, '通知公告阅读率汇总', 'notify', 'notice.statsDigest', '0 9 * * *', 0, '每日汇总已发布公告阅读回执（按需启用）', 5, 0, NOW() - INTERVAL '1 day', 'success', '公告汇总完成', 'admin'),
  (5, '系统核心数据健康巡检', 'system', 'system.healthCheck', '*/15 * * * *', 1, '每 15 分钟巡检用户、角色、部门与菜单状态完整性', 96, 0, NOW() - INTERVAL '15 minutes', 'success', '系统巡检正常', 'admin')
ON CONFLICT (id) DO NOTHING;

SELECT setval(pg_get_serial_sequence('jobs', 'id'), COALESCE((SELECT MAX(id) FROM jobs), 1));

INSERT INTO job_logs (id, job_id, job_name, job_group, invoke_target, trigger_type, status, message, duration_ms, triggered_by, executed_at)
VALUES
  (1, 3, '审计与登录日志保留裁剪', 'audit', 'log.pruneRetention', 'auto', 'success', '日志裁剪完成（保留上限 2000）', 4, 'system:scheduler', NOW() - INTERVAL '6 hours'),
  (2, 2, '过期 IP 规则自动停用', 'security', 'ipRule.cleanExpired', 'auto', 'success', 'IP 规则巡检完成：自动停用过期规则 0 条', 2, 'system:scheduler', NOW() - INTERVAL '1 hour'),
  (3, 1, '过期在线会话清理', 'security', 'session.cleanExpired', 'auto', 'success', '会话清理完成：标记失效 0 条', 2, 'system:scheduler', NOW() - INTERVAL '30 minutes'),
  (4, 5, '系统核心数据健康巡检', 'system', 'system.healthCheck', 'manual', 'success', '系统巡检正常', 3, 'admin', NOW() - INTERVAL '15 minutes')
ON CONFLICT (id) DO NOTHING;

SELECT setval(pg_get_serial_sequence('job_logs', 'id'), COALESCE((SELECT MAX(id) FROM job_logs), 1));

INSERT INTO menus (id, parent_id, name, type, path, component, icon, permission_key, sort, hidden, keep_alive, status)
VALUES
  (130, 2, '定时任务', 'menu', '/system/jobs', 'pages/job', 'Timer', 'system:job:list', 11, FALSE, TRUE, 1),
  (131, 130, '新增任务', 'button', '', '', '', 'system:job:create', 1, FALSE, FALSE, 1),
  (132, 130, '编辑任务', 'button', '', '', '', 'system:job:update', 2, FALSE, FALSE, 1),
  (133, 130, '删除任务', 'button', '', '', '', 'system:job:delete', 3, FALSE, FALSE, 1),
  (134, 130, '执行任务', 'button', '', '', '', 'system:job:run', 4, FALSE, FALSE, 1)
ON CONFLICT (id) DO NOTHING;

INSERT INTO role_menus (role_id, menu_id)
SELECT r.id, m.id
FROM roles r
CROSS JOIN (VALUES (130), (131), (132), (133), (134)) AS m(id)
WHERE r.role_code = 'super_admin'
ON CONFLICT DO NOTHING;

INSERT INTO role_menus (role_id, menu_id)
SELECT r.id, m.id
FROM roles r
CROSS JOIN (VALUES (130), (131), (132), (134)) AS m(id)
WHERE r.role_code = 'ops_admin'
ON CONFLICT DO NOTHING;

INSERT INTO role_menus (role_id, menu_id)
SELECT r.id, 130
FROM roles r
WHERE r.role_code = 'auditor'
ON CONFLICT DO NOTHING;

SELECT setval(pg_get_serial_sequence('menus', 'id'), COALESCE((SELECT MAX(id) FROM menus), 1));
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DELETE FROM role_menus WHERE menu_id IN (130, 131, 132, 133, 134);
DELETE FROM menus WHERE id IN (130, 131, 132, 133, 134);
DROP TABLE IF EXISTS job_logs;
DROP TABLE IF EXISTS jobs;
-- +goose StatementEnd
