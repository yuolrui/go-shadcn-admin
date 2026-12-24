package service

import (
	"strings"
	"sync"
	"time"

	"go-admin/internal/model"

	"gorm.io/gorm"
)

type AuthContext struct {
	User         model.User
	Roles        []model.Role
	RoleCodes    []string
	IsSuperAdmin bool
	Permissions  []string
	PermSet      map[string]bool
	DataScope    EffectiveDataScope
	TokenJTI     string
	TokenExp     time.Time
}

type AuthService struct {
	db *gorm.DB
}

func NewAuthService(db *gorm.DB) *AuthService {
	return &AuthService{db: db}
}

func (s *AuthService) LoadAuthContext(userID int64) (*AuthContext, error) {
	var user model.User
	if err := s.db.First(&user, userID).Error; err != nil {
		return nil, err
	}

	var userRoles []model.UserRole
	s.db.Where("user_id = ?", user.ID).Find(&userRoles)
	var roleIDs []int64
	for _, ur := range userRoles {
		roleIDs = append(roleIDs, ur.RoleID)
	}

	var roles []model.Role
	if len(roleIDs) > 0 {
		s.db.Where("id IN ? AND status = 1", roleIDs).Find(&roles)
	}

	var roleCodes []string
	var activeRoleIDs []int64
	isSuperAdmin := false
	for _, r := range roles {
		roleCodes = append(roleCodes, r.RoleCode)
		activeRoleIDs = append(activeRoleIDs, r.ID)
		if r.RoleCode == "super_admin" {
			isSuperAdmin = true
		}
	}

	permSet := make(map[string]bool)
	var menus []model.Menu
	if isSuperAdmin {
		s.db.Where("status = 1 AND permission_key <> ''").Find(&menus)
	} else if len(activeRoleIDs) > 0 {
		var rms []model.RoleMenu
		s.db.Where("role_id IN ?", activeRoleIDs).Find(&rms)
		var menuIDs []int64
		for _, rm := range rms {
			menuIDs = append(menuIDs, rm.MenuID)
		}
		if len(menuIDs) > 0 {
			s.db.Where("id IN ? AND status = 1 AND permission_key <> ''", menuIDs).Find(&menus)
		}
	}

	var permissions []string
	for _, m := range menus {
		if m.PermissionKey != "" && !permSet[m.PermissionKey] {
			permSet[m.PermissionKey] = true
			permissions = append(permissions, m.PermissionKey)
		}
	}

	scope := ComputeEffectiveDataScope(s.db, user, roles, isSuperAdmin)

	return &AuthContext{
		User:         user,
		Roles:        roles,
		RoleCodes:    roleCodes,
		IsSuperAdmin: isSuperAdmin,
		Permissions:  permissions,
		PermSet:      permSet,
		DataScope:    scope,
	}, nil
}

func (a *AuthContext) HasPermission(perm string) bool {
	if a == nil {
		return false
	}
	return a.IsSuperAdmin || a.PermSet[perm]
}

// AuthenticateAPIKey validates an X-API-Key token, checks status/expiry/allowedIPs,
// updates usage stats, and returns a least-privilege AuthContext (IsSuperAdmin = false).
func (s *AuthService) AuthenticateAPIKey(rawKey, clientIPRaw string) (*AuthContext, int, string) {
	raw := strings.TrimSpace(rawKey)
	if !strings.HasPrefix(raw, "gsk_") || len(raw) < 20 {
		return nil, 401, "API 密钥格式无效"
	}
	candidateHash := HashAPIKey(raw)
	var rec model.ApiKey
	if err := s.db.Where("key_hash = ?", candidateHash).First(&rec).Error; err != nil {
		return nil, 401, "API 密钥无效或已被删除"
	}
	if !ConstantTimeEqualHex(rec.KeyHash, candidateHash) {
		return nil, 401, "API 密钥无效或已被删除"
	}
	if rec.Status != 1 {
		return nil, 401, "API 密钥已停用或吊销"
	}
	now := time.Now().UTC()
	if rec.ExpiresAt != nil && !rec.ExpiresAt.After(now) {
		return nil, 401, "API 密钥已过期"
	}
	clientIP := NormalizeIP(clientIPRaw)
	allowedIPs := UnmarshalStringList(rec.AllowedIPsJSON)
	if len(allowedIPs) > 0 {
		matched := false
		for _, rule := range allowedIPs {
			if MatchIPRule(clientIP, rule) {
				matched = true
				break
			}
		}
		if !matched {
			return nil, 403, "当前来源 IP（" + clientIP + "）不在该 API 密钥允许的访问名单内"
		}
	}
	ownerCtx, err := s.LoadAuthContext(rec.OwnerID)
	if err != nil || ownerCtx.User.Status != 1 {
		return nil, 401, "API 密钥所属账号不存在或已被禁用"
	}
	scopes := UnmarshalStringList(rec.ScopesJSON)
	effectiveSet := make(map[string]bool, len(scopes))
	var effectivePerms []string
	for _, sc := range scopes {
		if (ownerCtx.IsSuperAdmin || ownerCtx.PermSet[sc]) && !effectiveSet[sc] {
			effectiveSet[sc] = true
			effectivePerms = append(effectivePerms, sc)
		}
	}
	_ = s.db.Model(&model.ApiKey{}).Where("id = ?", rec.ID).Updates(map[string]interface{}{
		"usage_count":  gorm.Expr("usage_count + 1"),
		"last_used_at": now,
		"last_used_ip": clientIP,
	}).Error

	ownerCtx.IsSuperAdmin = false
	ownerCtx.Permissions = effectivePerms
	ownerCtx.PermSet = effectiveSet
	ownerCtx.TokenJTI = "apikey:" + rec.KeyPrefix
	return ownerCtx, 200, ""
}

// LoginLimiter tracks consecutive failed logins per username+IP key.
type LoginLimiter struct {
	mu    sync.Mutex
	items map[string]*failRecord
}

type failRecord struct {
	count       int
	lockedUntil time.Time
}

func NewLoginLimiter() *LoginLimiter {
	return &LoginLimiter{items: make(map[string]*failRecord)}
}

func (l *LoginLimiter) IsLocked(key string) (bool, int) {
	l.mu.Lock()
	defer l.mu.Unlock()
	rec, ok := l.items[key]
	if !ok {
		return false, 0
	}
	now := time.Now()
	if rec.lockedUntil.After(now) {
		waitMin := int(rec.lockedUntil.Sub(now).Minutes()) + 1
		return true, waitMin
	}
	return false, 0
}

func (l *LoginLimiter) RecordFailure(key string, maxAttempts, lockMinutes int) (locked bool, remaining int) {
	l.mu.Lock()
	defer l.mu.Unlock()
	rec, ok := l.items[key]
	if !ok {
		rec = &failRecord{}
		l.items[key] = rec
	}
	rec.count++
	if rec.count >= maxAttempts {
		rec.count = 0
		rec.lockedUntil = time.Now().Add(time.Duration(lockMinutes) * time.Minute)
		return true, 0
	}
	return false, maxAttempts - rec.count
}

func (l *LoginLimiter) Reset(key string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	delete(l.items, key)
}

func ParseUserAgentSummary(ua string) (browser, osName string) {
	lower := strings.ToLower(ua)
	switch {
	case strings.Contains(lower, "edg/"):
		browser = "Edge"
	case strings.Contains(lower, "opr/") || strings.Contains(lower, "opera"):
		browser = "Opera"
	case strings.Contains(lower, "chrome/"):
		browser = "Chrome"
	case strings.Contains(lower, "firefox/"):
		browser = "Firefox"
	case strings.Contains(lower, "safari/") && !strings.Contains(lower, "chrome/"):
		browser = "Safari"
	case strings.Contains(lower, "curl/"):
		browser = "cURL"
	default:
		browser = "API / 未知"
	}

	switch {
	case strings.Contains(lower, "windows"):
		osName = "Windows"
	case strings.Contains(lower, "mac os x") || strings.Contains(lower, "macintosh"):
		osName = "macOS"
	case strings.Contains(lower, "android"):
		osName = "Android"
	case strings.Contains(lower, "iphone") || strings.Contains(lower, "ipad"):
		osName = "iOS"
	case strings.Contains(lower, "linux"):
		osName = "Linux"
	default:
		osName = "未知系统"
	}
	return browser, osName
}

func (s *AuthService) CheckAndTouchSession(jti string) bool {
	if jti == "" {
		return false
	}
	var sess model.UserSession
	if err := s.db.Where("jti = ?", jti).First(&sess).Error; err != nil {
		// Session row missing (e.g. rotated/cleared): allow signature-verified token unless explicitly revoked
		return true
	}
	now := time.Now().UTC()
	if sess.Status == "revoked" || sess.ExpiresAt.Before(now) {
		return false
	}
	if now.Sub(sess.LastActiveAt) > 60*time.Second {
		_ = s.db.Model(&model.UserSession{}).Where("jti = ?", jti).Update("last_active_at", now).Error
	}
	return true
}

func (s *AuthService) RevokeUserSessions(userID int64, revokedBy, exceptJTI string) int64 {
	now := time.Now().UTC()
	tx := s.db.Model(&model.UserSession{}).
		Where("user_id = ? AND status = ?", userID, "active")
	if exceptJTI != "" {
		tx = tx.Where("jti <> ?", exceptJTI)
	}
	res := tx.Updates(map[string]interface{}{
		"status":     "revoked",
		"revoked_at": now,
		"revoked_by": revokedBy,
	})
	return res.RowsAffected
}

