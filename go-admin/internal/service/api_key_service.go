package service

import (
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"strings"
)

func HashAPIKey(plainKey string) string {
	sum := sha256.Sum256([]byte(plainKey))
	return hex.EncodeToString(sum[:])
}

func GenerateAPIKey() (plainKey, keyPrefix, keyMasked, keyHash string, err error) {
	idBytes := make([]byte, 6)
	secretBytes := make([]byte, 16)
	if _, err = rand.Read(idBytes); err != nil {
		return "", "", "", "", fmt.Errorf("generate key id: %w", err)
	}
	if _, err = rand.Read(secretBytes); err != nil {
		return "", "", "", "", fmt.Errorf("generate key secret: %w", err)
	}
	shortID := hex.EncodeToString(idBytes)
	secret := hex.EncodeToString(secretBytes)
	keyPrefix = "gsk_" + shortID
	plainKey = keyPrefix + "_" + secret
	keyMasked = keyPrefix + "..." + secret[len(secret)-4:]
	keyHash = HashAPIKey(plainKey)
	return plainKey, keyPrefix, keyMasked, keyHash, nil
}

func ConstantTimeEqualHex(a, b string) bool {
	if len(a) == 0 || len(a) != len(b) {
		return false
	}
	ba, err1 := hex.DecodeString(strings.ToLower(a))
	bb, err2 := hex.DecodeString(strings.ToLower(b))
	if err1 != nil || err2 != nil || len(ba) != len(bb) {
		return false
	}
	return subtle.ConstantTimeCompare(ba, bb) == 1
}

func MarshalStringList(items []string) string {
	if items == nil {
		items = []string{}
	}
	b, err := json.Marshal(items)
	if err != nil {
		return "[]"
	}
	return string(b)
}

func UnmarshalStringList(raw string) []string {
	if strings.TrimSpace(raw) == "" {
		return []string{}
	}
	var out []string
	if err := json.Unmarshal([]byte(raw), &out); err != nil || out == nil {
		return []string{}
	}
	return out
}
