package gpcm

import (
	"testing"
	"time"
)

func TestBanExpiry(t *testing.T) {
	now := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)

	expires, minutes, ok := BanExpiry(" 1W ", now)
	if !ok || minutes != 7*24*60 || !expires.Equal(now.AddDate(0, 0, 7)) {
		t.Errorf("1w: %v, %d, %v", expires, minutes, ok)
	}
	if expires, _, ok := BanExpiry("permanent", now); !ok || expires != nil {
		t.Errorf("permanent: %v, %v", expires, ok)
	}
	for _, duration := range []string{"", "2y"} {
		if _, _, ok := BanExpiry(duration, now); ok {
			t.Errorf("%q must be refused", duration)
		}
	}
}
