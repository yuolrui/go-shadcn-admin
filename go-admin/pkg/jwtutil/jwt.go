package jwtutil

import (
	"crypto/rand"
	"encoding/hex"
	"errors"
	"sync"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

type Claims struct {
	UserID   int64  `json:"sub_id"`
	Username string `json:"username"`
	JTI      string `json:"jti"`
	jwt.RegisteredClaims
}

// Manager issues and verifies HS256 JWT tokens with in-memory JTI revocation.
type Manager struct {
	secret  []byte
	mu      sync.RWMutex
	revoked map[string]time.Time
}

func NewManager(secret string) *Manager {
	return &Manager{
		secret:  []byte(secret),
		revoked: make(map[string]time.Time),
	}
}

func randomJTI() (string, error) {
	b := make([]byte, 16)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return hex.EncodeToString(b), nil
}

func (m *Manager) Sign(userID int64, username string, expireHours int) (string, int64, error) {
	signed, expiresIn, _, _, err := m.SignWithJTI(userID, username, expireHours)
	return signed, expiresIn, err
}

func (m *Manager) SignWithJTI(userID int64, username string, expireHours int) (string, int64, string, time.Time, error) {
	if expireHours < 1 {
		expireHours = 8
	}
	if expireHours > 168 {
		expireHours = 168
	}
	jti, err := randomJTI()
	if err != nil {
		return "", 0, "", time.Time{}, err
	}
	now := time.Now().UTC()
	exp := now.Add(time.Duration(expireHours) * time.Hour)
	claims := Claims{
		UserID:   userID,
		Username: username,
		JTI:      jti,
		RegisteredClaims: jwt.RegisteredClaims{
			ID:        jti,
			IssuedAt:  jwt.NewNumericDate(now),
			ExpiresAt: jwt.NewNumericDate(exp),
			NotBefore: jwt.NewNumericDate(now),
		},
	}
	token := jwt.NewWithClaims(jwt.SigningMethodHS256, claims)
	signed, err := token.SignedString(m.secret)
	if err != nil {
		return "", 0, "", time.Time{}, err
	}
	return signed, int64(expireHours * 3600), jti, exp, nil
}

func (m *Manager) Verify(tokenString string) (*Claims, error) {
	parsed, err := jwt.ParseWithClaims(tokenString, &Claims{}, func(token *jwt.Token) (interface{}, error) {
		if _, ok := token.Method.(*jwt.SigningMethodHMAC); !ok {
			return nil, errors.New("unexpected signing method")
		}
		return m.secret, nil
	})
	if err != nil {
		return nil, err
	}
	claims, ok := parsed.Claims.(*Claims)
	if !ok || !parsed.Valid || claims.UserID <= 0 || claims.JTI == "" {
		return nil, errors.New("invalid token claims")
	}
	if m.IsRevoked(claims.JTI) {
		return nil, errors.New("token revoked")
	}
	return claims, nil
}

func (m *Manager) Revoke(jti string, expiresAt time.Time) {
	if jti == "" {
		return
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	now := time.Now().UTC()
	// Prune expired blacklist entries lazily
	for k, exp := range m.revoked {
		if exp.Before(now) {
			delete(m.revoked, k)
		}
	}
	if expiresAt.IsZero() {
		expiresAt = now.Add(24 * time.Hour)
	}
	m.revoked[jti] = expiresAt
}

func (m *Manager) IsRevoked(jti string) bool {
	m.mu.RLock()
	defer m.mu.RUnlock()
	exp, exists := m.revoked[jti]
	if !exists {
		return false
	}
	return exp.After(time.Now().UTC())
}
