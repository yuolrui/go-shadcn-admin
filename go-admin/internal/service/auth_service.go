package service

import (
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
