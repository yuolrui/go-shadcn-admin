package database

import (
	"fmt"
	"os"
	"time"

	"go-admin/internal/config"
	"go-admin/internal/model"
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
		}
		if err := db.Clauses(clause.OnConflict{DoNothing: true}).Create(&menus).Error; err != nil {
			return err
		}
		syncSeq(db, "menus")

		var roleMenus []model.RoleMenu
		for _, m := range menus {
			roleMenus = append(roleMenus, model.RoleMenu{RoleID: 1, MenuID: m.ID})
		}
		for _, mid := range []int64{1, 2, 10, 11, 12, 14, 15, 16, 17, 40, 41, 42, 43, 50, 60, 70, 72, 80, 81, 82} {
			roleMenus = append(roleMenus, model.RoleMenu{RoleID: 2, MenuID: mid})
		}
		for _, mid := range []int64{1, 2, 40, 50, 51, 60} {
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

	return nil
}

func syncSeq(db *gorm.DB, table string) {
	sql := fmt.Sprintf("SELECT setval(pg_get_serial_sequence('%s', 'id'), COALESCE((SELECT MAX(id) FROM %s), 1))", table, table)
	_ = db.Exec(sql).Error
}
