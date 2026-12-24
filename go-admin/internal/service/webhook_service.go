package service

import (
	"bytes"
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"

	"go-admin/internal/model"
	"go-admin/pkg/sanitize"

	"gorm.io/gorm"
)

type WebhookEventOption struct {
	Key         string `json:"key"`
	Label       string `json:"label"`
	Description string `json:"description"`
}

var WebhookEvents = []WebhookEventOption{
	{Key: "webhook.ping", Label: "测试连通性", Description: "管理员手动发送测试探测请求"},
	{Key: "user.created", Label: "新增用户", Description: "后台创建新用户账号时触发"},
	{Key: "user.status_changed", Label: "用户启停变更", Description: "启用或禁用用户账号时触发"},
	{Key: "role.updated", Label: "角色与权限变更", Description: "更新角色信息、菜单权限或数据权限时触发"},
	{Key: "notice.published", Label: "公告发布", Description: "发布或撤回通知公告时触发"},
	{Key: "ip_rule.created", Label: "新增 IP 规则", Description: "添加 IP 白/黑名单规则时触发"},
	{Key: "api_key.created", Label: "创建 API 密钥", Description: "新建开放接口 API 密钥时触发"},
	{Key: "api_key.rotated", Label: "轮换 API 密钥", Description: "轮换开放接口 API 密钥时触发"},
}

func IsValidWebhookEvent(ev string) bool {
	for _, opt := range WebhookEvents {
		if opt.Key == ev {
			return true
		}
	}
	return false
}

const (
	webhookDeliveryCap   = 500
	webhookTimeout       = 5 * time.Second
	webhookMaxRespBytes  = 2048
)

var blockedWebhookHostnames = map[string]bool{
	"localhost":                 true,
	"metadata.google.internal":  true,
	"metadata.goog":             true,
	"kubernetes.default":        true,
	"kubernetes.default.svc":    true,
}

var blockedWebhookCIDRs = mustParseCIDRs([]string{
	"0.0.0.0/8",
	"10.0.0.0/8",
	"100.64.0.0/10",
	"127.0.0.0/8",
	"169.254.0.0/16",
	"172.16.0.0/12",
	"192.0.0.0/24",
	"192.0.2.0/24",
	"192.168.0.0/16",
	"198.18.0.0/15",
	"198.51.100.0/24",
	"203.0.113.0/24",
	"224.0.0.0/4",
	"240.0.0.0/4",
	"::/128",
	"::1/128",
	"fc00::/7",
	"fe80::/10",
	"ff00::/8",
})

func mustParseCIDRs(raws []string) []*net.IPNet {
	out := make([]*net.IPNet, 0, len(raws))
	for _, r := range raws {
		_, ipNet, err := net.ParseCIDR(r)
		if err == nil {
			out = append(out, ipNet)
		}
	}
	return out
}

func IsBlockedWebhookIP(ip net.IP) bool {
	if ip == nil {
		return true
	}
	if v4 := ip.To4(); v4 != nil {
		ip = v4
	}
	if ip.IsLoopback() || ip.IsPrivate() || ip.IsLinkLocalUnicast() || ip.IsLinkLocalMulticast() || ip.IsMulticast() || ip.IsUnspecified() {
		return true
	}
	for _, cidr := range blockedWebhookCIDRs {
		if cidr.Contains(ip) {
			return true
		}
	}
	return false
}

func ValidateWebhookURL(raw string) (*url.URL, error) {
	trimmed := strings.TrimSpace(raw)
	if len(trimmed) < 8 || len(trimmed) > 512 {
		return nil, errors.New("Webhook URL 长度需在 8-512 字符之间")
	}
	parsed, err := url.Parse(trimmed)
	if err != nil {
		return nil, errors.New("Webhook URL 格式不合法")
	}
	if parsed.Scheme != "http" && parsed.Scheme != "https" {
		return nil, errors.New("仅支持 http:// 或 https:// 协议")
	}
	if parsed.User != nil {
		return nil, errors.New("URL 中不允许包含认证凭据")
	}
	host := strings.ToLower(strings.TrimSpace(parsed.Hostname()))
	if host == "" {
		return nil, errors.New("Webhook 主机名不能为空")
	}
	if blockedWebhookHostnames[host] ||
		strings.HasSuffix(host, ".localhost") ||
		strings.HasSuffix(host, ".local") ||
		strings.HasSuffix(host, ".internal") {
		return nil, errors.New("禁止指向本地回环或内网元数据地址")
	}
	if ip := net.ParseIP(host); ip != nil {
		if IsBlockedWebhookIP(ip) {
			return nil, errors.New("禁止指向私有、回环、链路本地或保留 IP 地址")
		}
		return parsed, nil
	}
	ips, err := net.LookupIP(host)
	if err != nil || len(ips) == 0 {
		return nil, errors.New("目标域名 DNS 解析失败")
	}
	for _, ip := range ips {
		if IsBlockedWebhookIP(ip) {
			return nil, errors.New("目标域名解析到了受限或内网 IP，已拒绝请求")
		}
	}
	return parsed, nil
}

type WebhookService struct {
	db     *gorm.DB
	encKey []byte
}

func NewWebhookService(db *gorm.DB, fallbackSecret string) *WebhookService {
	seed := strings.TrimSpace(os.Getenv("WEBHOOK_ENC_KEY"))
	if len(seed) < 16 {
		seed = fallbackSecret
	}
	sum := sha256.Sum256([]byte(seed))
	return &WebhookService{
		db:     db,
		encKey: sum[:],
	}
}

func (s *WebhookService) GenerateSecret() (plainSecret, masked, encrypted string, err error) {
	raw := make([]byte, 16)
	if _, err = rand.Read(raw); err != nil {
		return "", "", "", fmt.Errorf("generate webhook secret: %w", err)
	}
	hexRaw := hex.EncodeToString(raw)
	plainSecret = "whsec_" + hexRaw
	masked = "whsec_****..." + hexRaw[len(hexRaw)-4:]
	encrypted, err = s.EncryptSecret(plainSecret)
	if err != nil {
		return "", "", "", err
	}
	return plainSecret, masked, encrypted, nil
}

func (s *WebhookService) EncryptSecret(plain string) (string, error) {
	block, err := aes.NewCipher(s.encKey)
	if err != nil {
		return "", err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return "", err
	}
	nonce := make([]byte, gcm.NonceSize())
	if _, err = rand.Read(nonce); err != nil {
		return "", err
	}
	sealed := gcm.Seal(nil, nonce, []byte(plain), nil)
	return "v1:" + hex.EncodeToString(nonce) + ":" + hex.EncodeToString(sealed), nil
}

func (s *WebhookService) DecryptSecret(stored string) (string, error) {
	if stored == "" {
		return "", errors.New("empty secret")
	}
	parts := strings.Split(stored, ":")
	if len(parts) != 3 || parts[0] != "v1" {
		return "", errors.New("invalid secret format")
	}
	nonce, err := hex.DecodeString(parts[1])
	if err != nil {
		return "", err
	}
	ct, err := hex.DecodeString(parts[2])
	if err != nil {
		return "", err
	}
	block, err := aes.NewCipher(s.encKey)
	if err != nil {
		return "", err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return "", err
	}
	plain, err := gcm.Open(nil, nonce, ct, nil)
	if err != nil {
		return "", err
	}
	return string(plain), nil
}

func SignWebhookPayload(plainSecret, timestamp, body string) string {
	mac := hmac.New(sha256.New, []byte(plainSecret))
	mac.Write([]byte(timestamp + "." + body))
	return "sha256=" + hex.EncodeToString(mac.Sum(nil))
}

func newDeliveryID() string {
	b := make([]byte, 16)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

func (s *WebhookService) recordDelivery(wh *model.Webhook, d *model.WebhookDelivery) {
	_ = s.db.Create(d).Error
	wh.DeliveryCount++
	if d.Status == "failed" {
		wh.FailCount++
	}
	now := d.DeliveredAt
	st := d.Status
	wh.LastDeliveryAt = &now
	wh.LastDeliveryStatus = &st
	wh.LastStatusCode = d.StatusCode
	_ = s.db.Model(wh).Updates(map[string]interface{}{
		"delivery_count":       wh.DeliveryCount,
		"fail_count":           wh.FailCount,
		"last_delivery_at":     wh.LastDeliveryAt,
		"last_delivery_status": wh.LastDeliveryStatus,
		"last_status_code":     wh.LastStatusCode,
	}).Error

	var total int64
	s.db.Model(&model.WebhookDelivery{}).Count(&total)
	if total > webhookDeliveryCap {
		var cutoff model.WebhookDelivery
		if err := s.db.Order("id DESC").Offset(webhookDeliveryCap - 1).Limit(1).First(&cutoff).Error; err == nil {
			_ = s.db.Where("id < ?", cutoff.ID).Delete(&model.WebhookDelivery{}).Error
		}
	}
}

func (s *WebhookService) Deliver(wh *model.Webhook, event string, payloadData interface{}, triggerType, triggeredBy string) *model.WebhookDelivery {
	started := time.Now()
	deliveredAt := started.UTC()
	ts := deliveredAt.Format(time.RFC3339)
	deliveryID := newDeliveryID()

	envelope := map[string]interface{}{
		"event":      event,
		"deliveryId": deliveryID,
		"timestamp":  ts,
		"data":       sanitize.MaskSensitive(payloadData),
	}
	bodyBytes, _ := json.Marshal(envelope)
	body := string(bodyBytes)
	payloadPreview := body
	if len(payloadPreview) > 2000 {
		payloadPreview = payloadPreview[:2000]
	}

	fail := func(code *int, msg string) *model.WebhookDelivery {
		ms := int(time.Since(started).Milliseconds())
		if ms < 1 {
			ms = 1
		}
		if len(msg) > 300 {
			msg = msg[:300]
		}
		d := &model.WebhookDelivery{
			WebhookID:       wh.ID,
			WebhookName:     wh.Name,
			URL:             wh.URL,
			Event:           event,
			DeliveryID:      deliveryID,
			TriggerType:     triggerType,
			Status:          "failed",
			StatusCode:      code,
			DurationMs:      ms,
			RequestPayload:  payloadPreview,
			ResponseSnippet: "",
			ErrorMessage:    msg,
			TriggeredBy:     triggeredBy,
			DeliveredAt:     deliveredAt,
		}
		s.recordDelivery(wh, d)
		return d
	}

	plainSecret, err := s.DecryptSecret(wh.SecretEnc)
	if err != nil {
		return fail(nil, "签名密钥不可用，请先轮换 Webhook 密钥")
	}

	parsedURL, err := ValidateWebhookURL(wh.URL)
	if err != nil {
		return fail(nil, err.Error())
	}

	dialer := &net.Dialer{Timeout: webhookTimeout}
	transport := &http.Transport{
		DialContext: func(ctx context.Context, network, addr string) (net.Conn, error) {
			host, port, splitErr := net.SplitHostPort(addr)
			if splitErr != nil {
				return nil, splitErr
			}
			ips, lookupErr := net.DefaultResolver.LookupIPAddr(ctx, host)
			if lookupErr != nil || len(ips) == 0 {
				return nil, errors.New("目标域名 DNS 解析失败")
			}
			for _, ipAddr := range ips {
				if IsBlockedWebhookIP(ipAddr.IP) {
					return nil, errors.New("目标域名解析到了受限或内网 IP，已拒绝请求")
				}
			}
			return dialer.DialContext(ctx, network, net.JoinHostPort(ips[0].IP.String(), port))
		},
	}
	client := &http.Client{
		Timeout:   webhookTimeout,
		Transport: transport,
		CheckRedirect: func(_ *http.Request, _ []*http.Request) error {
			return http.ErrUseLastResponse
		},
	}

	req, err := http.NewRequest(http.MethodPost, parsedURL.String(), bytes.NewBufferString(body))
	if err != nil {
		return fail(nil, err.Error())
	}
	req.Header.Set("Content-Type", "application/json; charset=utf-8")
	req.Header.Set("User-Agent", "go-shadcn-admin-webhook/1.0")
	req.Header.Set("X-Webhook-Event", event)
	req.Header.Set("X-Webhook-Delivery", deliveryID)
	req.Header.Set("X-Webhook-Timestamp", ts)
	req.Header.Set("X-Webhook-Signature", SignWebhookPayload(plainSecret, ts, body))

	resp, err := client.Do(req)
	if err != nil {
		return fail(nil, err.Error())
	}
	defer resp.Body.Close()

	respBytes, _ := io.ReadAll(io.LimitReader(resp.Body, webhookMaxRespBytes))
	snippet := strings.TrimSpace(strings.ReplaceAll(strings.ReplaceAll(string(respBytes), "\r", " "), "\n", " "))
	if len(snippet) > 500 {
		snippet = snippet[:500]
	}
	code := resp.StatusCode
	ok := code >= 200 && code < 300
	errMsg := ""
	status := "success"
	if !ok {
		status = "failed"
		if code >= 300 && code < 400 {
			errMsg = fmt.Sprintf("目标返回重定向（HTTP %d），出于安全策略未跟随跳转", code)
		} else {
			errMsg = fmt.Sprintf("目标返回非 2xx 状态码（HTTP %d）", code)
		}
	}

	ms := int(time.Since(started).Milliseconds())
	if ms < 1 {
		ms = 1
	}
	d := &model.WebhookDelivery{
		WebhookID:       wh.ID,
		WebhookName:     wh.Name,
		URL:             wh.URL,
		Event:           event,
		DeliveryID:      deliveryID,
		TriggerType:     triggerType,
		Status:          status,
		StatusCode:      &code,
		DurationMs:      ms,
		RequestPayload:  payloadPreview,
		ResponseSnippet: snippet,
		ErrorMessage:    errMsg,
		TriggeredBy:     triggeredBy,
		DeliveredAt:     deliveredAt,
	}
	s.recordDelivery(wh, d)
	return d
}

func (s *WebhookService) DispatchEvent(event string, payloadData interface{}, triggeredBy string) {
	var hooks []model.Webhook
	if err := s.db.Where("status = 1 AND secret_enc <> ''").Find(&hooks).Error; err != nil {
		return
	}
	for i := range hooks {
		wh := hooks[i]
		events := UnmarshalStringList(wh.EventsJSON)
		matched := false
		for _, ev := range events {
			if ev == event {
				matched = true
				break
			}
		}
		if !matched {
			continue
		}
		go func(target model.Webhook) {
			_ = s.Deliver(&target, event, payloadData, "event", triggeredBy)
		}(wh)
	}
}
