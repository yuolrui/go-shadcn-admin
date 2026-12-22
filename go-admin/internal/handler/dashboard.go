package handler

import (
	"time"

	"go-admin/internal/middleware"
	"go-admin/internal/model"
	"go-admin/pkg/response"

	"github.com/gin-gonic/gin"
)

func (h *Handlers) DashboardSummary(c *gin.Context) {
	auth := middleware.GetAuth(c)
	rangeParam := "7d"
	days := 7
	if c.Query("range") == "30d" {
		rangeParam = "30d"
		days = 30
	}

	var totalUsers, enabledUsers, totalRoles, todayOps int64
	h.DB.Model(&model.User{}).Count(&totalUsers)
	h.DB.Model(&model.User{}).Where("status = 1").Count(&enabledUsers)
	h.DB.Model(&model.Role{}).Count(&totalRoles)

	now := time.Now().UTC()
	todayStart := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.UTC)
	h.DB.Model(&model.OperationLog{}).Where("created_at >= ?", todayStart).Count(&todayOps)

	// Daily trend buckets
	buckets := make(map[string]int64, days)
	labels := make([]string, 0, days)
	for i := days - 1; i >= 0; i-- {
		d := todayStart.AddDate(0, 0, -i)
		key := d.Format("2006-01-02")
		buckets[key] = 0
		labels = append(labels, key)
	}
	rangeStart := todayStart.AddDate(0, 0, -(days - 1))
	var trendLogs []model.OperationLog
	h.DB.Select("created_at").Where("created_at >= ?", rangeStart).Find(&trendLogs)
	for _, l := range trendLogs {
		k := l.CreatedAt.UTC().Format("2006-01-02")
		if _, ok := buckets[k]; ok {
			buckets[k]++
		}
	}
	type trendItem struct {
		Date  string `json:"date"`
		Label string `json:"label"`
		Count int64  `json:"count"`
	}
	trend := make([]trendItem, 0, len(labels))
	for _, date := range labels {
		trend = append(trend, trendItem{
			Date:  date,
			Label: date[5:],
			Count: buckets[date],
		})
	}

	// Role distribution across active users
	var roles []model.Role
	h.DB.Order("sort ASC, id ASC").Find(&roles)
	var activeUsers []model.User
	h.DB.Select("id, dept_id").Find(&activeUsers)
	userByID := make(map[int64]model.User, len(activeUsers))
	for _, u := range activeUsers {
		userByID[u.ID] = u
	}
	var userRoles []model.UserRole
	h.DB.Find(&userRoles)
	roleCounts := make(map[int64]int64)
	for _, ur := range userRoles {
		if _, ok := userByID[ur.UserID]; ok {
			roleCounts[ur.RoleID]++
		}
	}
	type roleDistItem struct {
		RoleID   int64  `json:"roleId"`
		RoleName string `json:"roleName"`
		RoleCode string `json:"roleCode"`
		Count    int64  `json:"count"`
	}
	roleDist := make([]roleDistItem, 0, len(roles))
	for _, r := range roles {
		roleDist = append(roleDist, roleDistItem{
			RoleID:   r.ID,
			RoleName: r.RoleName,
			RoleCode: r.RoleCode,
			Count:    roleCounts[r.ID],
		})
	}

	// Recent 10 logs filtered by caller DataScope
	var candidates []model.OperationLog
	h.DB.Order("id DESC").Limit(200).Find(&candidates)
	recent := make([]model.OperationLog, 0, 10)
	for _, logRec := range candidates {
		if auth.DataScope.IsAll {
			recent = append(recent, logRec)
		} else if auth.DataScope.IncludeSelf && logRec.UserID == auth.User.ID {
			recent = append(recent, logRec)
		} else if actor, ok := userByID[logRec.UserID]; ok && auth.DataScope.CanAccessUser(auth.User.ID, actor) {
			recent = append(recent, logRec)
		}
		if len(recent) >= 10 {
			break
		}
	}

	response.OK(c, gin.H{
		"range": rangeParam,
		"stats": gin.H{
			"totalUsers":      totalUsers,
			"enabledUsers":    enabledUsers,
			"totalRoles":      totalRoles,
			"todayOperations": todayOps,
		},
		"trend":            trend,
		"roleDistribution": roleDist,
		"recentLogs":       recent,
	})
}
