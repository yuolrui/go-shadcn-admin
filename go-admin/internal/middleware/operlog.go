package middleware

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"time"

	"go-admin/internal/model"
	"go-admin/internal/service"
	"go-admin/pkg/sanitize"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

func inferAction(method, path string) string {
	switch {
	case strings.Contains(path, "/auth/login"):
		return "账号登录"
	case strings.Contains(path, "/auth/logout"):
		return "退出登录"
	case strings.Contains(path, "/auth/password"):
		return "修改本人密码"
	case strings.Contains(path, "/auth/profile"):
		return "更新个人资料"
	case strings.Contains(path, "/users/export"):
		return "导出用户 CSV"
	case strings.Contains(path, "/logs/export"):
		return "导出操作日志 CSV"
	case strings.Contains(path, "/login-logs/export"):
		return "导出登录日志 CSV"
	case strings.Contains(path, "/users") && strings.HasSuffix(path, "/status"):
		return "切换用户状态"
	case strings.Contains(path, "/users") && strings.HasSuffix(path, "/roles"):
		return "分配用户角色"
	case strings.Contains(path, "/users") && strings.HasSuffix(path, "/password"):
		return "重置用户密码"
	case strings.Contains(path, "/roles") && strings.HasSuffix(path, "/data-scope"):
		return "配置角色数据权限"
	case strings.Contains(path, "/roles") && strings.HasSuffix(path, "/menus"):
		return "分配角色权限"
	case strings.HasPrefix(path, "/api/v1/users"):
		return crudVerb(method, "用户")
	case strings.HasPrefix(path, "/api/v1/depts"):
		return crudVerb(method, "部门")
	case strings.HasPrefix(path, "/api/v1/roles"):
		return crudVerb(method, "角色")
	case strings.HasPrefix(path, "/api/v1/menus"):
		return crudVerb(method, "菜单")
	case strings.HasPrefix(path, "/api/v1/dicts") && strings.Contains(path, "/items"):
		return crudVerb(method, "字典项")
	case strings.HasPrefix(path, "/api/v1/dicts"):
		return crudVerb(method, "字典类型")
	case strings.HasPrefix(path, "/api/v1/configs"):
		return crudVerb(method, "系统配置")
	case strings.Contains(path, "/notices/read-all"):
		return "全部标记公告已读"
	case strings.Contains(path, "/notices") && strings.HasSuffix(path, "/read"):
		return "阅读公告"
	case strings.Contains(path, "/notices") && strings.HasSuffix(path, "/status"):
		return "发布/撤回公告"
	case strings.HasPrefix(path, "/api/v1/notices"):
		return crudVerb(method, "公告")
	case strings.Contains(path, "/sessions/user/") && strings.HasSuffix(path, "/revoke-all"):
		return "强退用户全部会话"
	case method == http.MethodDelete && strings.Contains(path, "/auth/sessions/"):
		return "下线本人设备会话"
	case method == http.MethodDelete && strings.HasPrefix(path, "/api/v1/sessions/"):
		return "强制下线会话"
	case strings.Contains(path, "/ip-rules/test"):
		return "测试 IP 访问规则"
	case strings.Contains(path, "/ip-rules") && strings.HasSuffix(path, "/status"):
		return "启停 IP 访问规则"
	case strings.HasPrefix(path, "/api/v1/ip-rules"):
		return crudVerb(method, "IP 访问规则")
	case strings.Contains(path, "/jobs/logs/clear"):
		return "清空任务执行日志"
	case strings.Contains(path, "/jobs") && strings.HasSuffix(path, "/run"):
		return "手动执行定时任务"
	case strings.Contains(path, "/jobs") && strings.HasSuffix(path, "/status"):
		return "启停定时任务"
	case strings.HasPrefix(path, "/api/v1/jobs"):
		return crudVerb(method, "定时任务")
	case strings.Contains(path, "/api-keys") && strings.HasSuffix(path, "/rotate"):
		return "轮换 API 密钥"
	case strings.Contains(path, "/api-keys") && strings.HasSuffix(path, "/status"):
		return "启停 API 密钥"
	case strings.HasPrefix(path, "/api/v1/api-keys"):
		return crudVerb(method, "API 密钥")
	case strings.Contains(path, "/webhooks/deliveries/clear"):
		return "清空 Webhook 投递日志"
	case strings.Contains(path, "/webhooks/deliveries/") && strings.HasSuffix(path, "/retry"):
		return "重试 Webhook 投递"
	case strings.Contains(path, "/webhooks") && strings.HasSuffix(path, "/rotate-secret"):
		return "轮换 Webhook 密钥"
	case strings.Contains(path, "/webhooks") && strings.HasSuffix(path, "/test"):
		return "测试发送 Webhook"
	case strings.Contains(path, "/webhooks") && strings.HasSuffix(path, "/status"):
		return "启停 Webhook 订阅"
	case strings.HasPrefix(path, "/api/v1/webhooks"):
		return crudVerb(method, "Webhook")
	default:
		return method + " " + path
	}
}

func crudVerb(method, resource string) string {
	switch method {
	case http.MethodPost:
		return "新增" + resource
	case http.MethodPut, http.MethodPatch:
		return "编辑" + resource
	case http.MethodDelete:
		return "删除" + resource
	default:
		return resource
	}
}

func OperationLog(db *gorm.DB, cfgSvc *service.ConfigService) gin.HandlerFunc {
	return func(c *gin.Context) {
		started := time.Now()
		method := c.Request.Method
		path := c.Request.URL.Path

		shouldLog := method == http.MethodPost ||
			method == http.MethodPut ||
			method == http.MethodPatch ||
			method == http.MethodDelete ||
			strings.HasSuffix(path, "/users/export") ||
			strings.HasSuffix(path, "/logs/export") ||
			strings.HasSuffix(path, "/login-logs/export")

		var params string
		if shouldLog {
			if method == http.MethodGet {
				qMap := make(map[string]interface{}, len(c.Request.URL.Query()))
				for k, v := range c.Request.URL.Query() {
					if len(v) > 0 {
						qMap[k] = v[0]
					}
				}
				raw, _ := json.Marshal(sanitize.MaskSensitive(qMap))
				params = string(raw)
			} else if c.Request.Body != nil {
				bodyBytes, _ := io.ReadAll(io.LimitReader(c.Request.Body, 64*1024))
				c.Request.Body = io.NopCloser(bytes.NewBuffer(bodyBytes))
				params = sanitize.MaskJSONBytes(bodyBytes, 1000)
			}
		}
		if params == "" {
			params = "{}"
		}

		c.Next()

		if !shouldLog {
			return
		}

		auth := GetAuth(c)
		var userID int64
		username := "anonymous"
		nickname := "未登录访客"
		if auth != nil {
			userID = auth.User.ID
			username = auth.User.Username
			nickname = auth.User.Nickname
		}

		action := inferAction(method, path)
		if custom, ok := c.Get(LogActionKey); ok {
			if s, okStr := custom.(string); okStr && s != "" {
				action = s
			}
		}

		ua := c.Request.UserAgent()
		if len(ua) > 500 {
			ua = ua[:500]
		}
		duration := int(time.Since(started).Milliseconds())
		if duration < 1 {
			duration = 1
		}

		rec := model.OperationLog{
			UserID:     userID,
			Username:   username,
			Nickname:   nickname,
			IP:         c.ClientIP(),
			Method:     method,
			Path:       path,
			Action:     action,
			Params:     params,
			StatusCode: c.Writer.Status(),
			DurationMs: duration,
			UserAgent:  ua,
		}
		_ = db.Create(&rec).Error

		// Apply dynamic log retention cap asynchronously-safe inside bounded delete
		capLimit := cfgSvc.GetInt("sys.log.retentionCap", 2000, 200, 10000)
		var total int64
		db.Model(&model.OperationLog{}).Count(&total)
		if total > int64(capLimit) {
			var cutoff model.OperationLog
			if err := db.Order("id DESC").Offset(capLimit - 1).Limit(1).First(&cutoff).Error; err == nil {
				_ = db.Where("id < ?", cutoff.ID).Delete(&model.OperationLog{}).Error
			}
		}
	}
}
