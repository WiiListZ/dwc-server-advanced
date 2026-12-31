package qr2

import (
	"dwc-server-advanced/logging"
	"strconv"
	"strings"
	"time"
)

var gpErrorCallback func(uint32, string)

func SetGPErrorCallback(callback func(uint32, string)) {
	gpErrorCallback = callback
}

// reportGPError has GPCM disconnect a player. It never waits: GPCM may hold its
// own lock while it calls into QR2, so waiting for it here would deadlock.
func reportGPError(profileID uint32, reason string) {
	if gpErrorCallback != nil {
		go gpErrorCallback(profileID, reason)
	}
}

// reportSecurityEvent records suspicious behaviour of a player, at most once
// per minute for the same reason.
func reportSecurityEvent(eventType string, profileID uint32, address string, reason string) {
	pid := strconv.FormatUint(uint64(profileID), 10)
	host, _, _ := strings.Cut(address, ":")
	logging.EventThrottled(pid+"\x00"+host+"\x00"+reason, time.Minute, eventType, map[string]any{
		"profile_id": profileID,
		"ip_address": host,
		"reason":     reason,
	})
}
