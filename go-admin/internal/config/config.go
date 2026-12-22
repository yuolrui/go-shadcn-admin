package config

import (
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"strings"

	"github.com/spf13/viper"
)

type Config struct {
	AppPort        string
	GinMode        string
	DBHost         string
	DBPort         int
	DBUser         string
	DBPassword     string
	DBName         string
	DBSSLMode      string
	JWTSecret      string
	JWTExpireHours int
	LoginMaxRetry  int
	LoginLockMin   int
	AllowedOrigins []string
	AutoSeed       bool
}

func (c *Config) DSN() string {
	return fmt.Sprintf(
		"host=%s user=%s password=%s dbname=%s port=%d sslmode=%s TimeZone=UTC",
		c.DBHost, c.DBUser, c.DBPassword, c.DBName, c.DBPort, c.DBSSLMode,
	)
}

func Load() (*Config, bool) {
	v := viper.New()
	v.AutomaticEnv()

	v.SetDefault("APP_PORT", "8080")
	v.SetDefault("GIN_MODE", "release")
	v.SetDefault("DB_HOST", "localhost")
	v.SetDefault("DB_PORT", 5432)
	v.SetDefault("DB_USER", "postgres")
	v.SetDefault("DB_PASSWORD", "")
	v.SetDefault("DB_NAME", "go_admin")
	v.SetDefault("DB_SSLMODE", "disable")
	v.SetDefault("JWT_EXPIRE_HOURS", 8)
	v.SetDefault("LOGIN_MAX_ATTEMPTS", 5)
	v.SetDefault("LOGIN_LOCK_MINUTES", 10)
	v.SetDefault("ALLOWED_ORIGINS", "")
	v.SetDefault("AUTO_SEED", true)

	secret := strings.TrimSpace(v.GetString("JWT_SECRET"))
	generated := false
	if secret == "" {
		b := make([]byte, 32)
		_, _ = rand.Read(b)
		secret = hex.EncodeToString(b)
		generated = true
	}

	rawOrigins := strings.TrimSpace(v.GetString("ALLOWED_ORIGINS"))
	if rawOrigins == "" {
		rawOrigins = strings.TrimSpace(v.GetString("CORS_ALLOW_ORIGINS"))
	}
	var origins []string
	if rawOrigins != "" {
		for _, item := range strings.Split(rawOrigins, ",") {
			if o := strings.TrimSpace(item); o != "" {
				origins = append(origins, o)
			}
		}
	}

	cfg := &Config{
		AppPort:        v.GetString("APP_PORT"),
		GinMode:        v.GetString("GIN_MODE"),
		DBHost:         v.GetString("DB_HOST"),
		DBPort:         v.GetInt("DB_PORT"),
		DBUser:         v.GetString("DB_USER"),
		DBPassword:     v.GetString("DB_PASSWORD"),
		DBName:         v.GetString("DB_NAME"),
		DBSSLMode:      v.GetString("DB_SSLMODE"),
		JWTSecret:      secret,
		JWTExpireHours: v.GetInt("JWT_EXPIRE_HOURS"),
		LoginMaxRetry:  v.GetInt("LOGIN_MAX_ATTEMPTS"),
		LoginLockMin:   v.GetInt("LOGIN_LOCK_MINUTES"),
		AllowedOrigins: origins,
		AutoSeed:       v.GetBool("AUTO_SEED"),
	}
	return cfg, generated
}
