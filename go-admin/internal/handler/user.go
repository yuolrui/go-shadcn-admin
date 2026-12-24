package handler

import (
	"fmt"
	"net/http"
	"strconv"
	"strings"

	"go-admin/internal/middleware"
	"go-admin/internal/model"
	"go-admin/internal/service"
	"go-admin/pkg/hash"
	"go-admin/pkg/response"
	"go-admin/pkg/sanitize"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

func (h *Handlers) filteredUsersQuery(c *gin.Context, auth *service.AuthContext) (*gorm.DB, bool) {
	tx := h.DB.Model(&model.User{})

	// Enforce Data Scope
	if !auth.DataScope.IsAll {
		var deptIDs []int64
		for id := range auth.DataScope.AllowedDeptIDs {
			deptIDs = append(deptIDs, id)
		}
		switch {
		case auth.DataScope.IncludeSelf && len(deptIDs) > 0:
			tx = tx.Where("(id = ? OR dept_id IN ?)", auth.User.ID, deptIDs)
		case auth.DataScope.IncludeSelf:
			tx = tx.Where("id = ?", auth.User.ID)
		case len(deptIDs) > 0:
			tx = tx.Where("dept_id IN ?", deptIDs)
		default:
			return tx, false
		}
	}

	if kw := strings.TrimSpace(c.Query("keyword")); kw != "" {
		like := "%" + strings.ToLower(kw) + "%"
		tx = tx.Where(
			"(LOWER(username) LIKE ? OR LOWER(nickname) LIKE ? OR LOWER(email) LIKE ? OR LOWER(phone) LIKE ?)",
			like, like, like, like,
		)
	}
	if st := strings.TrimSpace(c.Query("status")); st == "0" || st == "1" {
		tx = tx.Where("status = ?", st)
	}
	if ridStr := strings.TrimSpace(c.Query("roleId")); ridStr != "" {
		if rid, err := strconv.ParseInt(ridStr, 10, 64); err == nil && rid > 0 {
			tx = tx.Where("id IN (SELECT user_id FROM user_roles WHERE role_id = ?)", rid)
		}
	}
	if deptStr := strings.TrimSpace(c.Query("deptId")); deptStr != "" {
		if did, err := strconv.ParseInt(deptStr, 10, 64); err == nil && did > 0 {
			var allDepts []model.Department
			h.DB.Find(&allDepts)
			desc := service.CollectDeptDescendantIDs(allDepts, did)
			ids := make([]int64, 0, len(desc))
			for id := range desc {
				ids = append(ids, id)
			}
			tx = tx.Where("dept_id IN ?", ids)
		}
	}
	return tx, true
}

func (h *Handlers) ListUsers(c *gin.Context) {
	auth := middleware.GetAuth(c)
	page, pageSize := parsePagination(c)

	tx, hasScope := h.filteredUsersQuery(c, auth)
	if !hasScope {
		response.OKPage(c, []UserDTO{}, 0)
		return
	}

	var total int64
	tx.Count(&total)

	var users []model.User
	tx.Order("id DESC").Offset((page - 1) * pageSize).Limit(pageSize).Find(&users)
	response.OKPage(c, h.serializeUsers(users), total)
}

func (h *Handlers) ExportUsersCSV(c *gin.Context) {
	auth := middleware.GetAuth(c)
	tx, hasScope := h.filteredUsersQuery(c, auth)
	var users []model.User
	if hasScope {
		tx.Order("id DESC").Find(&users)
	}
	serialized := h.serializeUsers(users)

	var b strings.Builder
	b.WriteString("\xEF\xBB\xBF")
	header := []string{"用户名", "昵称", "所属部门", "角色", "邮箱", "手机号", "状态", "创建时间"}
	for i, col := range header {
		if i > 0 {
			b.WriteByte(',')
		}
		b.WriteString(sanitize.CSVCell(col))
	}
	b.WriteString("\r\n")

	for _, u := range serialized {
		var roleNames []string
		for _, r := range u.Roles {
			roleNames = append(roleNames, r.RoleName)
		}
		roleText := strings.Join(roleNames, " / ")
		if roleText == "" {
			roleText = "-"
		}
		deptText := u.DeptName
		if deptText == "" {
			deptText = "-"
		}
		statusText := "禁用"
		if u.Status == 1 {
			statusText = "启用"
		}
		row := []string{u.Username, u.Nickname, deptText, roleText, u.Email, u.Phone, statusText, u.CreatedAt}
		for i, cell := range row {
			if i > 0 {
				b.WriteByte(',')
			}
			b.WriteString(sanitize.CSVCell(cell))
		}
		b.WriteString("\r\n")
	}

	c.Header("Content-Type", "text/csv; charset=utf-8")
	c.Header("Content-Disposition", `attachment; filename="users-export.csv"`)
	c.String(http.StatusOK, b.String())
}

func (h *Handlers) CreateUser(c *gin.Context) {
	auth := middleware.GetAuth(c)
	var req struct {
		Username string  `json:"username" binding:"required,min=3,max=32"`
		Password string  `json:"password" binding:"required"`
		Nickname string  `json:"nickname" binding:"required,max=40"`
		Phone    string  `json:"phone" binding:"max=20"`
		Email    string  `json:"email" binding:"omitempty,email,max=120"`
		Gender   string  `json:"gender" binding:"omitempty,oneof=0 1 2"`
		Status   *int16  `json:"status"`
		DeptID   *int64  `json:"deptId"`
		Remark   string  `json:"remark" binding:"max=200"`
		RoleIDs  []int64 `json:"roleIds"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, 400, "参数校验失败")
		return
	}
	if msg := h.Cfg.ValidatePasswordPolicy(req.Password); msg != "" {
		response.Fail(c, 400, msg)
		return
	}

	var count int64
	h.DB.Model(&model.User{}).Where("username = ?", strings.TrimSpace(req.Username)).Count(&count)
	if count > 0 {
		response.Fail(c, 409, "用户名已存在")
		return
	}

	// Prevent non-super_admin from assigning super_admin role
	var superRole model.Role
	if err := h.DB.Where("role_code = ?", "super_admin").First(&superRole).Error; err == nil && !auth.IsSuperAdmin {
		for _, rid := range req.RoleIDs {
			if rid == superRole.ID {
				response.Fail(c, 403, "仅超级管理员可授予超级管理员角色")
				return
			}
		}
	}

	if req.DeptID != nil {
		var dept model.Department
		if err := h.DB.First(&dept, *req.DeptID).Error; err != nil {
			response.Fail(c, 400, "所选部门不存在")
			return
		}
	}
	if !auth.DataScope.CanAccessDeptID(req.DeptID) {
		response.Fail(c, 403, "无权在当前数据权限范围外的部门创建用户")
		return
	}

	hashed, err := hash.HashPassword(req.Password)
	if err != nil {
		response.Fail(c, 500, "密码加密失败")
		return
	}
	status := int16(1)
	if req.Status != nil && (*req.Status == 0 || *req.Status == 1) {
		status = *req.Status
	}
	gender := req.Gender
	if gender == "" {
		gender = "0"
	}

	user := model.User{
		Username: strings.TrimSpace(req.Username),
		Password: hashed,
		Nickname: strings.TrimSpace(req.Nickname),
		Phone:    strings.TrimSpace(req.Phone),
		Email:    strings.TrimSpace(req.Email),
		Gender:   gender,
		Status:   status,
		DeptID:   req.DeptID,
		Remark:   strings.TrimSpace(req.Remark),
	}

	if err := h.DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Create(&user).Error; err != nil {
			return err
		}
		if len(req.RoleIDs) > 0 {
			var validRoles []model.Role
			tx.Where("id IN ?", req.RoleIDs).Find(&validRoles)
			for _, r := range validRoles {
				if err := tx.Create(&model.UserRole{UserID: user.ID, RoleID: r.ID}).Error; err != nil {
					return err
				}
			}
		}
		return nil
	}); err != nil {
		response.Fail(c, 500, "创建用户失败")
		return
	}

	h.WebhookSvc.DispatchEvent("user.created", gin.H{
		"id":       user.ID,
		"username": user.Username,
		"nickname": user.Nickname,
		"status":   user.Status,
		"deptId":   user.DeptID,
	}, auth.User.Username)
	response.OK(c, h.serializeUser(user))
}

func (h *Handlers) UpdateUser(c *gin.Context) {
	auth := middleware.GetAuth(c)
	id, ok := parseID(c, "id")
	if !ok {
		response.Fail(c, 400, "无效的用户 ID")
		return
	}
	var req struct {
		Nickname string `json:"nickname" binding:"required,max=40"`
		Phone    string `json:"phone" binding:"max=20"`
		Email    string `json:"email" binding:"omitempty,email,max=120"`
		Gender   string `json:"gender" binding:"omitempty,oneof=0 1 2"`
		Status   *int16 `json:"status" binding:"required"`
		DeptID   *int64 `json:"deptId"`
		Remark   string `json:"remark" binding:"max=200"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, 400, "参数校验失败")
		return
	}

	var user model.User
	if err := h.DB.First(&user, id).Error; err != nil {
		response.Fail(c, 404, "用户不存在")
		return
	}
	if !auth.DataScope.CanAccessUser(auth.User.ID, user) {
		response.Fail(c, 403, "该用户不在当前角色的数据权限范围内")
		return
	}
	if targetCtx, err := h.AuthSvc.LoadAuthContext(user.ID); err == nil && targetCtx.IsSuperAdmin && !auth.IsSuperAdmin {
		response.Fail(c, 403, "超级管理员账号仅超管可操作")
		return
	}
	if req.DeptID != nil {
		var dept model.Department
		if err := h.DB.First(&dept, *req.DeptID).Error; err != nil {
			response.Fail(c, 400, "所选部门不存在")
			return
		}
		if !auth.DataScope.CanAccessDeptID(req.DeptID) {
			response.Fail(c, 403, "无权将用户移动至当前数据权限范围外的部门")
			return
		}
	}

	user.Nickname = strings.TrimSpace(req.Nickname)
	user.Phone = strings.TrimSpace(req.Phone)
	user.Email = strings.TrimSpace(req.Email)
	if req.Gender != "" {
		user.Gender = req.Gender
	}
	if *req.Status == 0 || *req.Status == 1 {
		user.Status = *req.Status
	}
	user.DeptID = req.DeptID
	user.Remark = strings.TrimSpace(req.Remark)

	if err := h.DB.Save(&user).Error; err != nil {
		response.Fail(c, 500, "更新用户失败")
		return
	}
	response.OK(c, h.serializeUser(user))
}

func (h *Handlers) DeleteUser(c *gin.Context) {
	auth := middleware.GetAuth(c)
	id, ok := parseID(c, "id")
	if !ok {
		response.Fail(c, 400, "无效的用户 ID")
		return
	}
	if id == auth.User.ID {
		response.Fail(c, 400, "不可删除当前登录账号")
		return
	}
	var user model.User
	if err := h.DB.First(&user, id).Error; err != nil {
		response.Fail(c, 404, "用户不存在")
		return
	}
	if !auth.DataScope.CanAccessUser(auth.User.ID, user) {
		response.Fail(c, 403, "该用户不在当前角色的数据权限范围内")
		return
	}
	if targetCtx, err := h.AuthSvc.LoadAuthContext(user.ID); err == nil && targetCtx.IsSuperAdmin {
		response.Fail(c, 403, "不可删除超级管理员账号")
		return
	}
	if err := h.DB.Delete(&user).Error; err != nil {
		response.Fail(c, 500, "删除失败")
		return
	}
	response.OK(c, nil)
}

func (h *Handlers) ToggleUserStatus(c *gin.Context) {
	auth := middleware.GetAuth(c)
	id, ok := parseID(c, "id")
	if !ok {
		response.Fail(c, 400, "无效的用户 ID")
		return
	}
	var req struct {
		Status *int16 `json:"status" binding:"required"`
	}
	if err := c.ShouldBindJSON(&req); err != nil || (*req.Status != 0 && *req.Status != 1) {
		response.Fail(c, 400, "状态参数不合法")
		return
	}
	if id == auth.User.ID && *req.Status == 0 {
		response.Fail(c, 400, "不可禁用当前登录账号")
		return
	}
	var user model.User
	if err := h.DB.First(&user, id).Error; err != nil {
		response.Fail(c, 404, "用户不存在")
		return
	}
	if !auth.DataScope.CanAccessUser(auth.User.ID, user) {
		response.Fail(c, 403, "该用户不在当前角色的数据权限范围内")
		return
	}
	if targetCtx, err := h.AuthSvc.LoadAuthContext(user.ID); err == nil && targetCtx.IsSuperAdmin && !auth.IsSuperAdmin {
		response.Fail(c, 403, "超级管理员账号仅超管可操作")
		return
	}
	user.Status = *req.Status
	h.DB.Model(&user).Update("status", user.Status)
	if user.Status == 0 {
		h.AuthSvc.RevokeUserSessions(user.ID, auth.User.Username, "")
	}
	msg := "已禁用账号"
	if user.Status == 1 {
		msg = "已启用账号"
	}
	h.WebhookSvc.DispatchEvent("user.status_changed", gin.H{
		"id":       user.ID,
		"username": user.Username,
		"status":   user.Status,
	}, auth.User.Username)
	c.JSON(http.StatusOK, response.Envelope{Code: 200, Msg: msg, Data: h.serializeUser(user)})
}

func (h *Handlers) AssignUserRoles(c *gin.Context) {
	auth := middleware.GetAuth(c)
	id, ok := parseID(c, "id")
	if !ok {
		response.Fail(c, 400, "无效的用户 ID")
		return
	}
	var req struct {
		RoleIDs []int64 `json:"roleIds" binding:"required"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, 400, "角色 ID 列表格式错误")
		return
	}
	var user model.User
	if err := h.DB.First(&user, id).Error; err != nil {
		response.Fail(c, 404, "用户不存在")
		return
	}
	if !auth.DataScope.CanAccessUser(auth.User.ID, user) {
		response.Fail(c, 403, "该用户不在当前角色的数据权限范围内")
		return
	}
	if targetCtx, err := h.AuthSvc.LoadAuthContext(user.ID); err == nil && targetCtx.IsSuperAdmin && !auth.IsSuperAdmin {
		response.Fail(c, 403, "超级管理员账号仅超管可操作")
		return
	}
	var superRole model.Role
	if err := h.DB.Where("role_code = ?", "super_admin").First(&superRole).Error; err == nil && !auth.IsSuperAdmin {
		for _, rid := range req.RoleIDs {
			if rid == superRole.ID {
				response.Fail(c, 403, "仅超级管理员可授予超级管理员角色")
				return
			}
		}
	}

	if err := h.DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Where("user_id = ?", user.ID).Delete(&model.UserRole{}).Error; err != nil {
			return err
		}
		if len(req.RoleIDs) > 0 {
			var validRoles []model.Role
			tx.Where("id IN ?", req.RoleIDs).Find(&validRoles)
			for _, r := range validRoles {
				if err := tx.Create(&model.UserRole{UserID: user.ID, RoleID: r.ID}).Error; err != nil {
					return err
				}
			}
		}
		return nil
	}); err != nil {
		response.Fail(c, 500, fmt.Sprintf("保存角色失败: %v", err))
		return
	}

	response.OK(c, h.serializeUser(user))
}

func (h *Handlers) ResetUserPassword(c *gin.Context) {
	auth := middleware.GetAuth(c)
	id, ok := parseID(c, "id")
	if !ok {
		response.Fail(c, 400, "无效的用户 ID")
		return
	}
	var req struct {
		Password string `json:"password" binding:"required"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, 400, "请输入新密码")
		return
	}
	if msg := h.Cfg.ValidatePasswordPolicy(req.Password); msg != "" {
		response.Fail(c, 400, msg)
		return
	}
	var user model.User
	if err := h.DB.First(&user, id).Error; err != nil {
		response.Fail(c, 404, "用户不存在")
		return
	}
	if !auth.DataScope.CanAccessUser(auth.User.ID, user) {
		response.Fail(c, 403, "该用户不在当前角色的数据权限范围内")
		return
	}
	if targetCtx, err := h.AuthSvc.LoadAuthContext(user.ID); err == nil && targetCtx.IsSuperAdmin && !auth.IsSuperAdmin {
		response.Fail(c, 403, "超级管理员账号仅超管可操作")
		return
	}
	hashed, err := hash.HashPassword(req.Password)
	if err != nil {
		response.Fail(c, 500, "密码加密失败")
		return
	}
	h.DB.Model(&user).Update("password", hashed)
	h.AuthSvc.RevokeUserSessions(user.ID, auth.User.Username, "")
	c.JSON(http.StatusOK, response.Envelope{Code: 200, Msg: "密码已重置，相关在线会话已强制下线", Data: nil})
}
