package handler

import (
	"strings"

	"go-admin/internal/model"
	"go-admin/pkg/response"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

type dictTypeRequest struct {
	DictCode string `json:"dictCode" binding:"required,max=80"`
	DictName string `json:"dictName" binding:"required,max=80"`
	Status   *int16 `json:"status"`
	Remark   string `json:"remark" binding:"max=255"`
}

type dictItemRequest struct {
	Label    string `json:"label" binding:"required,max=80"`
	Value    string `json:"value" binding:"required,max=80"`
	Sort     *int   `json:"sort"`
	Status   *int16 `json:"status"`
	TagStyle string `json:"tagStyle" binding:"max=30"`
}

type dictTypeDTO struct {
	model.DictType
	ItemCount int64 `json:"itemCount"`
}

func (h *Handlers) BatchDictItems(c *gin.Context) {
	raw := strings.TrimSpace(c.Query("codes"))
	result := make(map[string][]model.DictItem)
	if raw == "" {
		response.OK(c, result)
		return
	}

	var codes []string
	seen := make(map[string]bool)
	for _, part := range strings.Split(raw, ",") {
		code := strings.TrimSpace(part)
		if code != "" && !seen[code] {
			seen[code] = true
			codes = append(codes, code)
			result[code] = []model.DictItem{}
		}
	}
	if len(codes) == 0 {
		response.OK(c, result)
		return
	}

	var items []model.DictItem
	if err := h.DB.Where("dict_code IN ? AND status = 1", codes).Order("sort ASC, id ASC").Find(&items).Error; err != nil {
		response.Fail(c, 500, "查询字典项失败")
		return
	}
	for _, item := range items {
		result[item.DictCode] = append(result[item.DictCode], item)
	}
	response.OK(c, result)
}

func (h *Handlers) ListDictTypes(c *gin.Context) {
	keyword := strings.TrimSpace(c.Query("keyword"))
	q := h.DB.Model(&model.DictType{})
	if keyword != "" {
		like := "%" + keyword + "%"
		q = q.Where("dict_code ILIKE ? OR dict_name ILIKE ?", like, like)
	}

	var types []model.DictType
	if err := q.Order("id ASC").Find(&types).Error; err != nil {
		response.Fail(c, 500, "查询字典类型失败")
		return
	}

	type countRow struct {
		DictCode string
		Cnt      int64
	}
	var counts []countRow
	h.DB.Model(&model.DictItem{}).Select("dict_code, COUNT(*) AS cnt").Group("dict_code").Scan(&counts)
	countMap := make(map[string]int64, len(counts))
	for _, row := range counts {
		countMap[row.DictCode] = row.Cnt
	}

	out := make([]dictTypeDTO, 0, len(types))
	for _, dt := range types {
		out = append(out, dictTypeDTO{
			DictType:  dt,
			ItemCount: countMap[dt.DictCode],
		})
	}
	response.OKPage(c, out, int64(len(out)))
}

func (h *Handlers) CreateDictType(c *gin.Context) {
	var req dictTypeRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, 400, "字典类型参数校验失败")
		return
	}
	code := strings.TrimSpace(req.DictCode)
	var exists int64
	h.DB.Model(&model.DictType{}).Where("dict_code = ?", code).Count(&exists)
	if exists > 0 {
		response.Fail(c, 409, "字典编码已存在")
		return
	}
	status := int16(1)
	if req.Status != nil && (*req.Status == 0 || *req.Status == 1) {
		status = *req.Status
	}
	created := model.DictType{
		DictCode: code,
		DictName: strings.TrimSpace(req.DictName),
		Status:   status,
		Remark:   strings.TrimSpace(req.Remark),
	}
	if err := h.DB.Create(&created).Error; err != nil {
		response.Fail(c, 500, "创建字典类型失败")
		return
	}
	response.OK(c, created)
}

func (h *Handlers) UpdateDictType(c *gin.Context) {
	id, ok := parseID(c, "code")
	if !ok {
		response.Fail(c, 400, "无效的字典 ID")
		return
	}
	var req dictTypeRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, 400, "字典类型参数校验失败")
		return
	}
	var target model.DictType
	if err := h.DB.First(&target, id).Error; err != nil {
		response.Fail(c, 404, "字典类型不存在")
		return
	}

	newCode := strings.TrimSpace(req.DictCode)
	var exists int64
	h.DB.Model(&model.DictType{}).Where("id <> ? AND dict_code = ?", id, newCode).Count(&exists)
	if exists > 0 {
		response.Fail(c, 409, "字典编码已存在")
		return
	}

	oldCode := target.DictCode
	target.DictCode = newCode
	target.DictName = strings.TrimSpace(req.DictName)
	target.Remark = strings.TrimSpace(req.Remark)
	if req.Status != nil && (*req.Status == 0 || *req.Status == 1) {
		target.Status = *req.Status
	}

	err := h.DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Save(&target).Error; err != nil {
			return err
		}
		if oldCode != newCode {
			if err := tx.Model(&model.DictItem{}).Where("dict_code = ?", oldCode).Update("dict_code", newCode).Error; err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		response.Fail(c, 500, "更新字典类型失败")
		return
	}
	response.OK(c, target)
}

func (h *Handlers) DeleteDictType(c *gin.Context) {
	id, ok := parseID(c, "code")
	if !ok {
		response.Fail(c, 400, "无效的字典 ID")
		return
	}
	var target model.DictType
	if err := h.DB.First(&target, id).Error; err != nil {
		response.Fail(c, 404, "字典类型不存在")
		return
	}
	err := h.DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Where("dict_code = ?", target.DictCode).Delete(&model.DictItem{}).Error; err != nil {
			return err
		}
		return tx.Delete(&target).Error
	})
	if err != nil {
		response.Fail(c, 500, "删除字典类型失败")
		return
	}
	response.OK(c, nil)
}

func (h *Handlers) ListDictItems(c *gin.Context) {
	code := strings.TrimSpace(c.Param("code"))
	var items []model.DictItem
	if err := h.DB.Where("dict_code = ?", code).Order("sort ASC, id ASC").Find(&items).Error; err != nil {
		response.Fail(c, 500, "查询字典项失败")
		return
	}
	response.OKPage(c, items, int64(len(items)))
}

func (h *Handlers) CreateDictItem(c *gin.Context) {
	code := strings.TrimSpace(c.Param("code"))
	var req dictItemRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, 400, "字典项参数校验失败")
		return
	}
	var dt model.DictType
	if err := h.DB.Where("dict_code = ?", code).First(&dt).Error; err != nil {
		response.Fail(c, 404, "所属字典类型不存在")
		return
	}
	sortVal := 1
	if req.Sort != nil && *req.Sort >= 0 {
		sortVal = *req.Sort
	}
	status := int16(1)
	if req.Status != nil && (*req.Status == 0 || *req.Status == 1) {
		status = *req.Status
	}
	tagStyle := strings.TrimSpace(req.TagStyle)
	if tagStyle == "" {
		tagStyle = "default"
	}

	created := model.DictItem{
		DictCode: code,
		Label:    strings.TrimSpace(req.Label),
		Value:    strings.TrimSpace(req.Value),
		Sort:     sortVal,
		Status:   status,
		TagStyle: tagStyle,
	}
	if err := h.DB.Create(&created).Error; err != nil {
		response.Fail(c, 500, "创建字典项失败")
		return
	}
	response.OK(c, created)
}

func (h *Handlers) UpdateDictItem(c *gin.Context) {
	code := strings.TrimSpace(c.Param("code"))
	id, ok := parseID(c, "id")
	if !ok {
		response.Fail(c, 400, "无效的字典项 ID")
		return
	}
	var req dictItemRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, 400, "字典项参数校验失败")
		return
	}
	var item model.DictItem
	if err := h.DB.Where("id = ? AND dict_code = ?", id, code).First(&item).Error; err != nil {
		response.Fail(c, 404, "字典项不存在")
		return
	}
	item.Label = strings.TrimSpace(req.Label)
	item.Value = strings.TrimSpace(req.Value)
	if req.Sort != nil && *req.Sort >= 0 {
		item.Sort = *req.Sort
	}
	if req.Status != nil && (*req.Status == 0 || *req.Status == 1) {
		item.Status = *req.Status
	}
	if ts := strings.TrimSpace(req.TagStyle); ts != "" {
		item.TagStyle = ts
	}
	if err := h.DB.Save(&item).Error; err != nil {
		response.Fail(c, 500, "更新字典项失败")
		return
	}
	response.OK(c, item)
}

func (h *Handlers) DeleteDictItem(c *gin.Context) {
	code := strings.TrimSpace(c.Param("code"))
	id, ok := parseID(c, "id")
	if !ok {
		response.Fail(c, 400, "无效的字典项 ID")
		return
	}
	var item model.DictItem
	if err := h.DB.Where("id = ? AND dict_code = ?", id, code).First(&item).Error; err != nil {
		response.Fail(c, 404, "字典项不存在")
		return
	}
	if err := h.DB.Delete(&item).Error; err != nil {
		response.Fail(c, 500, "删除字典项失败")
		return
	}
	response.OK(c, nil)
}
