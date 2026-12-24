package handler

import (
	"fmt"
	"net/http"
	"strings"
	"time"

	"go-admin/internal/middleware"
	"go-admin/internal/model"
	"go-admin/internal/service"
	"go-admin/pkg/response"

	"github.com/gin-gonic/gin"
)

type ipRuleRequest struct {
	IpCidr    string  `json:"ipCidr"`
	RuleType  string  `json:"ruleType"`
	Status    *int16  `json:"status"`
	ExpiresAt *string `json:"expiresAt"`
	Remark    string  `json:"remark"`
}

func parseOptionalExpiresAt(raw *string) (*time.Time, bool) {
	if raw == nil {
		return nil, true
	}
	trimmed := strings.TrimSpace(*raw)
	if trimmed == "" {
		return nil, true
	}
	if t, err := time.Parse(time.RFC3339, trimmed); err == nil {
		u := t.UTC()
		return &u, true
	}
	if t, err := time.Parse("2006-01-02T15:04", trimmed); err == nil {
		u := t.UTC()
		return &u, true
	}
	if t, err := time.Parse("2006-01-02 15:04:05", trimmed); err == nil {
		u := t.UTC()
		return &u, true
	}
	return nil, false
}

func validateIPRuleReq(req *ipRuleRequest) (ipCidr string, ruleType string, status int16, expiresAt *time.Time, remark string, errMsg string) {
	ipCidr = service.NormalizeIP(req.IpCidr)
	if len(ipCidr) < 2 || len(ipCidr) > 64 || !service.IsValidIPOrCIDR(ipCidr) {
		return "", "", 0, nil, "", "IP 或 CIDR 格式无效（示例：192.168.1.10 或 10.24.0.0/16）"
	}
	ruleType = strings.TrimSpace(req.RuleType)
	if ruleType != "allow" && ruleType != "deny" {
		return "", "", 0, nil, "", "规则类型仅支持 allow 或 deny"
	}
	status = 1
	if req.Status != nil {
		if *req.Status != 0 && *req.Status != 1 {
			return "", "", 0, nil, "", "状态参数不合法"
		}
		status = *req.Status
	}
	exp, ok := parseOptionalExpiresAt(req.ExpiresAt)
	if !ok {
		return "", "", 0, nil, "", "过期时间格式不合法"
	}
	remark = strings.TrimSpace(req.Remark)
	if len([]rune(remark)) > 200 {
		return "", "", 0, nil, "", "备注长度不能超过 200 字"
	}
	return ipCidr, ruleType, status, exp, remark, ""
}

func (h *Handlers) IPRuleStats(c *gin.Context) {
	var rules []model.IpRule
	if err := h.DB.Find(&rules).Error; err != nil {
		response.Fail(c, http.StatusInternalServerError, "查询 IP 规则统计失败")
		return
	}
	now := time.Now().UTC()
	activeAllow := 0
	activeDeny := 0
	var totalHits int64
	for _, r := range rules {
		totalHits += r.HitCount
		if service.IsIPRuleActive(r, now) {
			if r.RuleType == "allow" {
				activeAllow++
			} else {
				activeDeny++
			}
		}
	}
	response.OK(c, gin.H{
		"totalRules":  len(rules),
		"activeAllow": activeAllow,
		"activeDeny":  activeDeny,
		"totalHits":   totalHits,
		"clientIp":    service.NormalizeIP(c.ClientIP()),
	})
}

func (h *Handlers) TestIPRule(c *gin.Context) {
	var req struct {
		IP string `json:"ip"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, http.StatusBadRequest, "参数校验失败")
		return
	}
	ip := service.NormalizeIP(req.IP)
	if len(ip) < 2 || len(ip) > 64 || !service.IsValidSingleIP(ip) {
		response.Fail(c, http.StatusBadRequest, "请输入单个有效的 IPv4/IPv6 地址")
		return
	}
	var rules []model.IpRule
	if err := h.DB.Find(&rules).Error; err != nil {
		response.Fail(c, http.StatusInternalServerError, "加载 IP 规则失败")
		return
	}
	result := service.EvaluateIPRules(ip, rules, time.Now().UTC())
	response.OK(c, gin.H{
		"ip":          ip,
		"allowed":     result.Allowed,
		"reason":      result.Reason,
		"matchedRule": result.MatchedRule,
	})
}

func (h *Handlers) ListIPRules(c *gin.Context) {
	page, pageSize := parsePagination(c)
	keyword := strings.TrimSpace(c.Query("keyword"))
	ruleType := strings.TrimSpace(c.Query("ruleType"))
	statusFilter := strings.TrimSpace(c.Query("status"))

	q := h.DB.Model(&model.IpRule{})
	if ruleType == "allow" || ruleType == "deny" {
		q = q.Where("rule_type = ?", ruleType)
	}
	if statusFilter == "0" || statusFilter == "1" {
		q = q.Where("status = ?", statusFilter)
	}
	if keyword != "" {
		like := "%" + keyword + "%"
		q = q.Where("ip_cidr ILIKE ? OR remark ILIKE ? OR created_by ILIKE ?", like, like, like)
	}

	var total int64
	if err := q.Count(&total).Error; err != nil {
		response.Fail(c, http.StatusInternalServerError, "统计 IP 规则失败")
		return
	}
	var rows []model.IpRule
	if err := q.Order("id DESC").Offset((page - 1) * pageSize).Limit(pageSize).Find(&rows).Error; err != nil {
		response.Fail(c, http.StatusInternalServerError, "查询 IP 规则失败")
		return
	}
	response.OKPage(c, rows, total)
}

func (h *Handlers) CreateIPRule(c *gin.Context) {
	var req ipRuleRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, http.StatusBadRequest, "参数校验失败")
		return
	}
	ipCidr, ruleType, status, expiresAt, remark, errMsg := validateIPRuleReq(&req)
	if errMsg != "" {
		response.Fail(c, http.StatusBadRequest, errMsg)
		return
	}

	var exists int64
	h.DB.Model(&model.IpRule{}).Where("LOWER(ip_cidr) = LOWER(?) AND rule_type = ?", ipCidr, ruleType).Count(&exists)
	if exists > 0 {
		response.Fail(c, http.StatusConflict, "相同类型与 IP/网段的规则已存在")
		return
	}

	auth := middleware.GetAuth(c)
	createdBy := ""
	if auth != nil {
		createdBy = auth.User.Username
	}
	draft := model.IpRule{
		IpCidr:    ipCidr,
		RuleType:  ruleType,
		Status:    status,
		ExpiresAt: expiresAt,
		Remark:    remark,
		CreatedBy: createdBy,
	}

	if draft.RuleType == "deny" && draft.Status == 1 {
		callerIP := service.NormalizeIP(c.ClientIP())
		var all []model.IpRule
		h.DB.Find(&all)
		simulated := append(all, draft)
		if !service.EvaluateIPRules(callerIP, simulated, time.Now().UTC()).Allowed {
			response.Fail(c, http.StatusBadRequest, fmt.Sprintf("该规则将拦截您当前 IP（%s），为防止误锁已拒绝保存，请先添加白名单", callerIP))
			return
		}
	}

	if err := h.DB.Create(&draft).Error; err != nil {
		response.Fail(c, http.StatusInternalServerError, "创建 IP 访问规则失败")
		return
	}
	h.WebhookSvc.DispatchEvent("ip_rule.created", gin.H{
		"id":       draft.ID,
		"ipCidr":   draft.IpCidr,
		"ruleType": draft.RuleType,
		"status":   draft.Status,
	}, createdBy)
	response.OKMsg(c, "IP 访问规则已创建", draft)
}

func (h *Handlers) UpdateIPRule(c *gin.Context) {
	id, ok := parseID(c, "id")
	if !ok {
		return
	}
	var req ipRuleRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, http.StatusBadRequest, "参数校验失败")
		return
	}
	ipCidr, ruleType, status, expiresAt, remark, errMsg := validateIPRuleReq(&req)
	if errMsg != "" {
		response.Fail(c, http.StatusBadRequest, errMsg)
		return
	}

	var rule model.IpRule
	if err := h.DB.First(&rule, id).Error; err != nil {
		response.Fail(c, http.StatusNotFound, "规则不存在")
		return
	}

	var exists int64
	h.DB.Model(&model.IpRule{}).Where("id <> ? AND LOWER(ip_cidr) = LOWER(?) AND rule_type = ?", id, ipCidr, ruleType).Count(&exists)
	if exists > 0 {
		response.Fail(c, http.StatusConflict, "相同类型与 IP/网段的规则已存在")
		return
	}

	simulated := rule
	simulated.IpCidr = ipCidr
	simulated.RuleType = ruleType
	simulated.Status = status
	simulated.ExpiresAt = expiresAt
	simulated.Remark = remark

	if simulated.RuleType == "deny" && simulated.Status == 1 {
		callerIP := service.NormalizeIP(c.ClientIP())
		var others []model.IpRule
		h.DB.Where("id <> ?", id).Find(&others)
		others = append(others, simulated)
		if !service.EvaluateIPRules(callerIP, others, time.Now().UTC()).Allowed {
			response.Fail(c, http.StatusBadRequest, fmt.Sprintf("该规则将拦截您当前 IP（%s），为防止误锁已拒绝保存", callerIP))
			return
		}
	}

	rule.IpCidr = ipCidr
	rule.RuleType = ruleType
	rule.Status = status
	rule.ExpiresAt = expiresAt
	rule.Remark = remark
	if err := h.DB.Save(&rule).Error; err != nil {
		response.Fail(c, http.StatusInternalServerError, "更新 IP 访问规则失败")
		return
	}
	response.OKMsg(c, "IP 访问规则已更新", rule)
}

func (h *Handlers) ToggleIPRuleStatus(c *gin.Context) {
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
	var rule model.IpRule
	if err := h.DB.First(&rule, id).Error; err != nil {
		response.Fail(c, http.StatusNotFound, "规则不存在")
		return
	}
	if *req.Status == 1 && rule.RuleType == "deny" {
		callerIP := service.NormalizeIP(c.ClientIP())
		var others []model.IpRule
		h.DB.Where("id <> ?", id).Find(&others)
		sim := rule
		sim.Status = 1
		others = append(others, sim)
		if !service.EvaluateIPRules(callerIP, others, time.Now().UTC()).Allowed {
			response.Fail(c, http.StatusBadRequest, fmt.Sprintf("启用该规则将拦截您当前 IP（%s），已拒绝操作", callerIP))
			return
		}
	}
	rule.Status = *req.Status
	if err := h.DB.Model(&rule).Update("status", rule.Status).Error; err != nil {
		response.Fail(c, http.StatusInternalServerError, "切换规则状态失败")
		return
	}
	msg := "规则已停用"
	if rule.Status == 1 {
		msg = "规则已启用"
	}
	response.OKMsg(c, msg, rule)
}

func (h *Handlers) DeleteIPRule(c *gin.Context) {
	id, ok := parseID(c, "id")
	if !ok {
		return
	}
	res := h.DB.Delete(&model.IpRule{}, id)
	if res.Error != nil {
		response.Fail(c, http.StatusInternalServerError, "删除规则失败")
		return
	}
	if res.RowsAffected == 0 {
		response.Fail(c, http.StatusNotFound, "规则不存在")
		return
	}
	response.OKMsg(c, "IP 访问规则已删除", nil)
}
