package sanitize

import (
	"encoding/json"
	"strings"
)

var sensitiveKeys = []string{
	"password",
	"oldpassword",
	"newpassword",
	"confirmpassword",
	"token",
	"authorization",
	"secret",
	"apikey",
}

func isSensitiveKey(key string) bool {
	lower := strings.ToLower(strings.TrimSpace(key))
	for _, s := range sensitiveKeys {
		if strings.Contains(lower, s) {
			return true
		}
	}
	return false
}

// MaskSensitive recursively masks sensitive JSON keys as "***".
func MaskSensitive(v interface{}) interface{} {
	switch val := v.(type) {
	case map[string]interface{}:
		out := make(map[string]interface{}, len(val))
		for k, item := range val {
			if isSensitiveKey(k) {
				out[k] = "***"
			} else {
				out[k] = MaskSensitive(item)
			}
		}
		return out
	case []interface{}:
		out := make([]interface{}, len(val))
		for i, item := range val {
			out[i] = MaskSensitive(item)
		}
		return out
	default:
		return v
	}
}

// MaskJSONBytes parses JSON bytes, masks sensitive fields, and returns a truncated string.
func MaskJSONBytes(raw []byte, maxLen int) string {
	trimmed := strings.TrimSpace(string(raw))
	if trimmed == "" {
		return "{}"
	}
	var parsed interface{}
	if err := json.Unmarshal(raw, &parsed); err != nil {
		return "{}"
	}
	masked := MaskSensitive(parsed)
	out, err := json.Marshal(masked)
	if err != nil {
		return "{}"
	}
	s := string(out)
	if maxLen > 0 && len(s) > maxLen {
		return s[:maxLen]
	}
	return s
}

// CSVCell neutralizes spreadsheet formula injection and applies RFC 4180 quoting.
func CSVCell(raw string) string {
	s := strings.ReplaceAll(raw, "\r", " ")
	s = strings.ReplaceAll(s, "\n", " ")
	if s != "" {
		first := s[0]
		if first == '=' || first == '+' || first == '-' || first == '@' || first == '\t' {
			s = "'" + s
		}
	}
	escaped := strings.ReplaceAll(s, `"`, `""`)
	return `"` + escaped + `"`
}
