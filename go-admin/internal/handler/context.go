package handler

import (
	"strconv"

	"go-admin/internal/model"
	"go-admin/internal/service"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

type Handlers struct {
	DB         *gorm.DB
	Cfg        *service.ConfigService
	AuthSvc    *service.AuthService
	Limiter    *service.LoginLimiter
	WebhookSvc *service.WebhookService
}

func New(db *gorm.DB, cfg *service.ConfigService, authSvc *service.AuthService, limiter *service.LoginLimiter, webhookSvc *service.WebhookService) *Handlers {
	return &Handlers{
		DB:         db,
		Cfg:        cfg,
		AuthSvc:    authSvc,
		Limiter:    limiter,
		WebhookSvc: webhookSvc,
	}
}

func parsePagination(c *gin.Context) (page, pageSize int) {
	page, _ = strconv.Atoi(c.DefaultQuery("page", "1"))
	if page < 1 {
		page = 1
	}
	pageSize, _ = strconv.Atoi(c.DefaultQuery("pageSize", "10"))
	if pageSize < 1 {
		pageSize = 10
	}
	if pageSize > 100 {
		pageSize = 100
	}
	return page, pageSize
}

func parseID(c *gin.Context, param string) (int64, bool) {
	id, err := strconv.ParseInt(c.Param(param), 10, 64)
	if err != nil || id <= 0 {
		return 0, false
	}
	return id, true
}

type RoleSummaryDTO struct {
	ID       int64  `json:"id"`
	RoleName string `json:"roleName"`
	RoleCode string `json:"roleCode"`
	Status   int16  `json:"status,omitempty"`
}

type UserDTO struct {
	ID        int64            `json:"id"`
	Username  string           `json:"username"`
	Nickname  string           `json:"nickname"`
	Phone     string           `json:"phone"`
	Email     string           `json:"email"`
	Gender    string           `json:"gender"`
	Status    int16            `json:"status"`
	DeptID    *int64           `json:"deptId"`
	DeptName  string           `json:"deptName"`
	Remark    string           `json:"remark"`
	RoleIDs   []int64          `json:"roleIds"`
	Roles     []RoleSummaryDTO `json:"roles"`
	CreatedAt string           `json:"createdAt"`
	UpdatedAt string           `json:"updatedAt"`
}

func (h *Handlers) serializeUsers(users []model.User) []UserDTO {
	if len(users) == 0 {
		return []UserDTO{}
	}
	userIDs := make([]int64, 0, len(users))
	deptIDSet := make(map[int64]bool)
	for _, u := range users {
		userIDs = append(userIDs, u.ID)
		if u.DeptID != nil {
			deptIDSet[*u.DeptID] = true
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

	var bindings []model.UserRole
	h.DB.Where("user_id IN ?", userIDs).Find(&bindings)
	roleIDSet := make(map[int64]bool)
	userRoleMap := make(map[int64][]int64)
	for _, b := range bindings {
		userRoleMap[b.UserID] = append(userRoleMap[b.UserID], b.RoleID)
		roleIDSet[b.RoleID] = true
	}

	var roleIDs []int64
	for id := range roleIDSet {
		roleIDs = append(roleIDs, id)
	}
	roleMap := make(map[int64]model.Role)
	if len(roleIDs) > 0 {
		var roles []model.Role
		h.DB.Where("id IN ?", roleIDs).Find(&roles)
		for _, r := range roles {
			roleMap[r.ID] = r
		}
	}

	out := make([]UserDTO, 0, len(users))
	for _, u := range users {
		rIDs := userRoleMap[u.ID]
		if rIDs == nil {
			rIDs = []int64{}
		}
		summaries := make([]RoleSummaryDTO, 0, len(rIDs))
		for _, rid := range rIDs {
			if r, ok := roleMap[rid]; ok {
				summaries = append(summaries, RoleSummaryDTO{
					ID:       r.ID,
					RoleName: r.RoleName,
					RoleCode: r.RoleCode,
				})
			}
		}
		var validDeptID *int64
		deptName := ""
		if u.DeptID != nil {
			if name, ok := deptNameMap[*u.DeptID]; ok {
				idCopy := *u.DeptID
				validDeptID = &idCopy
				deptName = name
			}
		}
		out = append(out, UserDTO{
			ID:        u.ID,
			Username:  u.Username,
			Nickname:  u.Nickname,
			Phone:     u.Phone,
			Email:     u.Email,
			Gender:    u.Gender,
			Status:    u.Status,
			DeptID:    validDeptID,
			DeptName:  deptName,
			Remark:    u.Remark,
			RoleIDs:   rIDs,
			Roles:     summaries,
			CreatedAt: u.CreatedAt.UTC().Format("2006-01-02T15:04:05Z07:00"),
			UpdatedAt: u.UpdatedAt.UTC().Format("2006-01-02T15:04:05Z07:00"),
		})
	}
	return out
}

func (h *Handlers) serializeUser(user model.User) UserDTO {
	return h.serializeUsers([]model.User{user})[0]
}
