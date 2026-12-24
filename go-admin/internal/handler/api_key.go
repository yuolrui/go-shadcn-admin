package handler

import (
	"fmt"
	"net/http"
	"sort"
	"strings"
	"time"

	"go-admin/internal/middleware"
	"go-admin/internal/model"
	"go-admin/internal/service"
	"go-admin/pkg/response"

	"github.com/gin-gonic/gin"
)

type APIKeyDTO struct {
	ID            int64    `json:"id"`
	Name          string   `json:"name"`
	KeyPrefix     string   `json:"keyPrefix"`
	KeyMasked     string   `json:"keyMasked"`
	OwnerID       int64    `json:"ownerId"`
	OwnerUsername string   `json:"ownerUsername"`
	Scopes        []string `json:"scopes"`
	AllowedIPs    []string `json:"allowedIps"`
	Status        int16    `json:"status"`
	ExpiresAt     *string  `json:"expiresAt"`
	UsageCount    int64    `json:"usageCount"`
	LastUsedAt    *string  `json:"lastUsedAt"`
	LastUsedIP    string   `json:"lastUsedIp"`
	Remark        string   `json:"remark"`
	CreatedBy     string   `json:"createdBy"`
	CreatedAt     string   `json:"createdAt"`
	UpdatedAt     string   `json:"updatedAt"`
}

func serializeAPIKeyDTO(k model.ApiKey) APIKeyDTO {
	var expStr, lastUsedStr *string
	if k.ExpiresAt != nil {
		s := k.ExpiresAt.UTC().Format(time.RFC3339)
		expStr = &s
	}
	if k.LastUsedAt != nil {
		s := k.LastUsedAt.UTC().Format(time.RFC3339)
		lastUsedStr = &s
	}
	return APIKeyDTO{
		ID:            k.ID,
		Name:          k.Name,
		KeyPrefix:     k.KeyPrefix,
		KeyMasked:     k.KeyMasked,
		OwnerID:       k.OwnerID,
		OwnerUsername: k.OwnerUsername,
		Scopes:        service.UnmarshalStringList(k.ScopesJSON),
		AllowedIPs:    service.UnmarshalStringList(k.AllowedIPsJSON),
		Status:        k.Status,
		ExpiresAt:     expStr,
		UsageCount:    k.UsageCount,
		LastUsedAt:    lastUsedStr,
		LastUsedIP:    k.LastUsedIP,
		Remark:        k.Remark,
		CreatedBy:     k.CreatedBy,
		CreatedAt:     k.CreatedAt.UTC().Format(time.RFC3339),
		UpdatedAt:     k.UpdatedAt.UTC().Format(time.RFC3339),
	}
}

type apiKeyScopeOption struct {
	Key   string `json:"key"`
	Label string `json:"label"`
	Type  string `json:"type"`
}

func (h *Handlers) availableAPIKeyScopes() ([]apiKeyScopeOption, map[string]bool) {
	var menus []model.Menu
	h.DB.Where("status = 1 AND permission_key <> '' AND permission_key <> 'system:directory' AND type <> 'directory'").Find(&menus)
	seen := make(map[string]bool)
	out := make([]apiKeyScopeOption, 0, len(menus))
	for _, m := range menus {
		if m.PermissionKey == "" || seen[m.PermissionKey] {
			continue
		}
		seen[m.PermissionKey] = true
		out = append(out, apiKeyScopeOption{
			Key:   m.PermissionKey,
			Label: m.Name,
			Type:  m.Type,
		})
	}
	sort.Slice(out, func(i, j int) bool {
		return out[i].Key < out[j].Key
	})
	return out, seen
}

type apiKeyRequest struct {
	Name       string   `json:"name"`
	Scopes     []string `json:"scopes"`
	AllowedIPs []string `json:"allowedIps"`
	ExpiresAt  *string  `json:"expiresAt"`
	Remark     string   `json:"remark"`
}

func (h *Handlers) validateAPIKeyReq(c *gin.Context, req *apiKeyRequest) (name string, scopes []string, allowedIPs []string, expiresAt *time.Time, remark string, errCode int, errMsg string) {
	name = strings.TrimSpace(req.Name)
	if len([]rune(name)) < 2 || len([]rune(name)) > 60 {
		return "", nil, nil, nil, "", http.StatusBadRequest, "密钥名称长度需在 2-60 字之间"
	}
	seenScope := make(map[string]bool)
	for _, s := range req.Scopes {
		t := strings.TrimSpace(s)
		if t != "" && !seenScope[t] {
			seenScope[t] = true
			scopes = append(scopes, t)
		}
	}
	if len(scopes) == 0 || len(scopes) > 40 {
		return "", nil, nil, nil, "", http.StatusBadRequest, "请至少选择 1 个授权权限范围（最多 40 个）"
	}
	auth := middleware.GetAuth(c)
	if auth != nil && !auth.IsSuperAdmin {
		for _, sc := range scopes {
			if !auth.PermSet[sc] {
				return "", nil, nil, nil, "", http.StatusForbidden, fmt.Sprintf("不可授予超出本人权限范围的标识：%s", sc)
			}
		}
	}
	_, validKeys := h.availableAPIKeyScopes()
	for _, sc := range scopes {
		if !validKeys[sc] {
			return "", nil, nil, nil, "", http.StatusBadRequest, fmt.Sprintf("未知的权限标识：%s", sc)
		}
	}
	seenIP := make(map[string]bool)
	for _, raw := range req.AllowedIPs {
		norm := service.NormalizeIP(raw)
		if norm == "" {
			continue
		}
		if !service.IsValidIPOrCIDR(norm) {
			return "", nil, nil, nil, "", http.StatusBadRequest, "允许访问 IP 列表中包含无效的 IP 或 CIDR 格式"
		}
		if !seenIP[norm] {
			seenIP[norm] = true
			allowedIPs = append(allowedIPs, norm)
		}
	}
	if len(allowedIPs) > 20 {
		return "", nil, nil, nil, "", http.StatusBadRequest, "允许访问 IP 数量不能超过 20 个"
	}
	exp, ok := parseOptionalExpiresAt(req.ExpiresAt)
	if !ok {
		return "", nil, nil, nil, "", http.StatusBadRequest, "过期时间格式不合法"
	}
	remark = strings.TrimSpace(req.Remark)
	if len([]rune(remark)) > 200 {
		return "", nil, nil, nil, "", http.StatusBadRequest, "备注长度不能超过 200 字"
	}
	return name, scopes, allowedIPs, exp, remark, 0, ""
}

func (h *Handlers) APIKeyStats(c *gin.Context) {
	var all []model.ApiKey
	if err := h.DB.Find(&all).Error; err != nil {
		response.Fail(c, http.StatusInternalServerError, "查询 API 密钥统计失败")
		return
	}
	now := time.Now().UTC()
	activeKeys := 0
	revokedKeys := 0
	expiredKeys := 0
	var totalUsage int64
	for _, k := range all {
		totalUsage += k.UsageCount
		if k.ExpiresAt != nil && !k.ExpiresAt.After(now) {
			expiredKeys++
		} else if k.Status == 1 {
			activeKeys++
		} else {
			revokedKeys++
		}
	}
	options, _ := h.availableAPIKeyScopes()
	response.OK(c, gin.H{
		"totalKeys":       len(all),
		"activeKeys":      activeKeys,
		"revokedKeys":     revokedKeys,
		"expiredKeys":     expiredKeys,
		"totalUsage":      totalUsage,
		"availableScopes": options,
	})
}

func (h *Handlers) ListAPIKeys(c *gin.Context) {
	page, pageSize := parsePagination(c)
	keyword := strings.TrimSpace(c.Query("keyword"))
	statusFilter := strings.TrimSpace(c.Query("status"))

	q := h.DB.Model(&model.ApiKey{})
	if statusFilter == "0" || statusFilter == "1" {
		q = q.Where("status = ?", statusFilter)
	}
	if keyword != "" {
		like := "%" + keyword + "%"
		q = q.Where("name ILIKE ? OR key_prefix ILIKE ? OR owner_username ILIKE ? OR remark ILIKE ? OR scopes_json ILIKE ?", like, like, like, like, like)
	}
	var total int64
	if err := q.Count(&total).Error; err != nil {
		response.Fail(c, http.StatusInternalServerError, "统计 API 密钥失败")
		return
	}
	var rows []model.ApiKey
	if err := q.Order("id DESC").Offset((page - 1) * pageSize).Limit(pageSize).Find(&rows).Error; err != nil {
		response.Fail(c, http.StatusInternalServerError, "查询 API 密钥失败")
		return
	}
	out := make([]APIKeyDTO, 0, len(rows))
	for _, r := range rows {
		out = append(out, serializeAPIKeyDTO(r))
	}
	response.OKPage(c, out, total)
}

func (h *Handlers) CreateAPIKey(c *gin.Context) {
	var req apiKeyRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, http.StatusBadRequest, "参数校验失败")
		return
	}
	name, scopes, allowedIPs, expiresAt, remark, errCode, errMsg := h.validateAPIKeyReq(c, &req)
	if errMsg != "" {
		response.Fail(c, errCode, errMsg)
		return
	}
	plainKey, prefix, masked, hash, err := service.GenerateAPIKey()
	if err != nil {
		response.Fail(c, http.StatusInternalServerError, "生成密钥失败")
		return
	}
	auth := middleware.GetAuth(c)
	ownerID := int64(0)
	ownerUsername := ""
	if auth != nil {
		ownerID = auth.User.ID
		ownerUsername = auth.User.Username
	}
	rec := model.ApiKey{
		Name:           name,
		KeyPrefix:      prefix,
		KeyMasked:      masked,
		KeyHash:        hash,
		OwnerID:        ownerID,
		OwnerUsername:  ownerUsername,
		ScopesJSON:     service.MarshalStringList(scopes),
		AllowedIPsJSON: service.MarshalStringList(allowedIPs),
		Status:         1,
		ExpiresAt:      expiresAt,
		Remark:         remark,
		CreatedBy:      ownerUsername,
	}
	if err := h.DB.Create(&rec).Error; err != nil {
		response.Fail(c, http.StatusInternalServerError, "创建 API 密钥失败")
		return
	}
	h.WebhookSvc.DispatchEvent("api_key.created", gin.H{
		"id":         rec.ID,
		"name":       rec.Name,
		"keyPrefix":  rec.KeyPrefix,
		"scopeCount": len(scopes),
	}, ownerUsername)
	response.OKMsg(c, "API 密钥已创建，请立即保存（关闭后将无法再次查看明文）", gin.H{
		"apiKey":   serializeAPIKeyDTO(rec),
		"plainKey": plainKey,
	})
}

func (h *Handlers) UpdateAPIKey(c *gin.Context) {
	id, ok := parseID(c, "id")
	if !ok {
		return
	}
	var req apiKeyRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, http.StatusBadRequest, "参数校验失败")
		return
	}
	name, scopes, allowedIPs, expiresAt, remark, errCode, errMsg := h.validateAPIKeyReq(c, &req)
	if errMsg != "" {
		response.Fail(c, errCode, errMsg)
		return
	}
	var rec model.ApiKey
	if err := h.DB.First(&rec, id).Error; err != nil {
		response.Fail(c, http.StatusNotFound, "API 密钥不存在")
		return
	}
	rec.Name = name
	rec.ScopesJSON = service.MarshalStringList(scopes)
	rec.AllowedIPsJSON = service.MarshalStringList(allowedIPs)
	rec.ExpiresAt = expiresAt
	rec.Remark = remark
	if err := h.DB.Save(&rec).Error; err != nil {
		response.Fail(c, http.StatusInternalServerError, "更新 API 密钥失败")
		return
	}
	response.OKMsg(c, "API 密钥配置已更新", serializeAPIKeyDTO(rec))
}

func (h *Handlers) ToggleAPIKeyStatus(c *gin.Context) {
	id, ok := parseID(c, "id")
	if !ok {
		return
	}
	var req struct {
		Status *int16 `json:"status"`
	}
	if err := c.ShouldBindJSON(&req); err != nil || req.Status == nil || (*req.Status != 0 && *req.Status != 1) {
		response.Fail(c, http.StatusBadRequest, "状态参数不合法")
		return
	}
	var rec model.ApiKey
	if err := h.DB.First(&rec, id).Error; err != nil {
		response.Fail(c, http.StatusNotFound, "API 密钥不存在")
		return
	}
	rec.Status = *req.Status
	if err := h.DB.Model(&rec).Update("status", rec.Status).Error; err != nil {
		response.Fail(c, http.StatusInternalServerError, "切换 API 密钥状态失败")
		return
	}
	msg := "API 密钥已停用"
	if rec.Status == 1 {
		msg = "API 密钥已启用"
	}
	response.OKMsg(c, msg, serializeAPIKeyDTO(rec))
}

func (h *Handlers) RotateAPIKey(c *gin.Context) {
	id, ok := parseID(c, "id")
	if !ok {
		return
	}
	var rec model.ApiKey
	if err := h.DB.First(&rec, id).Error; err != nil {
		response.Fail(c, http.StatusNotFound, "API 密钥不存在")
		return
	}
	plainKey, prefix, masked, hash, err := service.GenerateAPIKey()
	if err != nil {
		response.Fail(c, http.StatusInternalServerError, "轮换密钥失败")
		return
	}
	rec.KeyPrefix = prefix
	rec.KeyMasked = masked
	rec.KeyHash = hash
	rec.Status = 1
	if err := h.DB.Save(&rec).Error; err != nil {
		response.Fail(c, http.StatusInternalServerError, "轮换密钥失败")
		return
	}
	actor := "system"
	if auth := middleware.GetAuth(c); auth != nil {
		actor = auth.User.Username
	}
	h.WebhookSvc.DispatchEvent("api_key.rotated", gin.H{
		"id":        rec.ID,
		"name":      rec.Name,
		"keyPrefix": rec.KeyPrefix,
	}, actor)
	response.OKMsg(c, "密钥已轮换，旧密钥立即失效，请立即保存新明文密钥", gin.H{
		"apiKey":   serializeAPIKeyDTO(rec),
		"plainKey": plainKey,
	})
}

func (h *Handlers) DeleteAPIKey(c *gin.Context) {
	id, ok := parseID(c, "id")
	if !ok {
		return
	}
	res := h.DB.Delete(&model.ApiKey{}, id)
	if res.Error != nil {
		response.Fail(c, http.StatusInternalServerError, "删除 API 密钥失败")
		return
	}
	if res.RowsAffected == 0 {
		response.Fail(c, http.StatusNotFound, "API 密钥不存在")
		return
	}
	response.OKMsg(c, "API 密钥已永久删除", nil)
}
