package router

import (
	"net/http"
	"time"

	"go-admin/internal/config"
	"go-admin/internal/handler"
	"go-admin/internal/middleware"
	"go-admin/internal/service"
	"go-admin/pkg/jwtutil"
	"go-admin/pkg/response"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

func New(cfg *config.Config, db *gorm.DB) *gin.Engine {
	r := gin.New()
	r.Use(gin.Recovery())
	r.Use(middleware.CORS(cfg.AllowedOrigins))

	jwtMgr := jwtutil.NewManager(cfg.JWTSecret)
	cfgSvc := service.NewConfigService(db)
	authSvc := service.NewAuthService(db)
	limiter := service.NewLoginLimiter()
	webhookSvc := service.NewWebhookService(db, cfg.JWTSecret)
	h := handler.New(db, cfgSvc, authSvc, limiter, webhookSvc)

	r.GET("/healthz", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{
			"status":    "ok",
			"timestamp": time.Now().UTC().Format(time.RFC3339),
		})
	})

	api := r.Group("/api/v1")
	api.Use(middleware.OperationLog(db, cfgSvc))
	api.Use(middleware.IPGuard(db))

	// Public endpoints
	api.GET("/public/site-config", h.PublicSiteConfig)
	api.POST("/auth/login", h.Login(jwtMgr))

	// Authenticated endpoints
	authed := api.Group("")
	authed.Use(middleware.JWTAuth(jwtMgr, authSvc))

	// Auth & profile
	authed.POST("/auth/logout", h.Logout(jwtMgr))
	authed.GET("/auth/profile", h.GetProfile)
	authed.PUT("/auth/profile", h.UpdateProfile)
	authed.PUT("/auth/password", h.ChangePassword)
	authed.GET("/auth/sessions", h.MySessions)
	authed.DELETE("/auth/sessions/:jti", h.RevokeMySession(jwtMgr))

	// Dashboard
	authed.GET("/dashboard/summary", h.DashboardSummary)

	// Dictionaries (static /dicts/batch registered before wildcard :code)
	authed.GET("/dicts/batch", h.BatchDictItems)
	authed.GET("/dicts", middleware.RequirePermission("system:dict:list"), h.ListDictTypes)
	authed.POST("/dicts", middleware.RequirePermission("system:dict:create"), h.CreateDictType)
	authed.PUT("/dicts/:code", middleware.RequirePermission("system:dict:update"), h.UpdateDictType)
	authed.DELETE("/dicts/:code", middleware.RequirePermission("system:dict:delete"), h.DeleteDictType)
	authed.GET("/dicts/:code/items", middleware.RequirePermission("system:dict:list"), h.ListDictItems)
	authed.POST("/dicts/:code/items", middleware.RequirePermission("system:dict:create"), h.CreateDictItem)
	authed.PUT("/dicts/:code/items/:id", middleware.RequirePermission("system:dict:update"), h.UpdateDictItem)
	authed.DELETE("/dicts/:code/items/:id", middleware.RequirePermission("system:dict:delete"), h.DeleteDictItem)

	// Users (static /users/export registered before wildcard :id)
	authed.GET("/users/export", middleware.RequirePermission("system:user:export"), h.ExportUsersCSV)
	authed.GET("/users", middleware.RequirePermission("system:user:list"), h.ListUsers)
	authed.POST("/users", middleware.RequirePermission("system:user:create"), h.CreateUser)
	authed.PUT("/users/:id", middleware.RequirePermission("system:user:update"), h.UpdateUser)
	authed.DELETE("/users/:id", middleware.RequirePermission("system:user:delete"), h.DeleteUser)
	authed.PATCH("/users/:id/status", middleware.RequirePermission("system:user:status"), h.ToggleUserStatus)
	authed.PUT("/users/:id/roles", middleware.RequirePermission("system:user:assign_role"), h.AssignUserRoles)
	authed.PUT("/users/:id/password", middleware.RequirePermission("system:user:reset_password"), h.ResetUserPassword)

	// Roles (static /roles/options registered before wildcard :id)
	authed.GET("/roles/options", middleware.RequireAnyPermission("system:user:list", "system:role:list"), h.RoleOptions)
	authed.GET("/roles", middleware.RequirePermission("system:role:list"), h.ListRoles)
	authed.POST("/roles", middleware.RequirePermission("system:role:create"), h.CreateRole)
	authed.PUT("/roles/:id", middleware.RequirePermission("system:role:update"), h.UpdateRole)
	authed.DELETE("/roles/:id", middleware.RequirePermission("system:role:delete"), h.DeleteRole)
	authed.GET("/roles/:id/menus", middleware.RequirePermission("system:role:list"), h.GetRoleMenus)
	authed.PUT("/roles/:id/menus", middleware.RequirePermission("system:role:assign_menu"), h.UpdateRoleMenus)
	authed.GET("/roles/:id/data-scope", middleware.RequirePermission("system:role:list"), h.GetRoleDataScope)
	authed.PUT("/roles/:id/data-scope", middleware.RequirePermission("system:role:data_scope"), h.UpdateRoleDataScope)

	// Departments (static /depts/options registered before wildcard :id)
	authed.GET("/depts/options", middleware.RequireAnyPermission(
		"system:user:list",
		"system:dept:list",
		"system:role:list",
		"system:role:data_scope",
		"system:notice:create",
		"system:notice:update",
	), h.DeptOptions)
	authed.GET("/depts", middleware.RequirePermission("system:dept:list"), h.ListDepts)
	authed.POST("/depts", middleware.RequirePermission("system:dept:create"), h.CreateDept)
	authed.PUT("/depts/:id", middleware.RequirePermission("system:dept:update"), h.UpdateDept)
	authed.DELETE("/depts/:id", middleware.RequirePermission("system:dept:delete"), h.DeleteDept)

	// Menus
	authed.GET("/menus", middleware.RequirePermission("system:menu:list"), h.ListMenus)
	authed.POST("/menus", middleware.RequirePermission("system:menu:create"), h.CreateMenu)
	authed.PUT("/menus/:id", middleware.RequirePermission("system:menu:update"), h.UpdateMenu)
	authed.DELETE("/menus/:id", middleware.RequirePermission("system:menu:delete"), h.DeleteMenu)

	// System configs
	authed.GET("/configs", middleware.RequirePermission("system:config:list"), h.ListConfigs)
	authed.POST("/configs", middleware.RequirePermission("system:config:create"), h.CreateConfig)
	authed.PUT("/configs/:id", middleware.RequirePermission("system:config:update"), h.UpdateConfig)
	authed.DELETE("/configs/:id", middleware.RequirePermission("system:config:delete"), h.DeleteConfig)

	// Operation logs (read-only + CSV export)
	authed.GET("/logs/export", middleware.RequirePermission("system:log:export"), h.ExportLogsCSV)
	authed.GET("/logs", middleware.RequirePermission("system:log:list"), h.ListLogs)

	// Notices & announcements (static /notices/inbox and /notices/read-all before wildcard :id)
	authed.GET("/notices/inbox", h.InboxNotices)
	authed.POST("/notices/read-all", h.ReadAllNotices)
	authed.POST("/notices/:id/read", h.ReadNotice)
	authed.GET("/notices", middleware.RequirePermission("system:notice:list"), h.ListNotices)
	authed.POST("/notices", middleware.RequirePermission("system:notice:create"), h.CreateNotice)
	authed.PUT("/notices/:id", middleware.RequirePermission("system:notice:update"), h.UpdateNotice)
	authed.PATCH("/notices/:id/status", middleware.RequirePermission("system:notice:publish"), h.ToggleNoticeStatus)
	authed.DELETE("/notices/:id", middleware.RequirePermission("system:notice:delete"), h.DeleteNotice)

	// Active sessions & force logout
	authed.GET("/sessions/stats", middleware.RequirePermission("system:session:list"), h.SessionStats)
	authed.GET("/sessions", middleware.RequirePermission("system:session:list"), h.ListSessions)
	authed.POST("/sessions/user/:userId/revoke-all", middleware.RequirePermission("system:session:revoke"), h.RevokeUserSessions(jwtMgr))
	authed.DELETE("/sessions/:jti", middleware.RequirePermission("system:session:revoke"), h.RevokeSession(jwtMgr))

	// Login audit logs (read-only + stats + CSV export)
	authed.GET("/login-logs/stats", middleware.RequirePermission("system:login_log:list"), h.LoginLogStats)
	authed.GET("/login-logs/export", middleware.RequirePermission("system:login_log:export"), h.ExportLoginLogsCSV)
	authed.GET("/login-logs", middleware.RequirePermission("system:login_log:list"), h.ListLoginLogs)

	// IP access control (allowlist / denylist)
	authed.GET("/ip-rules/stats", middleware.RequirePermission("system:ip_rule:list"), h.IPRuleStats)
	authed.POST("/ip-rules/test", middleware.RequirePermission("system:ip_rule:list"), h.TestIPRule)
	authed.GET("/ip-rules", middleware.RequirePermission("system:ip_rule:list"), h.ListIPRules)
	authed.POST("/ip-rules", middleware.RequirePermission("system:ip_rule:create"), h.CreateIPRule)
	authed.PUT("/ip-rules/:id", middleware.RequirePermission("system:ip_rule:update"), h.UpdateIPRule)
	authed.PATCH("/ip-rules/:id/status", middleware.RequirePermission("system:ip_rule:update"), h.ToggleIPRuleStatus)
	authed.DELETE("/ip-rules/:id", middleware.RequirePermission("system:ip_rule:delete"), h.DeleteIPRule)

	// Scheduled jobs & execution logs
	authed.GET("/jobs/stats", middleware.RequirePermission("system:job:list"), h.JobStats)
	authed.GET("/jobs/logs", middleware.RequirePermission("system:job:list"), h.ListJobLogs)
	authed.DELETE("/jobs/logs/clear", middleware.RequirePermission("system:job:delete"), h.ClearJobLogs)
	authed.GET("/jobs", middleware.RequirePermission("system:job:list"), h.ListJobs)
	authed.POST("/jobs", middleware.RequirePermission("system:job:create"), h.CreateJob)
	authed.PUT("/jobs/:id", middleware.RequirePermission("system:job:update"), h.UpdateJob)
	authed.PATCH("/jobs/:id/status", middleware.RequirePermission("system:job:update"), h.ToggleJobStatus)
	authed.POST("/jobs/:id/run", middleware.RequirePermission("system:job:run"), h.RunJob)
	authed.DELETE("/jobs/:id", middleware.RequirePermission("system:job:delete"), h.DeleteJob)

	// API keys & access tokens
	authed.GET("/api-keys/stats", middleware.RequirePermission("system:api_key:list"), h.APIKeyStats)
	authed.GET("/api-keys", middleware.RequirePermission("system:api_key:list"), h.ListAPIKeys)
	authed.POST("/api-keys", middleware.RequirePermission("system:api_key:create"), h.CreateAPIKey)
	authed.PUT("/api-keys/:id", middleware.RequirePermission("system:api_key:update"), h.UpdateAPIKey)
	authed.PATCH("/api-keys/:id/status", middleware.RequirePermission("system:api_key:update"), h.ToggleAPIKeyStatus)
	authed.POST("/api-keys/:id/rotate", middleware.RequirePermission("system:api_key:update"), h.RotateAPIKey)
	authed.DELETE("/api-keys/:id", middleware.RequirePermission("system:api_key:delete"), h.DeleteAPIKey)

	// Webhook subscriptions & delivery logs (static routes registered before wildcard :id)
	authed.GET("/webhooks/stats", middleware.RequirePermission("system:webhook:list"), h.WebhookStats)
	authed.GET("/webhooks/deliveries", middleware.RequirePermission("system:webhook:list"), h.ListWebhookDeliveries)
	authed.POST("/webhooks/deliveries/:id/retry", middleware.RequirePermission("system:webhook:update"), h.RetryWebhookDelivery)
	authed.DELETE("/webhooks/deliveries/clear", middleware.RequirePermission("system:webhook:delete"), h.ClearWebhookDeliveries)
	authed.GET("/webhooks", middleware.RequirePermission("system:webhook:list"), h.ListWebhooks)
	authed.POST("/webhooks", middleware.RequirePermission("system:webhook:create"), h.CreateWebhook)
	authed.PUT("/webhooks/:id", middleware.RequirePermission("system:webhook:update"), h.UpdateWebhook)
	authed.PATCH("/webhooks/:id/status", middleware.RequirePermission("system:webhook:update"), h.ToggleWebhookStatus)
	authed.POST("/webhooks/:id/rotate-secret", middleware.RequirePermission("system:webhook:update"), h.RotateWebhookSecret)
	authed.POST("/webhooks/:id/test", middleware.RequirePermission("system:webhook:update"), h.TestWebhook)
	authed.DELETE("/webhooks/:id", middleware.RequirePermission("system:webhook:delete"), h.DeleteWebhook)

	r.NoRoute(func(c *gin.Context) {
		response.Fail(c, http.StatusNotFound, "接口不存在")
	})

	return r
}
