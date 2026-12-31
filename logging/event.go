package logging

import (
	"maps"
	"runtime/debug"
	"sync"
	"time"
)

type eventCallbackConfig struct {
	Function   func(eventType string, eventData map[string]any)
	EventTypes map[string]struct{}
	AllEvents  bool
}

func (c *eventCallbackConfig) wants(eventType string) bool {
	if c.AllEvents {
		return true
	}
	_, ok := c.EventTypes[eventType]
	return ok
}

// call runs the callback. A failing callback must never take the server down.
func (c *eventCallbackConfig) call(eventType string, eventData map[string]any) {
	defer func() {
		if r := recover(); r != nil {
			Error("LOGGING", "Event callback failed for", eventType+":", r, "\n"+string(debug.Stack()))
		}
	}()
	c.Function(eventType, eventData)
}

var (
	eventCallbacks []eventCallbackConfig
	mutex          sync.RWMutex
)

// Event reports an event to every interested callback without waiting for it.
func Event(eventType string, eventData map[string]any) {
	mutex.RLock()
	defer mutex.RUnlock()
	for i := range eventCallbacks {
		if callback := eventCallbacks[i]; callback.wants(eventType) {
			go callback.call(eventType, eventData)
		}
	}
}

// EventSynced reports an event and returns once every callback has run.
func EventSynced(eventType string, eventData map[string]any) {
	mutex.RLock()
	defer mutex.RUnlock()
	for i := range eventCallbacks {
		if callback := eventCallbacks[i]; callback.wants(eventType) {
			callback.call(eventType, eventData)
		}
	}
}

// maxThrottledEvents bounds the memory used by EventThrottled.
const maxThrottledEvents = 4096

type throttledEvent struct {
	until   time.Time
	skipped int
}

var (
	throttledEvents = map[string]throttledEvent{}
	throttledMutex  sync.Mutex
)

// EventThrottled reports an event at most once per interval for the same event
// type and key, so that a client repeating a request cannot flood the activity
// log. The next reported event carries the number of skipped ones in "repeated".
func EventThrottled(key string, interval time.Duration, eventType string, eventData map[string]any) {
	skipped, ok := throttleEvent(eventType+"\x00"+key, interval, time.Now())
	if !ok {
		return
	}
	if skipped > 0 {
		withCount := map[string]any{"repeated": skipped}
		maps.Copy(withCount, eventData)
		eventData = withCount
	}
	Event(eventType, eventData)
}

func throttleEvent(key string, interval time.Duration, now time.Time) (int, bool) {
	throttledMutex.Lock()
	defer throttledMutex.Unlock()

	entry, exists := throttledEvents[key]
	if exists && now.Before(entry.until) {
		entry.skipped++
		throttledEvents[key] = entry
		return 0, false
	}

	if !exists && len(throttledEvents) >= maxThrottledEvents {
		for other, e := range throttledEvents {
			if !now.Before(e.until) {
				delete(throttledEvents, other)
			}
		}
		// Still full: many different keys are active at once, drop one of them.
		for other := range throttledEvents {
			if len(throttledEvents) < maxThrottledEvents {
				break
			}
			delete(throttledEvents, other)
		}
	}

	throttledEvents[key] = throttledEvent{until: now.Add(interval)}
	return entry.skipped, true
}

// ReportMalformedPacket records a packet that no real console would send.
func ReportMalformedPacket(service, address, reason string) {
	EventThrottled(service+"\x00"+hostOnly(address)+"\x00"+reason, 5*time.Minute, "malformed_packet", map[string]any{
		"service":    service,
		"ip_address": address,
		"reason":     reason,
	})
}

// RecoverPacket keeps the server running when a packet handler panics. It must
// be deferred directly by the handler.
func RecoverPacket(service, address string) {
	if r := recover(); r != nil {
		Error(service, "Recovered while handling a packet from", address+":", r, "\n"+string(debug.Stack()))
		ReportMalformedPacket(service, address, "packet could not be processed")
	}
}

// hostOnly removes the port of an IPv4 address.
func hostOnly(address string) string {
	for i := len(address) - 1; i >= 0; i-- {
		if address[i] == ':' {
			return address[:i]
		}
	}
	return address
}

func RegisterEventCallback(eventTypes []string, callback func(eventType string, eventData map[string]any)) {
	eventTypeSet := make(map[string]struct{})
	allEvents := false
	for _, eventType := range eventTypes {
		if eventType == "all" {
			allEvents = true
			eventTypeSet = make(map[string]struct{})
			break
		}
		eventTypeSet[eventType] = struct{}{}
	}

	mutex.Lock()
	defer mutex.Unlock()
	eventCallbacks = append(eventCallbacks, eventCallbackConfig{
		Function:   callback,
		EventTypes: eventTypeSet,
		AllEvents:  allEvents,
	})
}
