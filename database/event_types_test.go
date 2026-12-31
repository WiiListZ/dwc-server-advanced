package database

import (
	"testing"
	"time"
)

func TestPanelEventLogFromDatabaseEvent(t *testing.T) {
	for _, test := range []struct {
		name, eventType, data string
		want                  PanelEventLog
	}{
		{
			"values with a column of their own are not repeated", "mkw_invalid_ghost_upload",
			`{"profile_id":7,"course":"Luigi Circuit"}`,
			PanelEventLog{Type: "security", Level: "danger", Summary: "Potential cheating: invalid Mario Kart Wii ghost upload", TargetPID: 7, Extra: "course=Luigi Circuit"},
		},
		{
			"no profile yet", "gpcm_returned_error",
			`{"profile_id":0,"error_string":"Bad login","error_code":256,"fatal":true}`,
			PanelEventLog{Type: "error", Level: "danger", Summary: "GPCM error returned: 256", Reason: "Bad login", Extra: "error_code=256 | fatal=true"},
		},
		{
			"peers of a NAT negotiation", "natneg_failed",
			`{"group_name":"ABC","peers":[{"profile_id":1,"ip_address":"192.0.2.1","failed_count":3},{"ip_address":"192.0.2.2"}]}`,
			PanelEventLog{Type: "network", Level: "warn", Summary: "NAT negotiation failed", RoomID: "ABC", Extra: "peer_1=PID 1 192.0.2.1 (3 failed) | peer_2=192.0.2.2"},
		},
		{
			"a value cannot add details", "malformed_packet",
			`{"reason":"Too short","packet":"a | fatal=true"}`,
			PanelEventLog{Type: "security", Level: "warn", Summary: "Malformed packet dropped", Reason: "Too short", Extra: "packet=a / fatal=true"},
		},
		{
			"broken data", "backend_started", `[1]`,
			PanelEventLog{Type: "network", Level: "success", Summary: "Server started", Extra: "raw=[1]"},
		},
	} {
		t.Run(test.name, func(t *testing.T) {
			now := time.Now()
			test.want.ID, test.want.CreatedAt = "event-1", now
			got, ok := panelEventLogFromDatabaseEvent(1, test.eventType, test.data, now)
			if !ok || got != test.want {
				t.Errorf("got  %+v\nwant %+v", got, test.want)
			}
		})
	}

	if _, ok := panelEventLogFromDatabaseEvent(1, "unknown_event", `{}`, time.Now()); ok {
		t.Error("an unknown event is in the log")
	}
}

func TestEventTypesNameEveryStoredEvent(t *testing.T) {
	named := map[string]bool{}
	for _, info := range EventTypes() {
		if info.Category == "" || info.Label == "" {
			t.Errorf("%s has no category or name", info.Type)
		}
		named[info.Type] = true
	}
	for _, eventType := range StoredEventTypes() {
		if !named[eventType] {
			t.Errorf("%s is stored but cannot be picked for a webhook", eventType)
		}
	}
}
