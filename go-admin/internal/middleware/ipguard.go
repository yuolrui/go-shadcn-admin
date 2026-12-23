package middleware

import (
	"fmt"
	"net/http"
	"time"

	"go-admin/internal/model"
	"go-admin/internal/service"
	"go-admin/pkg/response"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

// IPGuard evaluates IP allow/deny rules on /api/v1 requests (skipping public site-config).
func IPGuard(db *gorm.DB) gin.HandlerFunc {
	return func(c *gin.Context) {
		if c.Request.Method == http.MethodGet && c.Request.URL.Path == "/api/v1/public/site-config" {
			c.Next()
			return
		}

		clientIP := service.NormalizeIP(c.ClientIP())
		var rules []model.IpRule
		if err := db.Find(&rules).Error; err != nil {
			c.Next()
			return
		}

		now := time.Now().UTC()
		result := service.EvaluateIPRules(clientIP, rules, now)
		if result.MatchedRule != nil {
			matched := result.MatchedRule
			shouldUpdate := !result.Allowed || matched.LastHitAt == nil || now.Sub(*matched.LastHitAt) > 60*time.Second
			if shouldUpdate {
				_ = db.Model(&model.IpRule{}).Where("id = ?", matched.ID).Updates(map[string]interface{}{
					"hit_count":   gorm.Expr("hit_count + 1"),
					"last_hit_at": now,
				}).Error
			}
		}

		if !result.Allowed {
			response.Fail(c, http.StatusForbidden, fmt.Sprintf("您的 IP 地址（%s）已被系统安全策略限制访问", clientIP))
			c.Abort()
			return
		}

		c.Next()
	}
}
