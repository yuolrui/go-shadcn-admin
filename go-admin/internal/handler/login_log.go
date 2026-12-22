package handler

import (
	"net/http"
	"strconv"
	"strings"
	"time"

	"go-admin/internal/middleware"
	"go-admin/internal/model"
	"go-admin/internal/service"
	"go-admin/pkg/response"
	"go-admin/pkg/sanitize"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

type LoginLogDTO struct {
	ID        int64  `json:"id"`
	UserID    *int64 `json:"userId"`
	Username  string `json:"username"`
	Nickname  string `json:"nickname"`
	DeptID    *int64 `json:"deptId"`
	DeptName  string `json:"deptName"`
	IP        string `json:"ip"`
	Browser   string `json:"browser"`
	OS        string `json:"os"`
	Status    string `json:"status"`
	Message   string `json:"message"`
	CreatedAt string `json:"createdAt"`
}

func (h *Handlers) appendLoginLog(c *gin.Context, status, message, username string, user *model.User) {
	ua := c.Request.UserAgent()
	if len(ua) > 500 {
		ua = ua[:500]
	}
	browser, osName := service.ParseUserAgentSummary(ua)
	if len(username) > 50 {
		username = username[:50]
	}
	rec := model.LoginLog{
		Username:  username,
		IP:        c.ClientIP(),
		UserAgent: ua,
		Browser:   browser,
		OS:        osName,
		Status:    status,
		Message:   message,
	}
	if user != nil {
		uid := user.ID
		rec.UserID = &uid
		rec.Username = user.Username
		rec.Nickname = user.Nickname
		rec.DeptID = user.DeptID
	}
	_ = h.DB.Create(&rec).Error

	capLimit := h.Cfg.GetInt("sys.log.retentionCap", 2000, 200, 10000)
	var total int64
	h.DB.Model(&model.LoginLog{}).Count(&total)
	if total > int64(capLimit) {
		var cutoff model.LoginLog
		if err := h.DB.Order("id DESC").Offset(capLimit - 1).Limit(1).First(&cutoff).Error; err == nil {
			_ = h.DB.Where("id < ?", cutoff.ID).Delete(&model.LoginLog{}).Error
		}
	}
}

func (h *Handlers) filteredLoginLogsQuery(c *gin.Context, auth *service.AuthContext) (*gorm.DB, bool) {
	q := h.DB.Model(&model.LoginLog{})

	if !auth.DataScope.IsAll {
		var deptIDs []int64
		for id := range auth.DataScope.AllowedDeptIDs {
			deptIDs = append(deptIDs, id)
		}
		var allowedUserIDs []int64
		if len(deptIDs) > 0 {
			h.DB.Unscoped().Model(&model.User{}).Where("dept_id IN ?", deptIDs).Pluck("id", &allowedUserIDs)
		}
		if auth.DataScope.IncludeSelf {
			allowedUserIDs = append(allowedUserIDs, auth.User.ID)
		}
		if len(allowedUserIDs) == 0 {
			return q, false
		}
		q = q.Where("user_id IS NOT NULL AND user_id IN ?", allowedUserIDs)
	}

	if status := strings.TrimSpace(c.Query("status")); status != "" {
		q = q.Where("status = ?", status)
	}
	if kw := strings.TrimSpace(c.Query("keyword")); kw != "" {
		like := "%" + kw + "%"
		q = q.Where(
			"username ILIKE ? OR nickname ILIKE ? OR ip ILIKE ? OR message ILIKE ? OR browser ILIKE ? OR os ILIKE ?",
			like, like, like, like, like, like,
		)
	}
	if startRaw := strings.TrimSpace(c.Query("startDate")); startRaw != "" {
		if t, err := time.Parse("2006-01-02", startRaw); err == nil {
			q = q.Where("created_at >= ?", t.UTC())
		} else if t, err := time.Parse(time.RFC3339, startRaw); err == nil {
			q = q.Where("created_at >= ?", t.UTC())
		}
	}
	if endRaw := strings.TrimSpace(c.Query("endDate")); endRaw != "" {
		if t, err := time.Parse("2006-01-02", endRaw); err == nil {
			q = q.Where("created_at < ?", t.UTC().AddDate(0, 0, 1))
		} else if t, err := time.Parse(time.RFC3339, endRaw); err == nil {
			q = q.Where("created_at <= ?", t.UTC())
		}
	}
	return q, true
}

func (h *Handlers) serializeLoginLogs(logs []model.LoginLog) []LoginLogDTO {
	if len(logs) == 0 {
		return []LoginLogDTO{}
	}
	userIDSet := make(map[int64]bool)
	for _, l := range logs {
		if l.UserID != nil {
			userIDSet[*l.UserID] = true
		}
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
	for _, l := range logs {
		deptID := l.DeptID
		if l.UserID != nil {
			if u, ok := userMap[*l.UserID]; ok && u.DeptID != nil {
				deptID = u.DeptID
			}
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

	out := make([]LoginLogDTO, 0, len(logs))
	for _, l := range logs {
		nickname := l.Nickname
		deptID := l.DeptID
		if l.UserID != nil {
			if u, ok := userMap[*l.UserID]; ok {
				if u.Nickname != "" {
					nickname = u.Nickname
				}
				if u.DeptID != nil {
					deptID = u.DeptID
				}
			}
		}
		deptName := ""
		if deptID != nil {
			deptName = deptNameMap[*deptID]
		}
		out = append(out, LoginLogDTO{
			ID:        l.ID,
			UserID:    l.UserID,
			Username:  l.Username,
			Nickname:  nickname,
			DeptID:    deptID,
			DeptName:  deptName,
			IP:        l.IP,
			Browser:   l.Browser,
			OS:        l.OS,
			Status:    l.Status,
			Message:   l.Message,
			CreatedAt: l.CreatedAt.UTC().Format(time.RFC3339),
		})
	}
	return out
}

func (h *Handlers) LoginLogStats(c *gin.Context) {
	auth := middleware.GetAuth(c)
	q, hasAny := h.filteredLoginLogsQuery(c, auth)
	if !hasAny {
		response.OK(c, gin.H{
			"todayTotal":   0,
			"todaySuccess": 0,
			"todayFailed":  0,
			"lockedCount":  0,
			"uniqueIps":    0,
		})
		return
	}
	var all []model.LoginLog
	q.Find(&all)
	todayKey := time.Now().UTC().Format("2006-01-02")
	todayTotal := 0
	todaySuccess := 0
	todayFailed := 0
	lockedCount := 0
	ipSet := make(map[string]bool)
	for _, l := range all {
		if l.IP != "" {
			ipSet[l.IP] = true
		}
		if l.Status == "locked" {
			lockedCount++
		}
		if l.CreatedAt.UTC().Format("2006-01-02") == todayKey {
			if l.Status != "logout" {
				todayTotal++
			}
			if l.Status == "success" {
				todaySuccess++
			}
			if l.Status == "failed" || l.Status == "locked" || l.Status == "disabled" {
				todayFailed++
			}
		}
	}
	response.OK(c, gin.H{
		"todayTotal":   todayTotal,
		"todaySuccess": todaySuccess,
		"todayFailed":  todayFailed,
		"lockedCount":  lockedCount,
		"uniqueIps":    len(ipSet),
	})
}

func (h *Handlers) ListLoginLogs(c *gin.Context) {
	auth := middleware.GetAuth(c)
	page, pageSize := parsePagination(c)
	q, hasAny := h.filteredLoginLogsQuery(c, auth)
	if !hasAny {
		response.OKPage(c, []LoginLogDTO{}, 0)
		return
	}
	var total int64
	if err := q.Count(&total).Error; err != nil {
		response.Fail(c, 500, "统计登录日志失败")
		return
	}
	var rows []model.LoginLog
	if err := q.Order("id DESC").Offset((page - 1) * pageSize).Limit(pageSize).Find(&rows).Error; err != nil {
		response.Fail(c, 500, "查询登录日志失败")
		return
	}
	response.OKPage(c, h.serializeLoginLogs(rows), total)
}

func (h *Handlers) ExportLoginLogsCSV(c *gin.Context) {
	auth := middleware.GetAuth(c)
	q, hasAny := h.filteredLoginLogsQuery(c, auth)
	var rows []model.LoginLog
	if hasAny {
		if err := q.Order("id DESC").Limit(10000).Find(&rows).Error; err != nil {
			response.Fail(c, 500, "导出登录日志失败")
			return
		}
	}
	serialized := h.serializeLoginLogs(rows)
	statusLabels := map[string]string{
		"success":  "登录成功",
		"failed":   "登录失败",
		"locked":   "触发锁定",
		"disabled": "账号禁用",
		"logout":   "退出登录",
	}
	header := []string{"ID", "账号", "昵称", "所属部门", "来源 IP", "浏览器", "操作系统", "状态", "说明", "时间"}
	var sb strings.Builder
	sb.WriteString("\xEF\xBB\xBF")
	for i, col := range header {
		if i > 0 {
			sb.WriteByte(',')
		}
		sb.WriteString(sanitize.CSVCell(col))
	}
	for _, rec := range serialized {
		sb.WriteString("\r\n")
		nick := rec.Nickname
		if nick == "" {
			nick = "-"
		}
		dept := rec.DeptName
		if dept == "" {
			dept = "-"
		}
		label := statusLabels[rec.Status]
		if label == "" {
			label = rec.Status
		}
		row := []string{
			strconv.FormatInt(rec.ID, 10),
			rec.Username,
			nick,
			dept,
			rec.IP,
			rec.Browser,
			rec.OS,
			label,
			rec.Message,
			rec.CreatedAt,
		}
		for i, col := range row {
			if i > 0 {
				sb.WriteByte(',')
			}
			sb.WriteString(sanitize.CSVCell(col))
		}
	}
	c.Header("Content-Type", "text/csv; charset=utf-8")
	c.Header("Content-Disposition", `attachment; filename="login-logs.csv"`)
	c.String(http.StatusOK, sb.String())
}
