package handler

import (
	"fmt"
	"strings"
	"time"

	"go-admin/internal/middleware"
	"go-admin/internal/model"
	"go-admin/internal/service"
	"go-admin/pkg/jwtutil"
	"go-admin/pkg/response"

	"github.com/gin-gonic/gin"
)

type SessionDTO struct {
	JTI          string  `json:"jti"`
	JTIShort     string  `json:"jtiShort"`
	UserID       int64   `json:"userId"`
	Username     string  `json:"username"`
	Nickname     string  `json:"nickname"`
	DeptID       *int64  `json:"deptId"`
	DeptName     string  `json:"deptName"`
	IP           string  `json:"ip"`
	Browser      string  `json:"browser"`
	OS           string  `json:"os"`
	LoginAt      string  `json:"loginAt"`
	LastActiveAt string  `json:"lastActiveAt"`
	ExpiresAt    string  `json:"expiresAt"`
	RevokedAt    *string `json:"revokedAt"`
	RevokedBy    string  `json:"revokedBy"`
	Status       string  `json:"status"`
	IsCurrent    bool    `json:"isCurrent"`
}

func computeSessionStatus(s model.UserSession, now time.Time) string {
	if s.Status == "revoked" {
		return "revoked"
	}
	if s.ExpiresAt.Before(now) {
		return "expired"
	}
	return "active"
}

func (h *Handlers) serializeSessions(sessions []model.UserSession, currentJTI string, now time.Time) []SessionDTO {
	if len(sessions) == 0 {
		return []SessionDTO{}
	}
	userIDSet := make(map[int64]bool)
	for _, s := range sessions {
		userIDSet[s.UserID] = true
	}
	var userIDs []int64
	for id := range userIDSet {
		userIDs = append(userIDs, id)
	}
	userMap := make(map[int64]model.User)
	if len(userIDs) > 0 {
		var users []model.User
		h.DB.Unscoped().Where("id IN ?", userIDs).Find(&users)
		for _, u := range users {
			userMap[u.ID] = u
		}
	}

	deptIDSet := make(map[int64]bool)
	for _, s := range sessions {
		deptID := s.DeptID
		if u, ok := userMap[s.UserID]; ok && u.DeptID != nil {
			deptID = u.DeptID
		}
		if deptID != nil {
			deptIDSet[*deptID] = true
		}
	}
	var deptIDs []int64
	for id := range deptIDSet {
		deptIDs = append(deptIDs, id)
	}
	deptNameMap := make(map[int64]string)
	if len(deptIDs) > 0 {
		var depts []model.Department
		h.DB.Where("id IN ?", deptIDs).Find(&depts)
		for _, d := range depts {
			deptNameMap[d.ID] = d.DeptName
		}
	}

	out := make([]SessionDTO, 0, len(sessions))
	for _, s := range sessions {
		nickname := s.Nickname
		deptID := s.DeptID
		if u, ok := userMap[s.UserID]; ok {
			if u.Nickname != "" {
				nickname = u.Nickname
			}
			if u.DeptID != nil {
				deptID = u.DeptID
			}
		}
		deptName := ""
		if deptID != nil {
			deptName = deptNameMap[*deptID]
		}
		jtiShort := s.JTI
		if len(s.JTI) > 12 {
			jtiShort = s.JTI[:8] + "…" + s.JTI[len(s.JTI)-4:]
		}
		var revokedAt *string
		if s.RevokedAt != nil {
			formatted := s.RevokedAt.UTC().Format(time.RFC3339)
			revokedAt = &formatted
		}
		out = append(out, SessionDTO{
			JTI:          s.JTI,
			JTIShort:     jtiShort,
			UserID:       s.UserID,
			Username:     s.Username,
			Nickname:     nickname,
			DeptID:       deptID,
			DeptName:     deptName,
			IP:           s.IP,
			Browser:      s.Browser,
			OS:           s.OS,
			LoginAt:      s.LoginAt.UTC().Format(time.RFC3339),
			LastActiveAt: s.LastActiveAt.UTC().Format(time.RFC3339),
			ExpiresAt:    s.ExpiresAt.UTC().Format(time.RFC3339),
			RevokedAt:    revokedAt,
			RevokedBy:    s.RevokedBy,
			Status:       computeSessionStatus(s, now),
			IsCurrent:    s.JTI == currentJTI,
		})
	}
	return out
}

func (h *Handlers) filterScopedSessions(auth *service.AuthContext) []model.UserSession {
	var all []model.UserSession
	h.DB.Order("last_active_at DESC").Find(&all)
	if auth.DataScope.IsAll {
		return all
	}
	var users []model.User
	h.DB.Unscoped().Find(&users)
	userByID := make(map[int64]model.User, len(users))
	for _, u := range users {
		userByID[u.ID] = u
	}
	out := make([]model.UserSession, 0)
	for _, s := range all {
		if auth.DataScope.IncludeSelf && s.UserID == auth.User.ID {
			out = append(out, s)
			continue
		}
		if u, ok := userByID[s.UserID]; ok && auth.DataScope.CanAccessUser(auth.User.ID, u) {
			out = append(out, s)
		}
	}
	return out
}

func (h *Handlers) MySessions(c *gin.Context) {
	auth := middleware.GetAuth(c)
	var rows []model.UserSession
	h.DB.Where("user_id = ?", auth.User.ID).Order("last_active_at DESC").Limit(20).Find(&rows)
	response.OK(c, h.serializeSessions(rows, auth.TokenJTI, time.Now().UTC()))
}

func (h *Handlers) RevokeMySession(jwtMgr *jwtutil.Manager) gin.HandlerFunc {
	return func(c *gin.Context) {
		auth := middleware.GetAuth(c)
		jti := strings.TrimSpace(c.Param("jti"))
		var sess model.UserSession
		if err := h.DB.Where("jti = ? AND user_id = ?", jti, auth.User.ID).First(&sess).Error; err != nil {
			response.Fail(c, 404, "会话不存在")
			return
		}
		if sess.Status == "active" {
			now := time.Now().UTC()
			h.DB.Model(&sess).Updates(map[string]interface{}{
				"status":     "revoked",
				"revoked_at": now,
				"revoked_by": auth.User.Username,
			})
			jwtMgr.Revoke(sess.JTI, sess.ExpiresAt)
		}
		response.OKMsg(c, "设备会话已下线", nil)
	}
}

func (h *Handlers) SessionStats(c *gin.Context) {
	auth := middleware.GetAuth(c)
	scoped := h.filterScopedSessions(auth)
	now := time.Now().UTC()
	activeSessions := 0
	revokedSessions := 0
	expiredSessions := 0
	onlineUsers := make(map[int64]bool)
	for _, s := range scoped {
		switch computeSessionStatus(s, now) {
		case "active":
			activeSessions++
			onlineUsers[s.UserID] = true
		case "revoked":
			revokedSessions++
		default:
			expiredSessions++
		}
	}
	response.OK(c, gin.H{
		"activeSessions":  activeSessions,
		"activeUsers":     len(onlineUsers),
		"revokedSessions": revokedSessions,
		"expiredSessions": expiredSessions,
	})
}

func (h *Handlers) ListSessions(c *gin.Context) {
	auth := middleware.GetAuth(c)
	page, pageSize := parsePagination(c)
	keyword := strings.ToLower(strings.TrimSpace(c.Query("keyword")))
	statusFilter := strings.TrimSpace(c.Query("status"))
	now := time.Now().UTC()

	scoped := h.filterScopedSessions(auth)
	filtered := make([]model.UserSession, 0, len(scoped))
	for _, s := range scoped {
		eff := computeSessionStatus(s, now)
		if statusFilter != "" && eff != statusFilter {
			continue
		}
		if keyword != "" {
			if !strings.Contains(strings.ToLower(s.Username), keyword) &&
				!strings.Contains(strings.ToLower(s.Nickname), keyword) &&
				!strings.Contains(strings.ToLower(s.IP), keyword) &&
				!strings.Contains(strings.ToLower(s.Browser), keyword) &&
				!strings.Contains(strings.ToLower(s.OS), keyword) {
				continue
			}
		}
		filtered = append(filtered, s)
	}

	total := int64(len(filtered))
	start := (page - 1) * pageSize
	if start >= len(filtered) {
		response.OKPage(c, []SessionDTO{}, total)
		return
	}
	end := start + pageSize
	if end > len(filtered) {
		end = len(filtered)
	}
	response.OKPage(c, h.serializeSessions(filtered[start:end], auth.TokenJTI, now), total)
}

func (h *Handlers) RevokeSession(jwtMgr *jwtutil.Manager) gin.HandlerFunc {
	return func(c *gin.Context) {
		auth := middleware.GetAuth(c)
		jti := strings.TrimSpace(c.Param("jti"))
		var sess model.UserSession
		if err := h.DB.Where("jti = ?", jti).First(&sess).Error; err != nil {
			response.Fail(c, 404, "会话不存在")
			return
		}
		var targetUser model.User
		if err := h.DB.Unscoped().First(&targetUser, sess.UserID).Error; err == nil {
			if !auth.DataScope.CanAccessUser(auth.User.ID, targetUser) {
				response.Fail(c, 403, "该会话不在当前角色的数据权限范围内")
				return
			}
		}
		if targetCtx, err := h.AuthSvc.LoadAuthContext(sess.UserID); err == nil && targetCtx.IsSuperAdmin && !auth.IsSuperAdmin {
			response.Fail(c, 403, "超级管理员会话仅超管可强退")
			return
		}
		if sess.Status == "active" {
			now := time.Now().UTC()
			h.DB.Model(&sess).Updates(map[string]interface{}{
				"status":     "revoked",
				"revoked_at": now,
				"revoked_by": auth.User.Username,
			})
			jwtMgr.Revoke(sess.JTI, sess.ExpiresAt)
		}
		response.OKMsg(c, "会话已强制下线", nil)
	}
}

func (h *Handlers) RevokeUserSessions(jwtMgr *jwtutil.Manager) gin.HandlerFunc {
	return func(c *gin.Context) {
		auth := middleware.GetAuth(c)
		userID, ok := parseID(c, "userId")
		if !ok {
			response.Fail(c, 400, "无效的用户 ID")
			return
		}
		var targetUser model.User
		if err := h.DB.First(&targetUser, userID).Error; err != nil {
			response.Fail(c, 404, "目标用户不存在")
			return
		}
		if !auth.DataScope.CanAccessUser(auth.User.ID, targetUser) {
			response.Fail(c, 403, "该用户不在当前角色的数据权限范围内")
			return
		}
		if targetCtx, err := h.AuthSvc.LoadAuthContext(targetUser.ID); err == nil && targetCtx.IsSuperAdmin && !auth.IsSuperAdmin {
			response.Fail(c, 403, "超级管理员会话仅超管可操作")
			return
		}
		exceptJTI := ""
		if targetUser.ID == auth.User.ID {
			exceptJTI = auth.TokenJTI
		}
		var toRevoke []model.UserSession
		tx := h.DB.Where("user_id = ? AND status = ?", targetUser.ID, "active")
		if exceptJTI != "" {
			tx = tx.Where("jti <> ?", exceptJTI)
		}
		tx.Find(&toRevoke)
		count := h.AuthSvc.RevokeUserSessions(targetUser.ID, auth.User.Username, exceptJTI)
		for _, s := range toRevoke {
			jwtMgr.Revoke(s.JTI, s.ExpiresAt)
		}
		response.OKMsg(c, fmt.Sprintf("已强制下线 %d 个会话", count), gin.H{"revokedCount": count})
	}
}
