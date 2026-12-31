package logging

import (
	"strconv"
	"testing"
	"time"
)

func TestThrottleEventCountsSkippedEvents(t *testing.T) {
	throttledEvents = map[string]throttledEvent{}
	now := time.Unix(1000, 0)

	if skipped, ok := throttleEvent("a", time.Minute, now); !ok || skipped != 0 {
		t.Fatalf("first event: got %d, %v", skipped, ok)
	}
	for i := 0; i < 3; i++ {
		if _, ok := throttleEvent("a", time.Minute, now.Add(time.Second)); ok {
			t.Fatal("event inside the interval was reported")
		}
	}
	if _, ok := throttleEvent("b", time.Minute, now); !ok {
		t.Fatal("another key was throttled")
	}
	if skipped, ok := throttleEvent("a", time.Minute, now.Add(time.Minute)); !ok || skipped != 3 {
		t.Fatalf("event after the interval: got %d, %v, want 3, true", skipped, ok)
	}
}

func TestThrottleEventIsBounded(t *testing.T) {
	throttledEvents = map[string]throttledEvent{}
	now := time.Unix(1000, 0)
	for i := 0; i < maxThrottledEvents*2; i++ {
		throttleEvent(strconv.Itoa(i), time.Hour, now)
	}
	if len(throttledEvents) > maxThrottledEvents {
		t.Fatalf("%d entries kept, want at most %d", len(throttledEvents), maxThrottledEvents)
	}
}

func TestEventCallbackPanicIsRecovered(t *testing.T) {
	eventCallbacks = nil
	defer func() { eventCallbacks = nil }()
	RegisterEventCallback([]string{"boom"}, func(string, map[string]any) { panic("boom") })
	EventSynced("boom", nil)
}

func TestRecoverPacket(t *testing.T) {
	func() {
		defer RecoverPacket("TEST", "127.0.0.1:1")
		var packet []byte
		_ = packet[4]
	}()
}

func TestWebhookValue(t *testing.T) {
	cases := map[string]any{
		"  - ``1``\n  - ``2``": []int{1, 2},
		"  - ``<nil>``":        nil,
		"  - ``a``":            "a",
	}
	for want, value := range cases {
		if got := encodeWebhookValue(value); got != want {
			t.Errorf("encodeWebhookValue(%v) = %q, want %q", value, got, want)
		}
	}
}
