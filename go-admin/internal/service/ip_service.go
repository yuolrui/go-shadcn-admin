package service

import (
	"fmt"
	"net"
	"strings"
	"time"

	"go-admin/internal/model"
)

type IPEvalResult struct {
	Allowed     bool
	Reason      string
	MatchedRule *model.IpRule
}

// NormalizeIP strips whitespace and IPv4-mapped IPv6 prefixes (::ffff:).
func NormalizeIP(raw string) string {
	trimmed := strings.TrimSpace(raw)
	if strings.HasPrefix(strings.ToLower(trimmed), "::ffff:") {
		return trimmed[7:]
	}
	return trimmed
}

// IsValidIPOrCIDR validates IPv4, IPv4 CIDR (0..32), or IPv6 addresses.
func IsValidIPOrCIDR(input string) bool {
	val := NormalizeIP(input)
	if val == "" {
		return false
	}
	if strings.Contains(val, "/") {
		ip, ipNet, err := net.ParseCIDR(val)
		if err != nil || ip == nil || ipNet == nil {
			return false
		}
		return ip.To4() != nil
	}
	return net.ParseIP(val) != nil
}

// IsValidSingleIP validates a single IPv4 or IPv6 address (no CIDR mask).
func IsValidSingleIP(input string) bool {
	val := NormalizeIP(input)
	if val == "" || strings.Contains(val, "/") {
		return false
	}
	return net.ParseIP(val) != nil
}

// MatchIPRule checks whether clientIP matches ruleCidr (single IP or IPv4 CIDR).
func MatchIPRule(clientIPRaw, ruleCidrRaw string) bool {
	clientIPStr := NormalizeIP(clientIPRaw)
	ruleCidr := NormalizeIP(ruleCidrRaw)
	if clientIPStr == "" || ruleCidr == "" {
		return false
	}
	if strings.Contains(ruleCidr, "/") {
		_, ipNet, err := net.ParseCIDR(ruleCidr)
		if err != nil || ipNet == nil {
			return false
		}
		clientIP := net.ParseIP(clientIPStr)
		if clientIP == nil {
			return false
		}
		if v4 := clientIP.To4(); v4 != nil {
			clientIP = v4
		}
		return ipNet.Contains(clientIP)
	}
	return strings.EqualFold(clientIPStr, ruleCidr)
}

// IsIPRuleActive checks status and optional expiration time.
func IsIPRuleActive(rule model.IpRule, now time.Time) bool {
	if rule.Status != 1 {
		return false
	}
	if rule.ExpiresAt != nil && !rule.ExpiresAt.After(now) {
		return false
	}
	return true
}

// EvaluateIPRules evaluates IP access rules with whitelist precedence over blacklist.
func EvaluateIPRules(clientIPRaw string, rules []model.IpRule, now time.Time) IPEvalResult {
	clientIP := NormalizeIP(clientIPRaw)
	var active []model.IpRule
	for _, r := range rules {
		if IsIPRuleActive(r, now) {
			active = append(active, r)
		}
	}

	// Whitelist (allow) takes precedence over blacklist (deny).
	for i := range active {
		if active[i].RuleType == "allow" && MatchIPRule(clientIP, active[i].IpCidr) {
			r := active[i]
			return IPEvalResult{
				Allowed:     true,
				Reason:      fmt.Sprintf("命中白名单规则 %s", r.IpCidr),
				MatchedRule: &r,
			}
		}
	}
	for i := range active {
		if active[i].RuleType == "deny" && MatchIPRule(clientIP, active[i].IpCidr) {
			r := active[i]
			return IPEvalResult{
				Allowed:     false,
				Reason:      fmt.Sprintf("命中黑名单规则 %s", r.IpCidr),
				MatchedRule: &r,
			}
		}
	}
	return IPEvalResult{
		Allowed:     true,
		Reason:      "未命中任何限制规则，默认放行",
		MatchedRule: nil,
	}
}
