package handler

import (
	"strconv"
	"strings"

	"go-admin/internal/model"
	"go-admin/pkg/response"

	"github.com/gin-gonic/gin"
)

type configRequest struct {
	ConfigKey   string `json:"configKey" binding:"required,max=100"`
	ConfigName  string `json:"configName" binding:"required,max=80"`
	ConfigValue string `json:"configValue" binding:"max=2000"`
	Group       string `json:"group" binding:"max=32"`
	ValueType   string `json:"valueType" binding:"max=20"`
	Remark      string `json:"remark" binding:"max=255"`
}

func isValidConfigGroup(g string) bool {
	switch g {
	case "site", "security", "system":
		return true
	default:
		return false
	}
}

func isValidValueType(vt string) bool {
	switch vt {
	case "string", "number", "boolean", "select":
		return true
	default:
		return false
	}
}

func (h *Handlers) ListConfigs(c *gin.Context) {
	keyword := strings.TrimSpace(c.Query("keyword"))
	group := strings.TrimSpace(c.Query("group"))

	q := h.DB.Model(&model.SystemConfig{})
	if group != "" {
		q = q.Where("config_group = ?", group)
	}
	if keyword != "" {
		like := "%" + keyword + "%"
		q = q.Where("config_key ILIKE ? OR config_name ILIKE ? OR remark ILIKE ?", like, like, like)
	}

	var list []model.SystemConfig
	if err := q.Order("id ASC").Find(&list).Error; err != nil {
		response.Fail(c, 500, "查询系统配置失败")
		return
	}
	response.OKPage(c, list, int64(len(list)))
}

func (h *Handlers) CreateConfig(c *gin.Context) {
	var req configRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, 400, "配置参数校验失败")
		return
	}
	key := strings.TrimSpace(req.ConfigKey)
	group := strings.TrimSpace(req.Group)
	if group == "" {
		group = "system"
	}
	if !isValidConfigGroup(group) {
		response.Fail(c, 400, "无效的配置分组")
		return
	}
	vt := strings.TrimSpace(req.ValueType)
	if vt == "" {
		vt = "string"
	}
	if !isValidValueType(vt) {
		response.Fail(c, 400, "无效的值类型")
		return
	}
	if vt == "number" {
		if n, err := strconv.Atoi(strings.TrimSpace(req.ConfigValue)); err != nil || n < 1 {
			response.Fail(c, 400, "数值型配置必须为大于 0 的整数")
			return
		}
	}

	var exists int64
	h.DB.Model(&model.SystemConfig{}).Where("config_key = ?", key).Count(&exists)
	if exists > 0 {
		response.Fail(c, 409, "配置键名已存在")
		return
	}

	created := model.SystemConfig{
		ConfigKey:   key,
		ConfigName:  strings.TrimSpace(req.ConfigName),
		ConfigValue: strings.TrimSpace(req.ConfigValue),
		Group:       group,
		ValueType:   vt,
		IsSystem:    false,
		Remark:      strings.TrimSpace(req.Remark),
	}
	if err := h.DB.Create(&created).Error; err != nil {
		response.Fail(c, 500, "新增系统配置失败")
		return
	}
	response.OK(c, created)
}

func (h *Handlers) UpdateConfig(c *gin.Context) {
	id, ok := parseID(c, "id")
	if !ok {
		response.Fail(c, 400, "无效的配置 ID")
		return
	}
	var req configRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, 400, "配置参数校验失败")
		return
	}
	var target model.SystemConfig
	if err := h.DB.First(&target, id).Error; err != nil {
		response.Fail(c, 404, "配置项不存在")
		return
	}

	val := strings.TrimSpace(req.ConfigValue)
	if target.ValueType == "number" {
		n, err := strconv.Atoi(val)
		if err != nil || n < 1 {
			response.Fail(c, 400, "数值型配置必须为大于 0 的数字")
			return
		}
		switch target.ConfigKey {
		case "sys.security.passwordMinLength":
			if n < 6 || n > 32 {
				response.Fail(c, 400, "密码最小长度需在 6 到 32 之间")
				return
			}
		case "sys.security.jwtExpireHours":
			if n < 1 || n > 168 {
				response.Fail(c, 400, "令牌有效期需在 1 到 168 小时之间")
				return
			}
		case "sys.security.loginMaxAttempts":
			if n < 3 || n > 20 {
				response.Fail(c, 400, "最大失败次数需在 3 到 20 之间")
				return
			}
		case "sys.log.retentionCap":
			if n < 200 || n > 10000 {
				response.Fail(c, 400, "日志保留上限需在 200 到 10000 之间")
				return
			}
		}
	}

	if !target.IsSystem {
		newKey := strings.TrimSpace(req.ConfigKey)
		var exists int64
		h.DB.Model(&model.SystemConfig{}).Where("id <> ? AND config_key = ?", id, newKey).Count(&exists)
		if exists > 0 {
			response.Fail(c, 409, "配置键名已存在")
			return
		}
		target.ConfigKey = newKey
		if g := strings.TrimSpace(req.Group); g != "" {
			if !isValidConfigGroup(g) {
				response.Fail(c, 400, "无效的配置分组")
				return
			}
			target.Group = g
		}
		if vt := strings.TrimSpace(req.ValueType); vt != "" {
			if !isValidValueType(vt) {
				response.Fail(c, 400, "无效的值类型")
				return
			}
			target.ValueType = vt
		}
	}

	target.ConfigName = strings.TrimSpace(req.ConfigName)
	target.ConfigValue = val
	target.Remark = strings.TrimSpace(req.Remark)

	if err := h.DB.Save(&target).Error; err != nil {
		response.Fail(c, 500, "更新系统配置失败")
		return
	}
	response.OK(c, target)
}

func (h *Handlers) DeleteConfig(c *gin.Context) {
	id, ok := parseID(c, "id")
	if !ok {
		response.Fail(c, 400, "无效的配置 ID")
		return
	}
	var target model.SystemConfig
	if err := h.DB.First(&target, id).Error; err != nil {
		response.Fail(c, 404, "配置项不存在")
		return
	}
	if target.IsSystem {
		response.Fail(c, 403, "系统内置参数不可删除")
		return
	}
	if err := h.DB.Delete(&target).Error; err != nil {
		response.Fail(c, 500, "删除系统配置失败")
		return
	}
	response.OK(c, nil)
}
