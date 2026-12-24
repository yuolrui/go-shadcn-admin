package middleware

import (
	"strings"

	"go-admin/internal/service"
	"go-admin/pkg/jwtutil"
	"go-admin/pkg/response"

	"github.com/gin-gonic/gin"
)

const (
	AuthContextKey = "auth_context"
	LogActionKey   = "log_action"
)

func GetAuth(c *gin.Context) *service.AuthContext {
	v, ok := c.Get(AuthContextKey)
	if !ok {
		return nil
	}
	auth, _ := v.(*service.AuthContext)
	return auth
}

func JWTAuth(jwtMgr *jwtutil.Manager, authSvc *service.AuthService) gin.HandlerFunc {
	return func(c *gin.Context) {
		if rawKey := strings.TrimSpace(c.GetHeader("X-API-Key")); rawKey != "" {
			ctx, code, errMsg := authSvc.AuthenticateAPIKey(rawKey, c.ClientIP())
			if errMsg != "" {
				response.Fail(c, code, errMsg)
				c.Abort()
				return
			}
			c.Set(AuthContextKey, ctx)
			c.Next()
			return
		}

		header := strings.TrimSpace(c.GetHeader("Authorization"))
		if !strings.HasPrefix(header, "Bearer ") {
			response.Fail(c, 401, "未登录或登录状态已失效")
			c.Abort()
			return
		}
		token := strings.TrimSpace(strings.TrimPrefix(header, "Bearer "))
		claims, err := jwtMgr.Verify(token)
		if err != nil {
			response.Fail(c, 401, "登录令牌无效或已过期，请重新登录")
			c.Abort()
			return
		}

		if !authSvc.CheckAndTouchSession(claims.JTI) {
			response.Fail(c, 401, "当前会话已被强制下线或已过期，请重新登录")
			c.Abort()
			return
		}

		ctx, err := authSvc.LoadAuthContext(claims.UserID)
		if err != nil || ctx.User.Status != 1 {
			response.Fail(c, 401, "账号不存在或已被禁用")
			c.Abort()
			return
		}
		ctx.TokenJTI = claims.JTI
		if claims.ExpiresAt != nil {
			ctx.TokenExp = claims.ExpiresAt.Time
		}
		c.Set(AuthContextKey, ctx)
		c.Next()
	}
}

func RequirePermission(permission string) gin.HandlerFunc {
	return func(c *gin.Context) {
		auth := GetAuth(c)
		if auth == nil {
			response.Fail(c, 401, "未登录或登录状态已失效")
			c.Abort()
			return
		}
		if auth.HasPermission(permission) {
			c.Next()
			return
		}
		response.Fail(c, 403, "权限不足，缺少权限标识："+permission)
		c.Abort()
	}
}

func RequireAnyPermission(perms ...string) gin.HandlerFunc {
	return func(c *gin.Context) {
		auth := GetAuth(c)
		if auth == nil {
			response.Fail(c, 401, "未登录或登录状态已失效")
			c.Abort()
			return
		}
		for _, p := range perms {
			if auth.HasPermission(p) {
				c.Next()
				return
			}
		}
		response.Fail(c, 403, "权限不足")
		c.Abort()
	}
}
