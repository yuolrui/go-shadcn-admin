package handler

import (
	"encoding/json"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"go-admin/internal/middleware"
	"go-admin/internal/model"
	"go-admin/internal/service"
	"go-admin/pkg/response"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

type WebhookDTO struct {
	ID                 int64    `json:"id"`
	Name               string   `json:"name"`
	URL                string   `json:"url"`
	SecretMasked       string   `json:"secretMasked"`
	HasSecret          bool     `json:"hasSecret"`
	Events             []string `json:"events"`
	Status             int16    `json:"status"`
	Remark             string   `json:"remark"`
	DeliveryCount      int64    `json:"deliveryCount"`
	FailCount          int64    `json:"failCount"`
	LastDeliveryAt     *string  `json:"lastDeliveryAt"`
	LastDeliveryStatus *string  `json:"lastDeliveryStatus"`
	LastStatusCode     *int     `json:"lastStatusCode"`
	CreatedBy          string   `json:"createdBy"`
	CreatedAt          string   `json:"createdAt"`
	UpdatedAt          string   `json:"updatedAt"`
}

func serializeWebhookDTO(w model.Webhook) WebhookDTO {
	var lastAt *string
	if w.LastDeliveryAt != nil {
		s := w.LastDeliveryAt.UTC().Format(time.RFC3339)
		lastAt = &s
	}
	return WebhookDTO{
		ID:                 w.ID,
		Name:               w.Name,
		URL:                w.URL,
		SecretMasked:       w.SecretMasked,
		HasSecret:          w.SecretEnc != "",
		Events:             service.UnmarshalStringList(w.EventsJSON),
		Status:             w.Status,
		Remark:             w.Remark,
		DeliveryCount:      w.DeliveryCount,
		FailCount:          w.FailCount,
		LastDeliveryAt:     lastAt,
		LastDeliveryStatus: w.LastDeliveryStatus,
		LastStatusCode:     w.LastStatusCode,
		CreatedBy:          w.CreatedBy,
		CreatedAt:          w.CreatedAt.UTC().Format(time.RFC3339),
		UpdatedAt:          w.UpdatedAt.UTC().Format(time.RFC3339),
	}
}

type webhookRequest struct {
	Name   string   `json:"name"`
	URL    string   `json:"url"`
	Events []string `json:"events"`
	Remark string   `json:"remark"`
}

func validateWebhookReq(req *webhookRequest) (name, rawURL string, events []string, remark string, errMsg string) {
	name = strings.TrimSpace(req.Name)
	if len([]rune(name)) < 2 || len([]rune(name)) > 60 {
		return "", "", nil, "", "订阅名称长度需在 2-60 字之间"
	}
	rawURL = strings.TrimSpace(req.URL)
	seen := make(map[string]bool)
	for _, ev := range req.Events {
		t := strings.TrimSpace(ev)
		if t == "" || seen[t] {
			continue
		}
		if !service.IsValidWebhookEvent(t) {
			return "", "", nil, "", fmt.Sprintf("未知的订阅事件：%s", t)
		}
		seen[t] = true
		events = append(events, t)
	}
	if len(events) == 0 || len(events) > 20 {
		return "", "", nil, "", "请至少订阅 1 个事件（最多 20 个）"
	}
	remark = strings.TrimSpace(req.Remark)
	if len([]rune(remark)) > 200 {
		return "", "", nil, "", "备注长度不能超过 200 字"
	}
	if _, err := service.ValidateWebhookURL(rawURL); err != nil {
		return "", "", nil, "", err.Error()
	}
	return name, rawURL, events, remark, ""
}

func (h *Handlers) WebhookStats(c *gin.Context) {
	var totalWebhooks int64
	var activeWebhooks int64
	h.DB.Model(&model.Webhook{}).Count(&totalWebhooks)
	h.DB.Model(&model.Webhook{}).Where("status = 1").Count(&activeWebhooks)

	now := time.Now().UTC()
	dayStart := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.UTC)
	var todayDeliveries int64
	var todayFailed int64
	h.DB.Model(&model.WebhookDelivery{}).Where("delivered_at >= ?", dayStart).Count(&todayDeliveries)
	h.DB.Model(&model.WebhookDelivery{}).Where("delivered_at >= ? AND status = 'failed'", dayStart).Count(&todayFailed)

	response.OK(c, gin.H{
		"totalWebhooks":   totalWebhooks,
		"activeWebhooks":  activeWebhooks,
		"todayDeliveries": todayDeliveries,
		"todayFailed":     todayFailed,
		"availableEvents": service.WebhookEvents,
	})
}

func (h *Handlers) ListWebhookDeliveries(c *gin.Context) {
	page, pageSize := parsePagination(c)
	webhookIDStr := strings.TrimSpace(c.Query("webhookId"))
	event := strings.TrimSpace(c.Query("event"))
	status := strings.TrimSpace(c.Query("status"))
	keyword := strings.TrimSpace(c.Query("keyword"))

	q := h.DB.Model(&model.WebhookDelivery{})
	if webhookIDStr != "" {
		if wid, err := strconv.ParseInt(webhookIDStr, 10, 64); err == nil && wid > 0 {
			q = q.Where("webhook_id = ?", wid)
		}
	}
	if event != "" {
		q = q.Where("event = ?", event)
	}
	if status == "success" || status == "failed" {
		q = q.Where("status = ?", status)
	}
	if keyword != "" {
		like := "%" + keyword + "%"
		q = q.Where("webhook_name ILIKE ? OR event ILIKE ? OR url ILIKE ? OR error_message ILIKE ?", like, like, like, like)
	}

	var total int64
	if err := q.Count(&total).Error; err != nil {
		response.Fail(c, http.StatusInternalServerError, "统计投递记录失败")
		return
	}
	var rows []model.WebhookDelivery
	if err := q.Order("id DESC").Offset((page - 1) * pageSize).Limit(pageSize).Find(&rows).Error; err != nil {
		response.Fail(c, http.StatusInternalServerError, "查询投递记录失败")
		return
	}
	response.OKPage(c, rows, total)
}

func (h *Handlers) RetryWebhookDelivery(c *gin.Context) {
	id, ok := parseID(c, "id")
	if !ok {
		response.Fail(c, http.StatusBadRequest, "无效的记录 ID")
		return
	}
	var prev model.WebhookDelivery
	if err := h.DB.First(&prev, id).Error; err != nil {
		response.Fail(c, http.StatusNotFound, "投递记录不存在")
		return
	}
	var wh model.Webhook
	if err := h.DB.First(&wh, prev.WebhookID).Error; err != nil {
		response.Fail(c, http.StatusNotFound, "关联的 Webhook 订阅已不存在")
		return
	}
	var payloadData interface{} = map[string]interface{}{"retriedFromDeliveryId": prev.ID}
	var parsed map[string]interface{}
	if err := json.Unmarshal([]byte(prev.RequestPayload), &parsed); err == nil {
		if data, exists := parsed["data"]; exists {
			payloadData = data
		}
	}
	actor := "system"
	if auth := middleware.GetAuth(c); auth != nil {
		actor = auth.User.Username
	}
	delivery := h.WebhookSvc.Deliver(&wh, prev.Event, payloadData, "retry", actor)
	msg := "重试投递成功"
	if delivery.Status != "success" {
		msg = "重试投递失败：" + delivery.ErrorMessage
	}
	response.OKMsg(c, msg, delivery)
}

func (h *Handlers) ClearWebhookDeliveries(c *gin.Context) {
	webhookIDStr := strings.TrimSpace(c.Query("webhookId"))
	q := h.DB.Session(&gorm.Session{AllowGlobalUpdate: true})
	if webhookIDStr != "" {
		if wid, err := strconv.ParseInt(webhookIDStr, 10, 64); err == nil && wid > 0 {
			q = h.DB.Where("webhook_id = ?", wid)
		}
	}
	res := q.Delete(&model.WebhookDelivery{})
	if res.Error != nil {
		response.Fail(c, http.StatusInternalServerError, "清空投递记录失败")
		return
	}
	response.OKMsg(c, fmt.Sprintf("已清空 %d 条投递记录", res.RowsAffected), gin.H{
		"removed": res.RowsAffected,
	})
}

func (h *Handlers) ListWebhooks(c *gin.Context) {
	page, pageSize := parsePagination(c)
	keyword := strings.TrimSpace(c.Query("keyword"))
	statusFilter := strings.TrimSpace(c.Query("status"))

	q := h.DB.Model(&model.Webhook{})
	if statusFilter == "0" || statusFilter == "1" {
		q = q.Where("status = ?", statusFilter)
	}
	if keyword != "" {
		like := "%" + keyword + "%"
		q = q.Where("name ILIKE ? OR url ILIKE ? OR remark ILIKE ? OR events_json ILIKE ?", like, like, like, like)
	}
	var total int64
	if err := q.Count(&total).Error; err != nil {
		response.Fail(c, http.StatusInternalServerError, "统计 Webhook 失败")
		return
	}
	var rows []model.Webhook
	if err := q.Order("id DESC").Offset((page - 1) * pageSize).Limit(pageSize).Find(&rows).Error; err != nil {
		response.Fail(c, http.StatusInternalServerError, "查询 Webhook 失败")
		return
	}
	out := make([]WebhookDTO, 0, len(rows))
	for _, r := range rows {
		out = append(out, serializeWebhookDTO(r))
	}
	response.OKPage(c, out, total)
}

func (h *Handlers) CreateWebhook(c *gin.Context) {
	var req webhookRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, http.StatusBadRequest, "参数校验失败")
		return
	}
	name, rawURL, events, remark, errMsg := validateWebhookReq(&req)
	if errMsg != "" {
		response.Fail(c, http.StatusBadRequest, errMsg)
		return
	}
	plainSecret, masked, encrypted, err := h.WebhookSvc.GenerateSecret()
	if err != nil {
		response.Fail(c, http.StatusInternalServerError, "生成签名密钥失败")
		return
	}
	createdBy := ""
	if auth := middleware.GetAuth(c); auth != nil {
		createdBy = auth.User.Username
	}
	rec := model.Webhook{
		Name:         name,
		URL:          rawURL,
		SecretMasked: masked,
		SecretEnc:    encrypted,
		EventsJSON:   service.MarshalStringList(events),
		Status:       1,
		Remark:       remark,
		CreatedBy:    createdBy,
	}
	if err := h.DB.Create(&rec).Error; err != nil {
		response.Fail(c, http.StatusInternalServerError, "创建 Webhook 失败")
		return
	}
	response.OKMsg(c, "Webhook 已创建，请立即保存签名密钥（关闭后将无法再次查看明文）", gin.H{
		"webhook":     serializeWebhookDTO(rec),
		"plainSecret": plainSecret,
	})
}

func (h *Handlers) UpdateWebhook(c *gin.Context) {
	id, ok := parseID(c, "id")
	if !ok {
		response.Fail(c, http.StatusBadRequest, "无效的订阅 ID")
		return
	}
	var req webhookRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, http.StatusBadRequest, "参数校验失败")
		return
	}
	name, rawURL, events, remark, errMsg := validateWebhookReq(&req)
	if errMsg != "" {
		response.Fail(c, http.StatusBadRequest, errMsg)
		return
	}
	var rec model.Webhook
	if err := h.DB.First(&rec, id).Error; err != nil {
		response.Fail(c, http.StatusNotFound, "Webhook 订阅不存在")
		return
	}
	rec.Name = name
	rec.URL = rawURL
	rec.EventsJSON = service.MarshalStringList(events)
	rec.Remark = remark
	if err := h.DB.Save(&rec).Error; err != nil {
		response.Fail(c, http.StatusInternalServerError, "更新 Webhook 失败")
		return
	}
	response.OKMsg(c, "Webhook 订阅配置已更新", serializeWebhookDTO(rec))
}

func (h *Handlers) ToggleWebhookStatus(c *gin.Context) {
	id, ok := parseID(c, "id")
	if !ok {
		response.Fail(c, http.StatusBadRequest, "无效的订阅 ID")
		return
	}
	var req struct {
		Status *int16 `json:"status"`
	}
	if err := c.ShouldBindJSON(&req); err != nil || req.Status == nil || (*req.Status != 0 && *req.Status != 1) {
		response.Fail(c, http.StatusBadRequest, "状态参数不合法")
		return
	}
	var rec model.Webhook
	if err := h.DB.First(&rec, id).Error; err != nil {
		response.Fail(c, http.StatusNotFound, "Webhook 订阅不存在")
		return
	}
	if *req.Status == 1 && rec.SecretEnc == "" {
		response.Fail(c, http.StatusBadRequest, "该示例订阅尚未置入签名密钥，请先执行「轮换密钥」后再启用")
		return
	}
	rec.Status = *req.Status
	if err := h.DB.Model(&rec).Update("status", rec.Status).Error; err != nil {
		response.Fail(c, http.StatusInternalServerError, "切换 Webhook 状态失败")
		return
	}
	msg := "Webhook 订阅已停用"
	if rec.Status == 1 {
		msg = "Webhook 订阅已启用"
	}
	response.OKMsg(c, msg, serializeWebhookDTO(rec))
}

func (h *Handlers) RotateWebhookSecret(c *gin.Context) {
	id, ok := parseID(c, "id")
	if !ok {
		response.Fail(c, http.StatusBadRequest, "无效的订阅 ID")
		return
	}
	var rec model.Webhook
	if err := h.DB.First(&rec, id).Error; err != nil {
		response.Fail(c, http.StatusNotFound, "Webhook 订阅不存在")
		return
	}
	plainSecret, masked, encrypted, err := h.WebhookSvc.GenerateSecret()
	if err != nil {
		response.Fail(c, http.StatusInternalServerError, "轮换签名密钥失败")
		return
	}
	rec.SecretMasked = masked
	rec.SecretEnc = encrypted
	if err := h.DB.Model(&rec).Updates(map[string]interface{}{
		"secret_masked": masked,
		"secret_enc":    encrypted,
	}).Error; err != nil {
		response.Fail(c, http.StatusInternalServerError, "轮换签名密钥失败")
		return
	}
	response.OKMsg(c, "签名密钥已轮换，请立即保存新明文密钥", gin.H{
		"webhook":     serializeWebhookDTO(rec),
		"plainSecret": plainSecret,
	})
}

func (h *Handlers) TestWebhook(c *gin.Context) {
	id, ok := parseID(c, "id")
	if !ok {
		response.Fail(c, http.StatusBadRequest, "无效的订阅 ID")
		return
	}
	var rec model.Webhook
	if err := h.DB.First(&rec, id).Error; err != nil {
		response.Fail(c, http.StatusNotFound, "Webhook 订阅不存在")
		return
	}
	actor := "system"
	if auth := middleware.GetAuth(c); auth != nil {
		actor = auth.User.Username
	}
	delivery := h.WebhookSvc.Deliver(&rec, "webhook.ping", map[string]interface{}{
		"message":     "ping",
		"webhookId":   rec.ID,
		"webhookName": rec.Name,
	}, "test", actor)
	msg := "测试事件已成功投递"
	if delivery.Status != "success" {
		msg = "测试投递失败：" + delivery.ErrorMessage
	}
	response.OKMsg(c, msg, delivery)
}

func (h *Handlers) DeleteWebhook(c *gin.Context) {
	id, ok := parseID(c, "id")
	if !ok {
		response.Fail(c, http.StatusBadRequest, "无效的订阅 ID")
		return
	}
	res := h.DB.Delete(&model.Webhook{}, id)
	if res.Error != nil {
		response.Fail(c, http.StatusInternalServerError, "删除 Webhook 失败")
		return
	}
	if res.RowsAffected == 0 {
		response.Fail(c, http.StatusNotFound, "Webhook 订阅不存在")
		return
	}
	_ = h.DB.Where("webhook_id = ?", id).Delete(&model.WebhookDelivery{}).Error
	response.OKMsg(c, "Webhook 订阅及关联投递记录已删除", nil)
}
