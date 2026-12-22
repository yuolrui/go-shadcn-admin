package handler

import (
	"fmt"
	"strings"
	"time"

	"go-admin/internal/middleware"
	"go-admin/internal/model"
	"go-admin/internal/service"
	"go-admin/pkg/hash"
	"go-admin/pkg/jwtutil"
	"go-admin/pkg/response"

	"github.com/gin-gonic/gin"
)

func (h *Handlers) PublicSiteConfig(c *gin.Context) {
	defaultRange := h.Cfg.GetString("sys.ui.defaultRange", "7d")
	if defaultRange != "30d" {
		defaultRange = "7d"
	}
	response.OK(c, gin.H{
		"siteName":          h.Cfg.GetString("sys.site.name", "go-shadcn-admin"),
		"siteSubtitle":      h.Cfg.GetString("sys.site.subtitle", "企业通用后台管理平台"),
		"defaultRange":      defaultRange,
		"passwordMinLength": h.Cfg.GetInt("sys.security.passwordMinLength", 6, 6, 32),
	})
}

func (h *Handlers) Login(jwtMgr *jwtutil.Manager) gin.HandlerFunc {
	return func(c *gin.Context) {
		var req struct {
			Username string `json:"username" binding:"required,max=50"`
			Password string `json:"password" binding:"required,max=100"`
		}
		if err := c.ShouldBindJSON(&req); err != nil {
			response.Fail(c, 400, "请输入有效的用户名与密码")
			return
		}
		username := strings.TrimSpace(req.Username)
		key := strings.ToLower(username) + "|" + c.ClientIP()

		var user model.User
		userFound := h.DB.Where("username = ?", username).First(&user).Error == nil
		var userPtr *model.User
		if userFound {
			userPtr = &user
		}

		if locked, waitMin := h.Limiter.IsLocked(key); locked {
			h.appendLoginLog(c, "locked", fmt.Sprintf("账号临时锁定中（剩余 %d 分钟）", waitMin), username, userPtr)
			response.Fail(c, 429, fmt.Sprintf("密码连续错误次数过多，请 %d 分钟后再试", waitMin))
			return
		}

		maxAttempts := h.Cfg.GetInt("sys.security.loginMaxAttempts", 5, 3, 20)
		lockMinutes := h.Cfg.GetInt("sys.security.loginLockMinutes", 10, 1, 120)
		expireHours := h.Cfg.GetInt("sys.security.jwtExpireHours", 8, 1, 168)

		if !userFound || !hash.VerifyPassword(req.Password, user.Password) {
			locked, remaining := h.Limiter.RecordFailure(key, maxAttempts, lockMinutes)
			if locked {
				h.appendLoginLog(c, "locked", fmt.Sprintf("连续失败 %d 次，触发临时锁定 %d 分钟", maxAttempts, lockMinutes), username, userPtr)
				response.Fail(c, 429, fmt.Sprintf("连续失败 %d 次，账号已临时锁定 %d 分钟", maxAttempts, lockMinutes))
				return
			}
			msg := "用户名或密码错误（账号不存在）"
			if userFound {
				msg = fmt.Sprintf("密码错误（剩余 %d 次机会）", remaining)
			}
			h.appendLoginLog(c, "failed", msg, username, userPtr)
			response.Fail(c, 401, fmt.Sprintf("用户名或密码错误（剩余 %d 次机会）", remaining))
			return
		}

		if user.Status != 1 {
			h.appendLoginLog(c, "disabled", "账号已被禁用，拒绝登录", username, userPtr)
			response.Fail(c, 403, "该账号已被禁用，请联系管理员")
			return
		}

		h.Limiter.Reset(key)
		token, expiresIn, jti, expiresAt, err := jwtMgr.SignWithJTI(user.ID, user.Username, expireHours)
		if err != nil {
			response.Fail(c, 500, "签发令牌失败")
			return
		}

		ua := c.Request.UserAgent()
		if len(ua) > 500 {
			ua = ua[:500]
		}
		browser, osName := service.ParseUserAgentSummary(ua)
		now := time.Now().UTC()
		_ = h.DB.Create(&model.UserSession{
			JTI:          jti,
			UserID:       user.ID,
			Username:     user.Username,
			Nickname:     user.Nickname,
			DeptID:       user.DeptID,
			IP:           c.ClientIP(),
			UserAgent:    ua,
			Browser:      browser,
			OS:           osName,
			LoginAt:      now,
			LastActiveAt: now,
			ExpiresAt:    expiresAt,
			Status:       "active",
		}).Error
		h.appendLoginLog(c, "success", "登录成功", user.Username, userPtr)

		if ctx, err := h.AuthSvc.LoadAuthContext(user.ID); err == nil {
			ctx.TokenJTI = jti
			ctx.TokenExp = expiresAt
			c.Set(middleware.AuthContextKey, ctx)
		}
		c.Set(middleware.LogActionKey, "账号登录")

		response.OK(c, gin.H{
			"token":     token,
			"expiresIn": expiresIn,
			"user":      h.serializeUser(user),
		})
	}
}

func (h *Handlers) Logout(jwtMgr *jwtutil.Manager) gin.HandlerFunc {
	return func(c *gin.Context) {
		auth := middleware.GetAuth(c)
		if auth != nil && auth.TokenJTI != "" {
			jwtMgr.Revoke(auth.TokenJTI, auth.TokenExp)
			now := time.Now().UTC()
			_ = h.DB.Model(&model.UserSession{}).
				Where("jti = ? AND status = ?", auth.TokenJTI, "active").
				Updates(map[string]interface{}{
					"status":     "revoked",
					"revoked_at": now,
					"revoked_by": auth.User.Username,
				}).Error
			userCopy := auth.User
			h.appendLoginLog(c, "logout", "主动退出登录", auth.User.Username, &userCopy)
		}
		response.OK(c, nil)
	}
}

func (h *Handlers) GetProfile(c *gin.Context) {
	auth := middleware.GetAuth(c)
	if auth == nil {
		response.Fail(c, 401, "未登录")
		return
	}

	var allMenus []model.Menu
	h.DB.Find(&allMenus)
	menuByID := make(map[int64]model.Menu, len(allMenus))
	for _, m := range allMenus {
		menuByID[m.ID] = m
	}

	allowedMenuIDs := make(map[int64]bool)
	if auth.IsSuperAdmin {
		for _, m := range allMenus {
			if m.Status == 1 && m.Type != "button" {
				allowedMenuIDs[m.ID] = true
			}
		}
	} else if len(auth.Roles) > 0 {
		var roleIDs []int64
		for _, r := range auth.Roles {
			roleIDs = append(roleIDs, r.ID)
		}
		var rms []model.RoleMenu
		h.DB.Where("role_id IN ?", roleIDs).Find(&rms)
		for _, rm := range rms {
			cur, ok := menuByID[rm.MenuID]
			for ok {
				if cur.Status == 1 && cur.Type != "button" {
					allowedMenuIDs[cur.ID] = true
				}
				if cur.ParentID == 0 {
					break
				}
				cur, ok = menuByID[cur.ParentID]
			}
		}
	}

	var visible []model.Menu
	for _, m := range allMenus {
		if allowedMenuIDs[m.ID] {
			visible = append(visible, m)
		}
	}
	menuTree := service.BuildMenuTree(visible, 0)

	roleSummaries := make([]RoleSummaryDTO, 0, len(auth.Roles))
	for _, r := range auth.Roles {
		roleSummaries = append(roleSummaries, RoleSummaryDTO{
			ID:       r.ID,
			RoleName: r.RoleName,
			RoleCode: r.RoleCode,
		})
	}
	perms := auth.Permissions
	if perms == nil {
		perms = []string{}
	}

	response.OK(c, gin.H{
		"user":         h.serializeUser(auth.User),
		"roles":        roleSummaries,
		"isSuperAdmin": auth.IsSuperAdmin,
		"permissions":  perms,
		"menus":        menuTree,
		"dataScope":    auth.DataScope.ToDTO(),
	})
}

func (h *Handlers) UpdateProfile(c *gin.Context) {
	auth := middleware.GetAuth(c)
	var req struct {
		Nickname string `json:"nickname" binding:"required,max=40"`
		Phone    string `json:"phone" binding:"max=20"`
		Email    string `json:"email" binding:"omitempty,email,max=120"`
		Gender   string `json:"gender" binding:"omitempty,oneof=0 1 2"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, 400, "个人资料参数校验失败")
		return
	}
	if req.Gender == "" {
		req.Gender = "0"
	}
	var user model.User
	if err := h.DB.First(&user, auth.User.ID).Error; err != nil {
		response.Fail(c, 404, "用户不存在")
		return
	}
	user.Nickname = strings.TrimSpace(req.Nickname)
	user.Phone = strings.TrimSpace(req.Phone)
	user.Email = strings.TrimSpace(req.Email)
	user.Gender = req.Gender
	if err := h.DB.Save(&user).Error; err != nil {
		response.Fail(c, 500, "保存失败")
		return
	}
	response.OK(c, h.serializeUser(user))
}

func (h *Handlers) ChangePassword(c *gin.Context) {
	auth := middleware.GetAuth(c)
	var req struct {
		OldPassword string `json:"oldPassword" binding:"required"`
		NewPassword string `json:"newPassword" binding:"required"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, 400, "请填写原密码与新密码")
		return
	}
	if msg := h.Cfg.ValidatePasswordPolicy(req.NewPassword); msg != "" {
		response.Fail(c, 400, msg)
		return
	}
	var user model.User
	if err := h.DB.First(&user, auth.User.ID).Error; err != nil {
		response.Fail(c, 404, "用户不存在")
		return
	}
	if !hash.VerifyPassword(req.OldPassword, user.Password) {
		response.Fail(c, 400, "原密码校验失败")
		return
	}
	hashed, err := hash.HashPassword(req.NewPassword)
	if err != nil {
		response.Fail(c, 500, "密码加密失败")
		return
	}
	if err := h.DB.Model(&user).Update("password", hashed).Error; err != nil {
		response.Fail(c, 500, "更新密码失败")
		return
	}
	response.OK(c, nil)
}
