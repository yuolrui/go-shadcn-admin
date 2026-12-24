package database

import (
	"fmt"
	"os"
	"time"

	"go-admin/internal/config"
	"go-admin/internal/model"
	"go-admin/internal/service"
	"go-admin/pkg/hash"

	"go.uber.org/zap"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"gorm.io/gorm/logger"
)

func Connect(cfg *config.Config, log *zap.Logger) (*gorm.DB, error) {
	gormLogLevel := logger.Warn
	if cfg.GinMode == "debug" {
		gormLogLevel = logger.Info
	}
	db, err := gorm.Open(postgres.Open(cfg.DSN()), &gorm.Config{
		Logger: logger.Default.LogMode(gormLogLevel),
	})
	if err != nil {
		return nil, fmt.Errorf("connect postgres: %w", err)
	}
	sqlDB, err := db.DB()
	if err != nil {
		return nil, fmt.Errorf("get sql db: %w", err)
	}
	sqlDB.SetMaxIdleConns(10)
	sqlDB.SetMaxOpenConns(50)
	sqlDB.SetConnMaxLifetime(time.Hour)

	if err := db.AutoMigrate(
		&model.Department{},
		&model.User{},
		&model.Role{},
		&model.UserRole{},
		&model.RoleDepartment{},
		&model.Menu{},
		&model.RoleMenu{},
		&model.DictType{},
		&model.DictItem{},
		&model.SystemConfig{},
		&model.OperationLog{},
		&model.Notice{},
		&model.NoticeDepartment{},
		&model.NoticeRead{},
		&model.UserSession{},
		&model.LoginLog{},
		&model.IpRule{},
		&model.ScheduledJob{},
		&model.JobLog{},
		&model.ApiKey{},
		&model.Webhook{},
		&model.WebhookDelivery{},
	); err != nil {
		return nil, fmt.Errorf("auto migrate: %w", err)
	}

	if cfg.AutoSeed {
		if err := seedIfEmpty(db, log); err != nil {
			return nil, fmt.Errorf("seed database: %w", err)
		}
	}
	return db, nil
}

func seedIfEmpty(db *gorm.DB, log *zap.Logger) error {
	var deptCount int64
	db.Model(&model.Department{}).Count(&deptCount)
	if deptCount == 0 {
		depts := []model.Department{
			{ID: 1, ParentID: 0, DeptName: "总公司", DeptCode: "hq", Leader: "系统管理员", Phone: "13800138000", Sort: 1, Status: 1, Remark: "集团总部顶级组织节点"},
			{ID: 2, ParentID: 1, DeptName: "技术研发中心", DeptCode: "tech", Leader: "张伟", Phone: "13911223344", Sort: 1, Status: 1, Remark: "核心平台架构、前端与运维体系"},
			{ID: 3, ParentID: 2, DeptName: "平台架构组", DeptCode: "arch", Leader: "徐涛", Phone: "13366778899", Sort: 1, Status: 1, Remark: "后端服务、权限中心与数据底座"},
			{ID: 4, ParentID: 2, DeptName: "前端体验组", DeptCode: "fe", Leader: "黄丽", Phone: "13477889900", Sort: 2, Status: 1, Remark: "中后台设计系统与交互研发"},
			{ID: 5, ParentID: 2, DeptName: "安全与运维部", DeptCode: "sec_ops", Leader: "周磊", Phone: "13622334456", Sort: 3, Status: 1, Remark: "云基础设施、SRE 与应急响应"},
			{ID: 6, ParentID: 1, DeptName: "产品运营中心", DeptCode: "ops", Leader: "刘洋", Phone: "13755667788", Sort: 2, Status: 1, Remark: "产品规划、区域运营与增长支持"},
			{ID: 7, ParentID: 6, DeptName: "客户支持组", DeptCode: "support", Leader: "吴静", Phone: "13588990011", Sort: 1, Status: 1, Remark: "客户工单与一线问题响应"},
			{ID: 8, ParentID: 1, DeptName: "合规与审计部", DeptCode: "audit", Leader: "陈建国", Phone: "13800138002", Sort: 3, Status: 1, Remark: "安全合规审查与内控审计"},
		}
		if err := db.Clauses(clause.OnConflict{DoNothing: true}).Create(&depts).Error; err != nil {
			return err
		}
		syncSeq(db, "departments")
	}

	var roleCount int64
	db.Model(&model.Role{}).Count(&roleCount)
	if roleCount == 0 {
		roles := []model.Role{
			{ID: 1, RoleName: "超级管理员", RoleCode: "super_admin", Sort: 1, Status: 1, DataScope: model.ScopeAll, Remark: "拥有系统全部权限，不可删除或修改权限"},
			{ID: 2, RoleName: "运维管理员", RoleCode: "ops_admin", Sort: 2, Status: 1, DataScope: model.ScopeDeptAndChild, Remark: "负责用户账号、字典配置与日常系统运维"},
			{ID: 3, RoleName: "安全审计员", RoleCode: "auditor", Sort: 3, Status: 1, DataScope: model.ScopeAll, Remark: "仅具备数据大盘与操作日志审计查看权限"},
			{ID: 4, RoleName: "用户查看员", RoleCode: "user_viewer", Sort: 4, Status: 1, DataScope: model.ScopeDeptAndChild, Remark: "仅可访问数据大盘和本部门及下级用户列表"},
		}
		if err := db.Clauses(clause.OnConflict{DoNothing: true}).Create(&roles).Error; err != nil {
			return err
		}
		syncSeq(db, "roles")
	}

	var menuCount int64
	db.Model(&model.Menu{}).Count(&menuCount)
	if menuCount == 0 {
		menus := []model.Menu{
			{ID: 1, ParentID: 0, Name: "数据大盘", Type: "menu", Path: "/dashboard", Component: "pages/dashboard", Icon: "LayoutDashboard", PermissionKey: "dashboard:view", Sort: 1, Status: 1, KeepAlive: true},
			{ID: 2, ParentID: 0, Name: "系统管理", Type: "directory", Path: "/system", Component: "Layout", Icon: "Settings", PermissionKey: "system:directory", Sort: 2, Status: 1},
			{ID: 10, ParentID: 2, Name: "用户管理", Type: "menu", Path: "/system/users", Component: "pages/user", Icon: "Users", PermissionKey: "system:user:list", Sort: 1, Status: 1, KeepAlive: true},
			{ID: 11, ParentID: 10, Name: "新增用户", Type: "button", PermissionKey: "system:user:create", Sort: 1, Status: 1},
			{ID: 12, ParentID: 10, Name: "编辑用户", Type: "button", PermissionKey: "system:user:update", Sort: 2, Status: 1},
			{ID: 13, ParentID: 10, Name: "删除用户", Type: "button", PermissionKey: "system:user:delete", Sort: 3, Status: 1},
			{ID: 14, ParentID: 10, Name: "启停用户", Type: "button", PermissionKey: "system:user:status", Sort: 4, Status: 1},
			{ID: 15, ParentID: 10, Name: "分配角色", Type: "button", PermissionKey: "system:user:assign_role", Sort: 5, Status: 1},
			{ID: 16, ParentID: 10, Name: "重置密码", Type: "button", PermissionKey: "system:user:reset_password", Sort: 6, Status: 1},
			{ID: 17, ParentID: 10, Name: "导出用户", Type: "button", PermissionKey: "system:user:export", Sort: 7, Status: 1},
			{ID: 20, ParentID: 2, Name: "角色管理", Type: "menu", Path: "/system/roles", Component: "pages/role", Icon: "ShieldCheck", PermissionKey: "system:role:list", Sort: 2, Status: 1, KeepAlive: true},
			{ID: 21, ParentID: 20, Name: "新增角色", Type: "button", PermissionKey: "system:role:create", Sort: 1, Status: 1},
			{ID: 22, ParentID: 20, Name: "编辑角色", Type: "button", PermissionKey: "system:role:update", Sort: 2, Status: 1},
			{ID: 23, ParentID: 20, Name: "删除角色", Type: "button", PermissionKey: "system:role:delete", Sort: 3, Status: 1},
			{ID: 24, ParentID: 20, Name: "分配权限", Type: "button", PermissionKey: "system:role:assign_menu", Sort: 4, Status: 1},
			{ID: 25, ParentID: 20, Name: "数据权限", Type: "button", PermissionKey: "system:role:data_scope", Sort: 5, Status: 1},
			{ID: 30, ParentID: 2, Name: "菜单管理", Type: "menu", Path: "/system/menus", Component: "pages/menu", Icon: "GitFork", PermissionKey: "system:menu:list", Sort: 3, Status: 1, KeepAlive: true},
			{ID: 31, ParentID: 30, Name: "新增菜单", Type: "button", PermissionKey: "system:menu:create", Sort: 1, Status: 1},
			{ID: 32, ParentID: 30, Name: "编辑菜单", Type: "button", PermissionKey: "system:menu:update", Sort: 2, Status: 1},
			{ID: 33, ParentID: 30, Name: "删除菜单", Type: "button", PermissionKey: "system:menu:delete", Sort: 3, Status: 1},
			{ID: 40, ParentID: 2, Name: "字典管理", Type: "menu", Path: "/system/dicts", Component: "pages/dict", Icon: "BookMarked", PermissionKey: "system:dict:list", Sort: 4, Status: 1, KeepAlive: true},
			{ID: 41, ParentID: 40, Name: "新增字典", Type: "button", PermissionKey: "system:dict:create", Sort: 1, Status: 1},
			{ID: 42, ParentID: 40, Name: "编辑字典", Type: "button", PermissionKey: "system:dict:update", Sort: 2, Status: 1},
			{ID: 43, ParentID: 40, Name: "删除字典", Type: "button", PermissionKey: "system:dict:delete", Sort: 3, Status: 1},
			{ID: 50, ParentID: 2, Name: "操作日志", Type: "menu", Path: "/system/logs", Component: "pages/log", Icon: "ScrollText", PermissionKey: "system:log:list", Sort: 5, Status: 1},
			{ID: 51, ParentID: 50, Name: "导出日志", Type: "button", PermissionKey: "system:log:export", Sort: 1, Status: 1},
			{ID: 60, ParentID: 0, Name: "个人中心", Type: "menu", Path: "/profile", Component: "pages/profile", Icon: "UserCircle", PermissionKey: "profile:view", Sort: 99, Hidden: true, Status: 1},
			{ID: 70, ParentID: 2, Name: "系统配置", Type: "menu", Path: "/system/configs", Component: "pages/config", Icon: "SlidersHorizontal", PermissionKey: "system:config:list", Sort: 6, Status: 1, KeepAlive: true},
			{ID: 71, ParentID: 70, Name: "新增配置", Type: "button", PermissionKey: "system:config:create", Sort: 1, Status: 1},
			{ID: 72, ParentID: 70, Name: "修改配置", Type: "button", PermissionKey: "system:config:update", Sort: 2, Status: 1},
			{ID: 73, ParentID: 70, Name: "删除配置", Type: "button", PermissionKey: "system:config:delete", Sort: 3, Status: 1},
			{ID: 80, ParentID: 2, Name: "部门管理", Type: "menu", Path: "/system/depts", Component: "pages/dept", Icon: "Building2", PermissionKey: "system:dept:list", Sort: 1, Status: 1, KeepAlive: true},
			{ID: 81, ParentID: 80, Name: "新增部门", Type: "button", PermissionKey: "system:dept:create", Sort: 1, Status: 1},
			{ID: 82, ParentID: 80, Name: "编辑部门", Type: "button", PermissionKey: "system:dept:update", Sort: 2, Status: 1},
			{ID: 83, ParentID: 80, Name: "删除部门", Type: "button", PermissionKey: "system:dept:delete", Sort: 3, Status: 1},
			{ID: 90, ParentID: 2, Name: "通知公告", Type: "menu", Path: "/system/notices", Component: "pages/notice", Icon: "Bell", PermissionKey: "system:notice:list", Sort: 7, Status: 1, KeepAlive: true},
			{ID: 91, ParentID: 90, Name: "新增公告", Type: "button", PermissionKey: "system:notice:create", Sort: 1, Status: 1},
			{ID: 92, ParentID: 90, Name: "编辑公告", Type: "button", PermissionKey: "system:notice:update", Sort: 2, Status: 1},
			{ID: 93, ParentID: 90, Name: "删除公告", Type: "button", PermissionKey: "system:notice:delete", Sort: 3, Status: 1},
			{ID: 94, ParentID: 90, Name: "发布公告", Type: "button", PermissionKey: "system:notice:publish", Sort: 4, Status: 1},
			{ID: 100, ParentID: 2, Name: "在线会话", Type: "menu", Path: "/system/sessions", Component: "pages/session", Icon: "MonitorCheck", PermissionKey: "system:session:list", Sort: 8, Status: 1, KeepAlive: true},
			{ID: 101, ParentID: 100, Name: "强退会话", Type: "button", PermissionKey: "system:session:revoke", Sort: 1, Status: 1},
			{ID: 110, ParentID: 2, Name: "登录日志", Type: "menu", Path: "/system/login-logs", Component: "pages/login-log", Icon: "ShieldAlert", PermissionKey: "system:login_log:list", Sort: 9, Status: 1},
			{ID: 111, ParentID: 110, Name: "导出登录日志", Type: "button", PermissionKey: "system:login_log:export", Sort: 1, Status: 1},
			{ID: 120, ParentID: 2, Name: "IP 访问控制", Type: "menu", Path: "/system/ip-rules", Component: "pages/ip-rule", Icon: "ShieldBan", PermissionKey: "system:ip_rule:list", Sort: 10, Status: 1},
			{ID: 121, ParentID: 120, Name: "新增规则", Type: "button", PermissionKey: "system:ip_rule:create", Sort: 1, Status: 1},
			{ID: 122, ParentID: 120, Name: "编辑规则", Type: "button", PermissionKey: "system:ip_rule:update", Sort: 2, Status: 1},
			{ID: 123, ParentID: 120, Name: "删除规则", Type: "button", PermissionKey: "system:ip_rule:delete", Sort: 3, Status: 1},
			{ID: 130, ParentID: 2, Name: "定时任务", Type: "menu", Path: "/system/jobs", Component: "pages/job", Icon: "Timer", PermissionKey: "system:job:list", Sort: 11, Status: 1, KeepAlive: true},
			{ID: 131, ParentID: 130, Name: "新增任务", Type: "button", PermissionKey: "system:job:create", Sort: 1, Status: 1},
			{ID: 132, ParentID: 130, Name: "编辑任务", Type: "button", PermissionKey: "system:job:update", Sort: 2, Status: 1},
			{ID: 133, ParentID: 130, Name: "删除任务", Type: "button", PermissionKey: "system:job:delete", Sort: 3, Status: 1},
			{ID: 134, ParentID: 130, Name: "执行任务", Type: "button", PermissionKey: "system:job:run", Sort: 4, Status: 1},
			{ID: 140, ParentID: 2, Name: "API 密钥", Type: "menu", Path: "/system/api-keys", Component: "pages/api-key", Icon: "KeyRound", PermissionKey: "system:api_key:list", Sort: 12, Status: 1, KeepAlive: true},
			{ID: 141, ParentID: 140, Name: "新增密钥", Type: "button", PermissionKey: "system:api_key:create", Sort: 1, Status: 1},
			{ID: 142, ParentID: 140, Name: "编辑与轮换", Type: "button", PermissionKey: "system:api_key:update", Sort: 2, Status: 1},
			{ID: 143, ParentID: 140, Name: "删除密钥", Type: "button", PermissionKey: "system:api_key:delete", Sort: 3, Status: 1},
			{ID: 144, ParentID: 2, Name: "Webhook 订阅", Type: "menu", Path: "/system/webhooks", Component: "pages/webhook", Icon: "Webhook", PermissionKey: "system:webhook:list", Sort: 13, Status: 1, KeepAlive: true},
			{ID: 145, ParentID: 144, Name: "新增 Webhook", Type: "button", PermissionKey: "system:webhook:create", Sort: 1, Status: 1},
			{ID: 146, ParentID: 144, Name: "编辑与测试", Type: "button", PermissionKey: "system:webhook:update", Sort: 2, Status: 1},
			{ID: 147, ParentID: 144, Name: "删除 Webhook", Type: "button", PermissionKey: "system:webhook:delete", Sort: 3, Status: 1},
		}
		if err := db.Clauses(clause.OnConflict{DoNothing: true}).Create(&menus).Error; err != nil {
			return err
		}
		syncSeq(db, "menus")

		var roleMenus []model.RoleMenu
		for _, m := range menus {
			roleMenus = append(roleMenus, model.RoleMenu{RoleID: 1, MenuID: m.ID})
		}
		for _, mid := range []int64{1, 2, 10, 11, 12, 14, 15, 16, 17, 40, 41, 42, 43, 50, 60, 70, 72, 80, 81, 82, 90, 91, 92, 94, 100, 101, 110, 120, 121, 122, 130, 131, 132, 134, 140, 141, 142, 144, 145, 146} {
			roleMenus = append(roleMenus, model.RoleMenu{RoleID: 2, MenuID: mid})
		}
		for _, mid := range []int64{1, 2, 40, 50, 51, 60, 90, 100, 110, 111, 120, 130, 140, 144} {
			roleMenus = append(roleMenus, model.RoleMenu{RoleID: 3, MenuID: mid})
		}
		for _, mid := range []int64{1, 2, 10, 60} {
			roleMenus = append(roleMenus, model.RoleMenu{RoleID: 4, MenuID: mid})
		}
		if err := db.Clauses(clause.OnConflict{DoNothing: true}).Create(&roleMenus).Error; err != nil {
			return err
		}
	}

	var cfgCount int64
	db.Model(&model.SystemConfig{}).Count(&cfgCount)
	if cfgCount == 0 {
		configs := []model.SystemConfig{
			{ConfigKey: "sys.site.name", ConfigName: "站点名称", ConfigValue: "go-shadcn-admin", Group: "site", ValueType: "string", IsSystem: true, Remark: "展示在登录页、侧边栏顶部与浏览器标签页标题"},
			{ConfigKey: "sys.site.subtitle", ConfigName: "站点副标题", ConfigValue: "企业通用后台管理平台", Group: "site", ValueType: "string", IsSystem: true, Remark: "展示在登录页品牌区域主标题"},
			{ConfigKey: "sys.ui.defaultRange", ConfigName: "大盘默认时间跨度", ConfigValue: "7d", Group: "site", ValueType: "select", IsSystem: true, Remark: "可选 7d（近 7 天）或 30d（近 30 天）"},
			{ConfigKey: "sys.security.jwtExpireHours", ConfigName: "令牌有效期（小时）", ConfigValue: "8", Group: "security", ValueType: "number", IsSystem: true, Remark: "新签发 JWT Access Token 的有效时长（1-168 小时）"},
			{ConfigKey: "sys.security.loginMaxAttempts", ConfigName: "登录最大失败次数", ConfigValue: "5", Group: "security", ValueType: "number", IsSystem: true, Remark: "同一账号 + IP 连续输错密码达到阈值后触发临时锁定"},
			{ConfigKey: "sys.security.loginLockMinutes", ConfigName: "登录锁定时长（分钟）", ConfigValue: "10", Group: "security", ValueType: "number", IsSystem: true, Remark: "触发登录失败锁定后需等待的分钟数"},
			{ConfigKey: "sys.security.passwordMinLength", ConfigName: "密码最小长度", ConfigValue: "6", Group: "security", ValueType: "number", IsSystem: true, Remark: "密码策略最短长度（6-32 位）"},
			{ConfigKey: "sys.log.retentionCap", ConfigName: "操作日志保留上限", ConfigValue: "2000", Group: "system", ValueType: "number", IsSystem: true, Remark: "审计日志保留条数上限（200-10000）"},
		}
		if err := db.Clauses(clause.OnConflict{DoNothing: true}).Create(&configs).Error; err != nil {
			return err
		}
	}

	var userCount int64
	db.Model(&model.User{}).Count(&userCount)
	if userCount == 0 {
		adminPass := os.Getenv("SEED_ADMIN_PASSWORD")
		if adminPass == "" {
			adminPass = "Admin@123"
			log.Warn("SEED_ADMIN_PASSWORD not set; seeded default admin password should be changed immediately after first login")
		}
		hashed, err := hash.HashPassword(adminPass)
		if err != nil {
			return err
		}
		hq := int64(1)
		admin := model.User{
			ID:       1,
			Username: "admin",
			Password: hashed,
			Nickname: "系统管理员",
			Phone:    "13800138000",
			Email:    "admin@corp.example",
			Gender:   "1",
			Status:   1,
			DeptID:   &hq,
			Remark:   "默认超级管理员账号",
		}
		if err := db.Clauses(clause.OnConflict{DoNothing: true}).Create(&admin).Error; err != nil {
			return err
		}
		_ = db.Clauses(clause.OnConflict{DoNothing: true}).Create(&model.UserRole{UserID: 1, RoleID: 1}).Error
		syncSeq(db, "users")
	}

	var noticeCount int64
	db.Model(&model.Notice{}).Count(&noticeCount)
	if noticeCount == 0 {
		now := time.Now().UTC()
		t1 := now.AddDate(0, 0, -2)
		t2 := now.AddDate(0, 0, -1)
		notices := []model.Notice{
			{
				ID:            1,
				Title:         "平台已完成组织部门树与数据权限升级",
				Content:       "各位同事好：\n\n后台管理平台现已上线组织部门树与角色数据权限（all / dept_and_child / dept / self / custom）能力。各角色默认遵循最小权限原则，如需调整请由超级管理员在「角色管理 → 数据权限」中配置并留痕审计。",
				Type:          "announcement",
				Level:         "important",
				TargetType:    "all",
				Status:        1,
				PublisherID:   1,
				PublisherName: "系统管理员",
				PublishedAt:   &t1,
			},
			{
				ID:            2,
				Title:         "本周五 23:00 例行数据库维护窗口通知",
				Content:       "技术研发中心计划于本周五 23:00–23:30 执行 PostgreSQL 索引优化与快照校验。期间后台写操作可能出现短暂延迟，请运维与客户支持团队提前安排业务操作窗口。",
				Type:          "alert",
				Level:         "urgent",
				TargetType:    "dept",
				Status:        1,
				PublisherID:   1,
				PublisherName: "系统管理员",
				PublishedAt:   &t2,
			},
			{
				ID:            3,
				Title:         "季度账号安全合规与弱口令复查提醒",
				Content:       "根据安全合规要求，请各部门负责人在本月底前核查本部门成员账号启用状态，及时冻结离职或外包到期账号，并确认密码长度不低于系统安全策略要求。",
				Type:          "notice",
				Level:         "normal",
				TargetType:    "all",
				Status:        1,
				PublisherID:   1,
				PublisherName: "系统管理员",
				PublishedAt:   &now,
			},
		}
		if err := db.Clauses(clause.OnConflict{DoNothing: true}).Create(&notices).Error; err != nil {
			return err
		}
		_ = db.Clauses(clause.OnConflict{DoNothing: true}).Create(&[]model.NoticeDepartment{
			{NoticeID: 2, DeptID: 2},
			{NoticeID: 2, DeptID: 6},
		}).Error
		syncSeq(db, "notices")
	}

	var ipRuleCount int64
	db.Model(&model.IpRule{}).Count(&ipRuleCount)
	if ipRuleCount == 0 {
		now := time.Now().UTC()
		h1 := now.Add(-1 * time.Hour)
		m30 := now.Add(-30 * time.Minute)
		d2 := now.AddDate(0, 0, -2)
		ipRules := []model.IpRule{
			{ID: 1, IpCidr: "10.24.0.0/16", RuleType: "allow", Status: 1, HitCount: 142, LastHitAt: &h1, Remark: "办公内网与堡垒机出口白名单网段", CreatedBy: "admin"},
			{ID: 2, IpCidr: "198.51.100.23", RuleType: "deny", Status: 1, HitCount: 18, LastHitAt: &m30, Remark: "历史暴力破解告警来源 IP，永久封禁", CreatedBy: "admin"},
			{ID: 3, IpCidr: "203.0.113.0/24", RuleType: "deny", Status: 0, HitCount: 3, LastHitAt: &d2, Remark: "测试环境扫描来源网段（当前已停用）", CreatedBy: "admin"},
		}
		if err := db.Clauses(clause.OnConflict{DoNothing: true}).Create(&ipRules).Error; err != nil {
			return err
		}
		syncSeq(db, "ip_rules")
	}

	var jobCount int64
	db.Model(&model.ScheduledJob{}).Count(&jobCount)
	if jobCount == 0 {
		now := time.Now().UTC()
		okStatus := "success"
		m15 := now.Add(-15 * time.Minute)
		m30 := now.Add(-30 * time.Minute)
		h1 := now.Add(-1 * time.Hour)
		h6 := now.Add(-6 * time.Hour)
		d1 := now.AddDate(0, 0, -1)
		jobs := []model.ScheduledJob{
			{ID: 1, JobName: "过期在线会话清理", JobGroup: "security", InvokeTarget: "session.cleanExpired", CronExpr: "*/30 * * * *", Status: 1, Remark: "每 30 分钟扫描并标记已过期的 JWT 在线会话", RunCount: 48, LastRunAt: &m30, LastRunStatus: &okStatus, LastRunMessage: "会话清理完成：标记失效 0 条", CreatedBy: "admin"},
			{ID: 2, JobName: "过期 IP 规则自动停用", JobGroup: "security", InvokeTarget: "ipRule.cleanExpired", CronExpr: "0 * * * *", Status: 1, Remark: "每小时停用已超过有效期的 IP 黑/白名单规则", RunCount: 24, LastRunAt: &h1, LastRunStatus: &okStatus, LastRunMessage: "IP 规则巡检完成：自动停用过期规则 0 条", CreatedBy: "admin"},
			{ID: 3, JobName: "审计与登录日志保留裁剪", JobGroup: "audit", InvokeTarget: "log.pruneRetention", CronExpr: "0 3 * * *", Status: 1, Remark: "每日凌晨 03:00（UTC）按系统保留上限裁剪历史审计日志", RunCount: 15, LastRunAt: &h6, LastRunStatus: &okStatus, LastRunMessage: "日志裁剪完成（保留上限 2000）", CreatedBy: "admin"},
			{ID: 4, JobName: "通知公告阅读率汇总", JobGroup: "notify", InvokeTarget: "notice.statsDigest", CronExpr: "0 9 * * *", Status: 0, Remark: "每日汇总已发布公告阅读回执（按需启用）", RunCount: 5, LastRunAt: &d1, LastRunStatus: &okStatus, LastRunMessage: "公告汇总完成", CreatedBy: "admin"},
			{ID: 5, JobName: "系统核心数据健康巡检", JobGroup: "system", InvokeTarget: "system.healthCheck", CronExpr: "*/15 * * * *", Status: 1, Remark: "每 15 分钟巡检用户、角色、部门与菜单状态完整性", RunCount: 96, LastRunAt: &m15, LastRunStatus: &okStatus, LastRunMessage: "系统巡检正常", CreatedBy: "admin"},
		}
		if err := db.Clauses(clause.OnConflict{DoNothing: true}).Create(&jobs).Error; err != nil {
			return err
		}
		syncSeq(db, "jobs")

		jobLogs := []model.JobLog{
			{ID: 1, JobID: 3, JobName: "审计与登录日志保留裁剪", JobGroup: "audit", InvokeTarget: "log.pruneRetention", TriggerType: "auto", Status: "success", Message: "日志裁剪完成（保留上限 2000）", DurationMs: 4, TriggeredBy: "system:scheduler", ExecutedAt: h6},
			{ID: 2, JobID: 2, JobName: "过期 IP 规则自动停用", JobGroup: "security", InvokeTarget: "ipRule.cleanExpired", TriggerType: "auto", Status: "success", Message: "IP 规则巡检完成：自动停用过期规则 0 条", DurationMs: 2, TriggeredBy: "system:scheduler", ExecutedAt: h1},
			{ID: 3, JobID: 1, JobName: "过期在线会话清理", JobGroup: "security", InvokeTarget: "session.cleanExpired", TriggerType: "auto", Status: "success", Message: "会话清理完成：标记失效 0 条", DurationMs: 2, TriggeredBy: "system:scheduler", ExecutedAt: m30},
			{ID: 4, JobID: 5, JobName: "系统核心数据健康巡检", JobGroup: "system", InvokeTarget: "system.healthCheck", TriggerType: "manual", Status: "success", Message: "系统巡检正常", DurationMs: 3, TriggeredBy: "admin", ExecutedAt: m15},
		}
		if err := db.Clauses(clause.OnConflict{DoNothing: true}).Create(&jobLogs).Error; err != nil {
			return err
		}
		syncSeq(db, "job_logs")
	}

	var apiKeyCount int64
	db.Model(&model.ApiKey{}).Count(&apiKeyCount)
	if apiKeyCount == 0 {
		now := time.Now().UTC()
		h2 := now.Add(-2 * time.Hour)
		d2 := now.AddDate(0, 0, -2)
		d3 := now.AddDate(0, 0, -3)
		apiKeys := []model.ApiKey{
			{ID: 1, Name: "SIEM 审计日志采集", KeyPrefix: "gsk_demo0001siem", KeyMasked: "gsk_demo0001siem...9f2a", KeyHash: service.HashAPIKey("placeholder-non-usable-seed-siem-key"), OwnerID: 1, OwnerUsername: "admin", ScopesJSON: `["system:log:list","system:login_log:list","dashboard:view"]`, AllowedIPsJSON: `["10.24.0.0/16"]`, Status: 1, UsageCount: 384, LastUsedAt: &h2, LastUsedIP: "10.24.10.12", Remark: "示例只读审计采集密钥（种子占位哈希，请新建或轮换后调用）", CreatedBy: "admin"},
			{ID: 2, Name: "旧版 BI 同步任务", KeyPrefix: "gsk_demo0002bi01", KeyMasked: "gsk_demo0002bi01...3c7e", KeyHash: service.HashAPIKey("placeholder-non-usable-seed-bi-key"), OwnerID: 1, OwnerUsername: "admin", ScopesJSON: `["system:user:list","system:dept:list"]`, AllowedIPsJSON: `[]`, Status: 0, ExpiresAt: &d2, UsageCount: 52, LastUsedAt: &d3, LastUsedIP: "192.168.10.8", Remark: "历史迁移停用密钥示例", CreatedBy: "admin"},
		}
		if err := db.Clauses(clause.OnConflict{DoNothing: true}).Create(&apiKeys).Error; err != nil {
			return err
		}
		syncSeq(db, "api_keys")
	}

	var webhookCount int64
	db.Model(&model.Webhook{}).Count(&webhookCount)
	if webhookCount == 0 {
		now := time.Now().UTC()
		h1 := now.Add(-1 * time.Hour)
		h2 := now.Add(-2 * time.Hour)
		d1 := now.AddDate(0, 0, -1)
		okSt := "success"
		failSt := "failed"
		code200 := 200
		code502 := 502
		webhooks := []model.Webhook{
			{ID: 1, Name: "安全告警机器人回调", URL: "https://hooks.example.com/security-events", SecretMasked: "whsec_****...8a1f", SecretEnc: "", EventsJSON: `["ip_rule.created","api_key.created","api_key.rotated"]`, Status: 0, Remark: "示例订阅（默认停用且未置入密钥，请在轮换密钥并替换真实 HTTPS 回调地址后启用）", DeliveryCount: 2, FailCount: 0, LastDeliveryAt: &h1, LastDeliveryStatus: &okSt, LastStatusCode: &code200, CreatedBy: "admin"},
			{ID: 2, Name: "协同平台公告推送", URL: "https://hooks.example.com/notices", SecretMasked: "whsec_****...3d9c", SecretEnc: "", EventsJSON: `["notice.published","role.updated"]`, Status: 0, Remark: "示例订阅（默认停用，可配置飞书/钉钉/自研网关回调地址）", DeliveryCount: 1, FailCount: 1, LastDeliveryAt: &d1, LastDeliveryStatus: &failSt, LastStatusCode: &code502, CreatedBy: "admin"},
		}
		if err := db.Clauses(clause.OnConflict{DoNothing: true}).Create(&webhooks).Error; err != nil {
			return err
		}
		syncSeq(db, "webhooks")

		deliveries := []model.WebhookDelivery{
			{ID: 1, WebhookID: 1, WebhookName: "安全告警机器人回调", URL: "https://hooks.example.com/security-events", Event: "api_key.created", DeliveryID: "demo-deliv-0001", TriggerType: "event", Status: "success", StatusCode: &code200, DurationMs: 118, RequestPayload: `{"event":"api_key.created","data":{"name":"SIEM 审计日志采集"}}`, ResponseSnippet: `{"ok":true}`, TriggeredBy: "admin", DeliveredAt: h1},
			{ID: 2, WebhookID: 1, WebhookName: "安全告警机器人回调", URL: "https://hooks.example.com/security-events", Event: "webhook.ping", DeliveryID: "demo-deliv-0002", TriggerType: "test", Status: "success", StatusCode: &code200, DurationMs: 92, RequestPayload: `{"event":"webhook.ping","data":{"message":"ping"}}`, ResponseSnippet: `{"ok":true}`, TriggeredBy: "admin", DeliveredAt: h2},
			{ID: 3, WebhookID: 2, WebhookName: "协同平台公告推送", URL: "https://hooks.example.com/notices", Event: "notice.published", DeliveryID: "demo-deliv-0003", TriggerType: "event", Status: "failed", StatusCode: &code502, DurationMs: 304, RequestPayload: `{"event":"notice.published","data":{"title":"本周五 23:00 例行数据库维护窗口通知"}}`, ResponseSnippet: "Bad Gateway", ErrorMessage: "目标返回非 2xx 状态码（HTTP 502）", TriggeredBy: "admin", DeliveredAt: d1},
		}
		if err := db.Clauses(clause.OnConflict{DoNothing: true}).Create(&deliveries).Error; err != nil {
			return err
		}
		syncSeq(db, "webhook_deliveries")
	}

	return nil
}

func syncSeq(db *gorm.DB, table string) {
	sql := fmt.Sprintf("SELECT setval(pg_get_serial_sequence('%s', 'id'), COALESCE((SELECT MAX(id) FROM %s), 1))", table, table)
	_ = db.Exec(sql).Error
}
