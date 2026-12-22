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

func (h *Handlers) filteredLogsQuery(c *gin.Context, auth *service.AuthContext) (*gorm.DB, bool) {
	q := h.DB.Model(&model.OperationLog{})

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
		q = q.Where("user_id IN ?", allowedUserIDs)
	}

	if username := strings.TrimSpace(c.Query("username")); username != "" {
		like := "%" + username + "%"
		q = q.Where("username ILIKE ? OR nickname ILIKE ?", like, like)
	}
	if path := strings.TrimSpace(c.Query("path")); path != "" {
		q = q.Where("path ILIKE ?", "%"+path+"%")
	}
	if method := strings.ToUpper(strings.TrimSpace(c.Query("method"))); method != "" {
		q = q.Where("method = ?", method)
	}
	if scStr := strings.TrimSpace(c.Query("statusCode")); scStr != "" {
		if sc, err := strconv.Atoi(scStr); err == nil {
			q = q.Where("status_code = ?", sc)
		}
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

func (h *Handlers) ListLogs(c *gin.Context) {
	auth := middleware.GetAuth(c)
	page, pageSize := parsePagination(c)
	q, hasAny := h.filteredLogsQuery(c, auth)
	if !hasAny {
		response.OKPage(c, []model.OperationLog{}, 0)
		return
	}

	var total int64
	if err := q.Count(&total).Error; err != nil {
		response.Fail(c, 500, "统计操作日志失败")
		return
	}
	var logs []model.OperationLog
	if err := q.Order("id DESC").Offset((page - 1) * pageSize).Limit(pageSize).Find(&logs).Error; err != nil {
		response.Fail(c, 500, "查询操作日志失败")
		return
	}
	response.OKPage(c, logs, total)
}

func (h *Handlers) ExportLogsCSV(c *gin.Context) {
	auth := middleware.GetAuth(c)
	q, hasAny := h.filteredLogsQuery(c, auth)

	var logs []model.OperationLog
	if hasAny {
		if err := q.Order("id DESC").Limit(10000).Find(&logs).Error; err != nil {
			response.Fail(c, 500, "导出操作日志失败")
			return
		}
	}

	header := []string{"ID", "操作人", "账号", "动作", "方法", "请求路径", "状态码", "耗时(ms)", "来源 IP", "操作时间", "脱敏参数"}
	var sb strings.Builder
	sb.WriteString("\xEF\xBB\xBF")
	for i, hCol := range header {
		if i > 0 {
			sb.WriteByte(',')
		}
		sb.WriteString(sanitize.CSVCell(hCol))
	}
	for _, rec := range logs {
		sb.WriteString("\r\n")
		row := []string{
			strconv.FormatInt(rec.ID, 10),
			rec.Nickname,
			rec.Username,
			rec.Action,
			rec.Method,
			rec.Path,
			strconv.Itoa(rec.StatusCode),
			strconv.Itoa(rec.DurationMs),
			rec.IP,
			rec.CreatedAt.UTC().Format(time.RFC3339),
			rec.Params,
		}
		for i, col := range row {
			if i > 0 {
				sb.WriteByte(',')
			}
			sb.WriteString(sanitize.CSVCell(col))
		}
	}

	c.Header("Content-Type", "text/csv; charset=utf-8")
	c.Header("Content-Disposition", `attachment; filename="operation-logs.csv"`)
	c.String(http.StatusOK, sb.String())
}
