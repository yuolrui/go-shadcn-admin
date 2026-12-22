package handler

import (
	"fmt"
	"strings"

	"go-admin/internal/middleware"
	"go-admin/internal/model"
	"go-admin/internal/service"
	"go-admin/pkg/response"

	"github.com/gin-gonic/gin"
)

func (h *Handlers) deptUserCounts(auth *service.AuthContext) map[int64]int {
	var users []model.User
	h.DB.Select("id, dept_id").Find(&users)
	counts := make(map[int64]int)
	for _, u := range users {
		if u.DeptID == nil {
			continue
		}
		if auth != nil && !auth.DataScope.CanAccessUser(auth.User.ID, u) {
			continue
		}
		counts[*u.DeptID]++
	}
	return counts
}

func (h *Handlers) DeptOptions(c *gin.Context) {
	auth := middleware.GetAuth(c)
	var depts []model.Department
	h.DB.Order("sort ASC, id ASC").Find(&depts)
	counts := h.deptUserCounts(auth)
	tree := service.BuildDeptTree(depts, 0, counts)

	type optItem struct {
		ID       int64  `json:"id"`
		ParentID int64  `json:"parentId"`
		DeptName string `json:"deptName"`
		DeptCode string `json:"deptCode"`
		Status   int16  `json:"status"`
	}
	list := make([]optItem, 0, len(depts))
	for _, d := range depts {
		list = append(list, optItem{
			ID:       d.ID,
			ParentID: d.ParentID,
			DeptName: d.DeptName,
			DeptCode: d.DeptCode,
			Status:   d.Status,
		})
	}
	response.OK(c, gin.H{"list": list, "tree": tree})
}

func (h *Handlers) ListDepts(c *gin.Context) {
	var depts []model.Department
	h.DB.Order("sort ASC, id ASC").Find(&depts)
	counts := h.deptUserCounts(nil)
	response.OK(c, service.BuildDeptTree(depts, 0, counts))
}

func (h *Handlers) CreateDept(c *gin.Context) {
	var req struct {
		ParentID int64  `json:"parentId"`
		DeptName string `json:"deptName" binding:"required,max=50"`
		DeptCode string `json:"deptCode" binding:"required,min=2,max=40"`
		Leader   string `json:"leader" binding:"max=40"`
		Phone    string `json:"phone" binding:"max=20"`
		Sort     int    `json:"sort"`
		Status   *int16 `json:"status"`
		Remark   string `json:"remark" binding:"max=200"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, 400, "参数校验失败")
		return
	}
	if req.ParentID > 0 {
		var parent model.Department
		if err := h.DB.First(&parent, req.ParentID).Error; err != nil {
			response.Fail(c, 400, "上级部门不存在")
			return
		}
	}
	var dup int64
	h.DB.Model(&model.Department{}).Where("dept_code = ?", strings.TrimSpace(req.DeptCode)).Count(&dup)
	if dup > 0 {
		response.Fail(c, 409, "部门编码已存在")
		return
	}
	status := int16(1)
	if req.Status != nil && (*req.Status == 0 || *req.Status == 1) {
		status = *req.Status
	}
	dept := model.Department{
		ParentID: req.ParentID,
		DeptName: strings.TrimSpace(req.DeptName),
		DeptCode: strings.TrimSpace(req.DeptCode),
		Leader:   strings.TrimSpace(req.Leader),
		Phone:    strings.TrimSpace(req.Phone),
		Sort:     req.Sort,
		Status:   status,
		Remark:   strings.TrimSpace(req.Remark),
	}
	if err := h.DB.Create(&dept).Error; err != nil {
		response.Fail(c, 500, "创建部门失败")
		return
	}
	response.OK(c, dept)
}

func (h *Handlers) UpdateDept(c *gin.Context) {
	id, ok := parseID(c, "id")
	if !ok {
		response.Fail(c, 400, "无效的部门 ID")
		return
	}
	var req struct {
		ParentID int64  `json:"parentId"`
		DeptName string `json:"deptName" binding:"required,max=50"`
		DeptCode string `json:"deptCode" binding:"required,min=2,max=40"`
		Leader   string `json:"leader" binding:"max=40"`
		Phone    string `json:"phone" binding:"max=20"`
		Sort     int    `json:"sort"`
		Status   *int16 `json:"status"`
		Remark   string `json:"remark" binding:"max=200"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, 400, "参数校验失败")
		return
	}
	var dept model.Department
	if err := h.DB.First(&dept, id).Error; err != nil {
		response.Fail(c, 404, "部门不存在")
		return
	}
	if req.ParentID > 0 {
		var parent model.Department
		if err := h.DB.First(&parent, req.ParentID).Error; err != nil {
			response.Fail(c, 400, "上级部门不存在")
			return
		}
	}
	var allDepts []model.Department
	h.DB.Find(&allDepts)
	desc := service.CollectDeptDescendantIDs(allDepts, id)
	if desc[req.ParentID] {
		response.Fail(c, 400, "上级部门不能设置为自身或其子部门")
		return
	}
	var dup int64
	h.DB.Model(&model.Department{}).Where("id <> ? AND dept_code = ?", id, strings.TrimSpace(req.DeptCode)).Count(&dup)
	if dup > 0 {
		response.Fail(c, 409, "部门编码已存在")
		return
	}

	dept.ParentID = req.ParentID
	dept.DeptName = strings.TrimSpace(req.DeptName)
	dept.DeptCode = strings.TrimSpace(req.DeptCode)
	dept.Leader = strings.TrimSpace(req.Leader)
	dept.Phone = strings.TrimSpace(req.Phone)
	dept.Sort = req.Sort
	if req.Status != nil && (*req.Status == 0 || *req.Status == 1) {
		dept.Status = *req.Status
	}
	dept.Remark = strings.TrimSpace(req.Remark)
	if err := h.DB.Save(&dept).Error; err != nil {
		response.Fail(c, 500, "更新部门失败")
		return
	}
	response.OK(c, dept)
}

func (h *Handlers) DeleteDept(c *gin.Context) {
	id, ok := parseID(c, "id")
	if !ok {
		response.Fail(c, 400, "无效的部门 ID")
		return
	}
	var dept model.Department
	if err := h.DB.First(&dept, id).Error; err != nil {
		response.Fail(c, 404, "部门不存在")
		return
	}
	var childCount int64
	h.DB.Model(&model.Department{}).Where("parent_id = ?", id).Count(&childCount)
	if childCount > 0 {
		response.Fail(c, 409, "该部门下存在子部门，请先删除或迁移子部门")
		return
	}
	var userCount int64
	h.DB.Model(&model.User{}).Where("dept_id = ?", id).Count(&userCount)
	if userCount > 0 {
		response.Fail(c, 409, fmt.Sprintf("该部门仍关联 %d 名用户，请先调整用户所属部门", userCount))
		return
	}
	h.DB.Delete(&dept)
	response.OK(c, nil)
}
