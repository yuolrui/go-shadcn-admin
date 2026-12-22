package handler

import (
	"strings"

	"go-admin/internal/model"
	"go-admin/internal/service"
	"go-admin/pkg/response"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

type menuRequest struct {
	ParentID      int64  `json:"parentId"`
	Name          string `json:"name" binding:"required,max=60"`
	Type          string `json:"type" binding:"required,oneof=directory menu button"`
	Path          string `json:"path" binding:"max=160"`
	Component     string `json:"component" binding:"max=160"`
	Icon          string `json:"icon" binding:"max=60"`
	PermissionKey string `json:"permissionKey" binding:"max=100"`
	Sort          *int   `json:"sort"`
	Hidden        *bool  `json:"hidden"`
	KeepAlive     *bool  `json:"keepAlive"`
	Status        *int16 `json:"status"`
}

func (h *Handlers) ListMenus(c *gin.Context) {
	var menus []model.Menu
	if err := h.DB.Order("sort ASC, id ASC").Find(&menus).Error; err != nil {
		response.Fail(c, 500, "查询菜单列表失败")
		return
	}
	response.OK(c, service.BuildMenuTree(menus, 0))
}

func (h *Handlers) CreateMenu(c *gin.Context) {
	var req menuRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, 400, "菜单参数校验失败")
		return
	}
	if req.ParentID < 0 {
		req.ParentID = 0
	}
	if req.ParentID != 0 {
		var parent model.Menu
		if err := h.DB.First(&parent, req.ParentID).Error; err != nil {
			response.Fail(c, 400, "父级菜单不存在")
			return
		}
	}

	permKey := strings.TrimSpace(req.PermissionKey)
	if permKey != "" {
		var count int64
		h.DB.Model(&model.Menu{}).Where("permission_key = ?", permKey).Count(&count)
		if count > 0 {
			response.Fail(c, 409, "权限标识已存在")
			return
		}
	}

	sortVal := 1
	if req.Sort != nil && *req.Sort >= 0 {
		sortVal = *req.Sort
	}
	statusVal := int16(1)
	if req.Status != nil && (*req.Status == 0 || *req.Status == 1) {
		statusVal = *req.Status
	}
	hidden := false
	if req.Hidden != nil {
		hidden = *req.Hidden
	}
	keepAlive := false
	if req.KeepAlive != nil {
		keepAlive = *req.KeepAlive
	}

	menu := model.Menu{
		ParentID:      req.ParentID,
		Name:          strings.TrimSpace(req.Name),
		Type:          req.Type,
		Path:          strings.TrimSpace(req.Path),
		Component:     strings.TrimSpace(req.Component),
		Icon:          strings.TrimSpace(req.Icon),
		PermissionKey: permKey,
		Sort:          sortVal,
		Hidden:        hidden,
		KeepAlive:     keepAlive,
		Status:        statusVal,
	}

	err := h.DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Create(&menu).Error; err != nil {
			return err
		}
		var superRole model.Role
		if err := tx.Where("role_code = ?", "super_admin").First(&superRole).Error; err == nil {
			if err := tx.Create(&model.RoleMenu{
				RoleID: superRole.ID,
				MenuID: menu.ID,
			}).Error; err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		response.Fail(c, 500, "创建菜单失败")
		return
	}
	response.OK(c, menu)
}

func (h *Handlers) UpdateMenu(c *gin.Context) {
	id, ok := parseID(c, "id")
	if !ok {
		response.Fail(c, 400, "无效的菜单 ID")
		return
	}
	var req menuRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, 400, "菜单参数校验失败")
		return
	}
	if req.ParentID < 0 {
		req.ParentID = 0
	}

	var menu model.Menu
	if err := h.DB.First(&menu, id).Error; err != nil {
		response.Fail(c, 404, "菜单不存在")
		return
	}

	var allMenus []model.Menu
	h.DB.Find(&allMenus)
	if req.ParentID != 0 {
		parentFound := false
		for _, m := range allMenus {
			if m.ID == req.ParentID {
				parentFound = true
				break
			}
		}
		if !parentFound {
			response.Fail(c, 400, "父级菜单不存在")
			return
		}
	}

	descendants := service.CollectMenuDescendantIDs(allMenus, id)
	if descendants[req.ParentID] {
		response.Fail(c, 400, "父级菜单不能设置为自身或其子节点")
		return
	}

	permKey := strings.TrimSpace(req.PermissionKey)
	if permKey != "" {
		var count int64
		h.DB.Model(&model.Menu{}).Where("id <> ? AND permission_key = ?", id, permKey).Count(&count)
		if count > 0 {
			response.Fail(c, 409, "权限标识已存在")
			return
		}
	}

	menu.ParentID = req.ParentID
	menu.Name = strings.TrimSpace(req.Name)
	menu.Type = req.Type
	menu.Path = strings.TrimSpace(req.Path)
	menu.Component = strings.TrimSpace(req.Component)
	menu.Icon = strings.TrimSpace(req.Icon)
	menu.PermissionKey = permKey
	if req.Sort != nil && *req.Sort >= 0 {
		menu.Sort = *req.Sort
	}
	if req.Hidden != nil {
		menu.Hidden = *req.Hidden
	}
	if req.KeepAlive != nil {
		menu.KeepAlive = *req.KeepAlive
	}
	if req.Status != nil && (*req.Status == 0 || *req.Status == 1) {
		menu.Status = *req.Status
	}

	if err := h.DB.Save(&menu).Error; err != nil {
		response.Fail(c, 500, "更新菜单失败")
		return
	}
	response.OK(c, menu)
}

func (h *Handlers) DeleteMenu(c *gin.Context) {
	id, ok := parseID(c, "id")
	if !ok {
		response.Fail(c, 400, "无效的菜单 ID")
		return
	}
	var menu model.Menu
	if err := h.DB.First(&menu, id).Error; err != nil {
		response.Fail(c, 404, "菜单不存在")
		return
	}
	var childCount int64
	h.DB.Model(&model.Menu{}).Where("parent_id = ?", id).Count(&childCount)
	if childCount > 0 {
		response.Fail(c, 409, "存在子节点，禁止直接删除")
		return
	}

	err := h.DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Where("menu_id = ?", id).Delete(&model.RoleMenu{}).Error; err != nil {
			return err
		}
		return tx.Delete(&menu).Error
	})
	if err != nil {
		response.Fail(c, 500, "删除菜单失败")
		return
	}
	response.OK(c, nil)
}
