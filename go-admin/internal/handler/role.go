package handler

import (
	"fmt"
	"strings"

	"go-admin/internal/middleware"
	"go-admin/internal/model"
	"go-admin/internal/service"
	"go-admin/pkg/response"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

func (h *Handlers) RoleOptions(c *gin.Context) {
	var roles []model.Role
	h.DB.Order("sort ASC, id ASC").Find(&roles)
	out := make([]RoleSummaryDTO, 0, len(roles))
	for _, r := range roles {
		out = append(out, RoleSummaryDTO{
			ID:       r.ID,
			RoleName: r.RoleName,
			RoleCode: r.RoleCode,
			Status:   r.Status,
		})
	}
	response.OK(c, out)
}

func (h *Handlers) ListRoles(c *gin.Context) {
	page, pageSize := parsePagination(c)
	tx := h.DB.Model(&model.Role{})
	if kw := strings.TrimSpace(c.Query("keyword")); kw != "" {
		like := "%" + strings.ToLower(kw) + "%"
		tx = tx.Where("(LOWER(role_name) LIKE ? OR LOWER(role_code) LIKE ?)", like, like)
	}
	var total int64
	tx.Count(&total)

	var roles []model.Role
	tx.Order("sort ASC, id ASC").Offset((page - 1) * pageSize).Limit(pageSize).Find(&roles)

	var totalMenus int64
	h.DB.Model(&model.Menu{}).Count(&totalMenus)

	type roleDTO struct {
		model.Role
		DataScopeDeptIDs []int64 `json:"dataScopeDeptIds"`
		UserCount        int64   `json:"userCount"`
		MenuCount        int64   `json:"menuCount"`
	}

	out := make([]roleDTO, 0, len(roles))
	for _, r := range roles {
		var uCount, mCount int64
		h.DB.Table("user_roles ur").
			Joins("JOIN users u ON u.id = ur.user_id AND u.deleted_at IS NULL").
			Where("ur.role_id = ?", r.ID).
			Count(&uCount)
		if r.RoleCode == "super_admin" {
			mCount = totalMenus
		} else {
			h.DB.Model(&model.RoleMenu{}).Where("role_id = ?", r.ID).Count(&mCount)
		}
		var deptBindings []model.RoleDepartment
		h.DB.Where("role_id = ?", r.ID).Find(&deptBindings)
		deptIDs := make([]int64, 0, len(deptBindings))
		for _, b := range deptBindings {
			deptIDs = append(deptIDs, b.DeptID)
		}
		out = append(out, roleDTO{
			Role:             r,
			DataScopeDeptIDs: deptIDs,
			UserCount:        uCount,
			MenuCount:        mCount,
		})
	}
	response.OKPage(c, out, total)
}

func (h *Handlers) CreateRole(c *gin.Context) {
	var req struct {
		RoleName string `json:"roleName" binding:"required,max=40"`
		RoleCode string `json:"roleCode" binding:"required,min=2,max=40"`
		Sort     int    `json:"sort"`
		Status   *int16 `json:"status"`
		Remark   string `json:"remark" binding:"max=200"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, 400, "参数校验失败")
		return
	}
	var dup int64
	h.DB.Model(&model.Role{}).Where("role_code = ?", strings.TrimSpace(req.RoleCode)).Count(&dup)
	if dup > 0 {
		response.Fail(c, 409, "角色编码已存在")
		return
	}
	status := int16(1)
	if req.Status != nil && (*req.Status == 0 || *req.Status == 1) {
		status = *req.Status
	}
	role := model.Role{
		RoleName:  strings.TrimSpace(req.RoleName),
		RoleCode:  strings.TrimSpace(req.RoleCode),
		Sort:      req.Sort,
		Status:    status,
		DataScope: model.ScopeDeptAndChild, // Safe least-privilege default
		Remark:    strings.TrimSpace(req.Remark),
	}
	if err := h.DB.Create(&role).Error; err != nil {
		response.Fail(c, 500, "创建角色失败")
		return
	}
	response.OK(c, role)
}

func (h *Handlers) UpdateRole(c *gin.Context) {
	id, ok := parseID(c, "id")
	if !ok {
		response.Fail(c, 400, "无效的角色 ID")
		return
	}
	var req struct {
		RoleName string `json:"roleName" binding:"required,max=40"`
		RoleCode string `json:"roleCode" binding:"required,min=2,max=40"`
		Sort     int    `json:"sort"`
		Status   *int16 `json:"status"`
		Remark   string `json:"remark" binding:"max=200"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, 400, "参数校验失败")
		return
	}
	var role model.Role
	if err := h.DB.First(&role, id).Error; err != nil {
		response.Fail(c, 404, "角色不存在")
		return
	}
	if role.RoleCode == "super_admin" {
		response.Fail(c, 403, "超级管理员角色不可修改")
		return
	}
	var dup int64
	h.DB.Model(&model.Role{}).Where("id <> ? AND role_code = ?", id, strings.TrimSpace(req.RoleCode)).Count(&dup)
	if dup > 0 {
		response.Fail(c, 409, "角色编码已存在")
		return
	}
	role.RoleName = strings.TrimSpace(req.RoleName)
	role.RoleCode = strings.TrimSpace(req.RoleCode)
	role.Sort = req.Sort
	if req.Status != nil && (*req.Status == 0 || *req.Status == 1) {
		role.Status = *req.Status
	}
	role.Remark = strings.TrimSpace(req.Remark)
	h.DB.Save(&role)
	response.OK(c, role)
}

func (h *Handlers) DeleteRole(c *gin.Context) {
	id, ok := parseID(c, "id")
	if !ok {
		response.Fail(c, 400, "无效的角色 ID")
		return
	}
	var role model.Role
	if err := h.DB.First(&role, id).Error; err != nil {
		response.Fail(c, 404, "角色不存在")
		return
	}
	if role.RoleCode == "super_admin" {
		response.Fail(c, 403, "超级管理员角色不可删除")
		return
	}
	var boundCount int64
	h.DB.Table("user_roles ur").
		Joins("JOIN users u ON u.id = ur.user_id AND u.deleted_at IS NULL").
		Where("ur.role_id = ?", id).
		Count(&boundCount)
	if boundCount > 0 {
		response.Fail(c, 409, fmt.Sprintf("该角色仍关联 %d 名用户，请先解绑后再删除", boundCount))
		return
	}
	_ = h.DB.Transaction(func(tx *gorm.DB) error {
		tx.Where("role_id = ?", id).Delete(&model.RoleMenu{})
		tx.Where("role_id = ?", id).Delete(&model.RoleDepartment{})
		return tx.Delete(&role).Error
	})
	response.OK(c, nil)
}

func (h *Handlers) GetRoleMenus(c *gin.Context) {
	id, ok := parseID(c, "id")
	if !ok {
		response.Fail(c, 400, "无效的角色 ID")
		return
	}
	var role model.Role
	if err := h.DB.First(&role, id).Error; err != nil {
		response.Fail(c, 404, "角色不存在")
		return
	}
	var allMenus []model.Menu
	h.DB.Order("sort ASC, id ASC").Find(&allMenus)
	var menuIDs []int64
	if role.RoleCode == "super_admin" {
		for _, m := range allMenus {
			menuIDs = append(menuIDs, m.ID)
		}
	} else {
		var rms []model.RoleMenu
		h.DB.Where("role_id = ?", id).Find(&rms)
		for _, rm := range rms {
			menuIDs = append(menuIDs, rm.MenuID)
		}
	}
	if menuIDs == nil {
		menuIDs = []int64{}
	}
	response.OK(c, gin.H{
		"roleId":   role.ID,
		"roleCode": role.RoleCode,
		"menuIds":  menuIDs,
		"tree":     service.BuildMenuTree(allMenus, 0),
	})
}

func (h *Handlers) UpdateRoleMenus(c *gin.Context) {
	id, ok := parseID(c, "id")
	if !ok {
		response.Fail(c, 400, "无效的角色 ID")
		return
	}
	var req struct {
		MenuIDs []int64 `json:"menuIds" binding:"required"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, 400, "菜单 ID 列表格式错误")
		return
	}
	var role model.Role
	if err := h.DB.First(&role, id).Error; err != nil {
		response.Fail(c, 404, "角色不存在")
		return
	}
	if role.RoleCode == "super_admin" {
		response.Fail(c, 403, "超级管理员角色拥有全部权限，不可修改")
		return
	}

	var validIDs []int64
	_ = h.DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Where("role_id = ?", id).Delete(&model.RoleMenu{}).Error; err != nil {
			return err
		}
		if len(req.MenuIDs) > 0 {
			var validMenus []model.Menu
			tx.Where("id IN ?", req.MenuIDs).Find(&validMenus)
			for _, m := range validMenus {
				validIDs = append(validIDs, m.ID)
				if err := tx.Create(&model.RoleMenu{RoleID: id, MenuID: m.ID}).Error; err != nil {
					return err
				}
			}
		}
		return nil
	})
	if validIDs == nil {
		validIDs = []int64{}
	}
	actor := "system"
	if auth := middleware.GetAuth(c); auth != nil {
		actor = auth.User.Username
	}
	h.WebhookSvc.DispatchEvent("role.updated", gin.H{
		"roleId":     role.ID,
		"roleCode":   role.RoleCode,
		"changeType": "menus",
		"menuCount":  len(validIDs),
	}, actor)
	response.OK(c, gin.H{"roleId": id, "menuIds": validIDs})
}

func (h *Handlers) GetRoleDataScope(c *gin.Context) {
	id, ok := parseID(c, "id")
	if !ok {
		response.Fail(c, 400, "无效的角色 ID")
		return
	}
	var role model.Role
	if err := h.DB.First(&role, id).Error; err != nil {
		response.Fail(c, 404, "角色不存在")
		return
	}
	var bindings []model.RoleDepartment
	h.DB.Where("role_id = ?", id).Find(&bindings)
	deptIDs := make([]int64, 0, len(bindings))
	for _, b := range bindings {
		deptIDs = append(deptIDs, b.DeptID)
	}
	var depts []model.Department
	h.DB.Order("sort ASC, id ASC").Find(&depts)

	response.OK(c, gin.H{
		"roleId":           role.ID,
		"roleCode":         role.RoleCode,
		"roleName":         role.RoleName,
		"dataScope":        role.DataScope,
		"dataScopeDeptIds": deptIDs,
		"deptTree":         service.BuildDeptTree(depts, 0, nil),
	})
}

func (h *Handlers) UpdateRoleDataScope(c *gin.Context) {
	id, ok := parseID(c, "id")
	if !ok {
		response.Fail(c, 400, "无效的角色 ID")
		return
	}
	var req struct {
		DataScope string  `json:"dataScope" binding:"required,oneof=all dept_and_child dept self custom"`
		DeptIDs   []int64 `json:"deptIds"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, 400, "数据权限参数不合法")
		return
	}
	var role model.Role
	if err := h.DB.First(&role, id).Error; err != nil {
		response.Fail(c, 404, "角色不存在")
		return
	}
	if role.RoleCode == "super_admin" {
		response.Fail(c, 403, "超级管理员角色默认拥有全部数据权限，不可修改")
		return
	}

	var validDeptIDs []int64
	if req.DataScope == model.ScopeCustom {
		if len(req.DeptIDs) > 0 {
			var validDepts []model.Department
			h.DB.Where("id IN ?", req.DeptIDs).Find(&validDepts)
			for _, d := range validDepts {
				validDeptIDs = append(validDeptIDs, d.ID)
			}
		}
		if len(validDeptIDs) == 0 {
			response.Fail(c, 400, "自定义部门范围至少需要选择一个有效部门")
			return
		}
	}

	if err := h.DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Model(&role).Update("data_scope", req.DataScope).Error; err != nil {
			return err
		}
		if err := tx.Where("role_id = ?", id).Delete(&model.RoleDepartment{}).Error; err != nil {
			return err
		}
		for _, did := range validDeptIDs {
			if err := tx.Create(&model.RoleDepartment{RoleID: id, DeptID: did}).Error; err != nil {
				return err
			}
		}
		return nil
	}); err != nil {
		response.Fail(c, 500, "保存数据权限失败")
		return
	}
	if validDeptIDs == nil {
		validDeptIDs = []int64{}
	}
	actor := "system"
	if auth := middleware.GetAuth(c); auth != nil {
		actor = auth.User.Username
	}
	h.WebhookSvc.DispatchEvent("role.updated", gin.H{
		"roleId":     role.ID,
		"roleCode":   role.RoleCode,
		"changeType": "data_scope",
		"dataScope":  req.DataScope,
	}, actor)
	response.OK(c, gin.H{
		"roleId":           role.ID,
		"dataScope":        req.DataScope,
		"dataScopeDeptIds": validDeptIDs,
	})
}
