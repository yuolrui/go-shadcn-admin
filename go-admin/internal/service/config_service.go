package service

import (
	"strconv"

	"go-admin/internal/model"

	"gorm.io/gorm"
)

type ConfigService struct {
	db *gorm.DB
}

func NewConfigService(db *gorm.DB) *ConfigService {
	return &ConfigService{db: db}
}

func (s *ConfigService) GetString(key, fallback string) string {
	var rec model.SystemConfig
	if err := s.db.Where("config_key = ?", key).First(&rec).Error; err != nil {
		return fallback
	}
	return rec.ConfigValue
}

func (s *ConfigService) GetInt(key string, fallback, minVal, maxVal int) int {
	raw := s.GetString(key, strconv.Itoa(fallback))
	n, err := strconv.Atoi(raw)
	if err != nil {
		return fallback
	}
	if n < minVal {
		return minVal
	}
	if n > maxVal {
		return maxVal
	}
	return n
}

func (s *ConfigService) ValidatePasswordPolicy(password string) string {
	minLen := s.GetInt("sys.security.passwordMinLength", 6, 6, 32)
	if len(password) < minLen {
		return "密码长度至少为 " + strconv.Itoa(minLen) + " 位（按系统安全策略）"
	}
	if len(password) > 64 {
		return "密码长度不能超过 64 位"
	}
	return ""
}
