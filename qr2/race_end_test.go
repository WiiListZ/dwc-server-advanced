package qr2

import (
	"dwc-server-advanced/common"
	"testing"
	"time"
)

// raceEndTestRoom builds a Mario Kart Wii room in the middle of a race with a
// payload host (1001) and a vanilla peer (1002).
func raceEndTestRoom(t *testing.T) (*Group, *Session, *Session) {
	t.Helper()
	host := &Session{
		Authenticated: true,
		Data:          map[string]string{"dwc_pid": "1001"},
		SearchID:      (uint64(29900) << 32) | 0x7f000001,
	}
	peer := &Session{
		Authenticated: true,
		Data:          map[string]string{"dwc_pid": "1002"},
		SearchID:      (uint64(29901) << 32) | 0x7f000002,
	}
	group := &Group{
		GroupName:        "room1",
		GameName:         "mariokartwii",
		MKWRaceNumber:    2,
		MKWCourseID:      8,
		MKWEngineClassID: 1,
		server:           host,
		players:          map[*Session]bool{host: true, peer: true},
	}
	host.groupPointer = group
	peer.groupPointer = group

	mutex.Lock()
	previousGroups, previousLogins := groups, logins
	groups = map[string]*Group{"room1": group}
	logins = map[uint32]*LoginInfo{
		1001: {ProfileID: 1001, PayloadFeatures: true, session: host},
		1002: {ProfileID: 1002, session: peer},
	}
	host.login, peer.login = logins[1001], logins[1002]
	mutex.Unlock()

	t.Cleanup(func() {
		mutex.Lock()
		groups, logins = previousGroups, previousLogins
		mutex.Unlock()
	})
	return group, host, peer
}

func TestRaceEndCommandGoesOnlyToPayloadClients(t *testing.T) {
	group, host, _ := raceEndTestRoom(t)

	mutex.Lock()
	messages, payloadIDs, others := buildMKWRacePayloadEndMessagesLocked(group, nil)
	mutex.Unlock()

	if len(messages) != 1 || messages[0].receiver != host || len(payloadIDs) != 1 || payloadIDs[0] != 1001 || others != 1 {
		t.Fatalf("got %d messages, payload %v, others %d", len(messages), payloadIDs, others)
	}
	message := messages[0].message
	if len(message) != 0x14 || message[8] != common.MatchWWFCMKWRaceEnd {
		t.Fatalf("message = % x, want an empty WWFC_MKW_RACE_END", message)
	}
	if data, ok := common.DecodeMatchCommand(message[8], message[0x14:], 90); !ok || data.Command != common.MatchWWFCMKWRaceEnd {
		t.Fatalf("decoded = %+v, %v", data, ok)
	}
}

func holdRaceEndResends(t *testing.T) {
	t.Helper()
	previousDelay := mkwRaceEndResendDelay
	mkwRaceEndResendDelay = time.Hour // the tests resend by hand
	t.Cleanup(func() { mkwRaceEndResendDelay = previousDelay })
}

func raceEndStatus(group *Group) *MKWRaceEndStatus {
	mutex.Lock()
	defer mutex.Unlock()
	return mkwRaceEndStatusLocked(group)
}

func TestRaceEndKeepsTheRoomAndWaitsForTheConsoles(t *testing.T) {
	holdRaceEndResends(t)
	group, host, peer := raceEndTestRoom(t)

	ended, ok, message := EndMKWRace("room1", MKWRaceEndModeAuto)
	if !ok {
		t.Fatalf("EndMKWRace() failed: %s", message)
	}
	if ended.PayloadTargets != 1 || ended.WaitingPlayers != 1 || ended.DisconnectTargets != 0 || ended.ServerStateReset {
		t.Fatalf("EndMKWRace() = %+v", ended)
	}

	racing := func() bool {
		mutex.Lock()
		defer mutex.Unlock()
		return mkwRaceActive(group)
	}
	if !racing() {
		t.Fatal("race marked as ended before a console confirmed it")
	}

	mutex.Lock()
	request := group.mkwRaceEnd
	mutex.Unlock()
	if sent := resendMKWRaceEnd(group, request); sent != 1 {
		t.Fatalf("resent to %d silent players, want 1", sent)
	}

	ProcessMKWRaceEndReport(1001, "race_decided")
	if sent := resendMKWRaceEnd(group, request); sent != 0 {
		t.Fatalf("resent to %d players after the report, want 0", sent)
	}
	if status := raceEndStatus(group); status.Finished != 1 || status.Ended || !racing() {
		t.Fatalf("status after race_decided = %+v, racing %v", status, racing())
	}

	ProcessMKWRaceEndReport(1001, "finished")
	if status := raceEndStatus(group); status.Finished != 1 || !status.Ended || status.Results["1001"] != "finished" {
		t.Fatalf("status after finished = %+v", status)
	}

	mutex.Lock()
	defer mutex.Unlock()
	if state := roomStateFromGroup(group); state != "waiting_for_course_selection" {
		t.Fatalf("room state = %q", state)
	}
	if groups["room1"] != group || !group.players[host] || !group.players[peer] {
		t.Fatal("ending the race changed the players of the room")
	}
}

func TestRaceEndCanBeRequestedAgain(t *testing.T) {
	holdRaceEndResends(t)
	group, _, _ := raceEndTestRoom(t)

	for range 2 {
		if _, ok, message := EndMKWRace("room1", MKWRaceEndModeAuto); !ok {
			t.Fatalf("EndMKWRace() failed: %s", message)
		}
	}

	// What older payloads report when their own race has ended.
	ProcessMKWRaceEndReport(1001, "server_decision_message_failed")
	ProcessMKWRaceEndReport(1001, "native_timeout")
	if status := raceEndStatus(group); status.Finished != 1 || status.Ended {
		t.Fatalf("status = %+v", status)
	}
}

func TestRaceEndWithoutPayloadLeavesTheRoomAlone(t *testing.T) {
	group, _, _ := raceEndTestRoom(t)
	mutex.Lock()
	logins[1001].PayloadFeatures = false
	mutex.Unlock()

	if _, ok, message := EndMKWRace("room1", MKWRaceEndModeAuto); ok || message != errNoPayloadInRoom {
		t.Fatalf("EndMKWRace() = %v, %q", ok, message)
	}

	mutex.Lock()
	defer mutex.Unlock()
	if !mkwRaceActive(group) || group.mkwRaceEnd != nil {
		t.Fatal("a refused request changed the room")
	}
}

func TestRaceEndSupport(t *testing.T) {
	holdRaceEndResends(t)
	group, _, peer := raceEndTestRoom(t)
	support := func(hostPayload, peerPayload bool, course int) string {
		mutex.Lock()
		defer mutex.Unlock()
		logins[1001].PayloadFeatures, logins[1002].PayloadFeatures = hostPayload, peerPayload
		group.MKWCourseID = course
		return mkwRaceEndSupportLocked(group)
	}

	for _, test := range []struct {
		host, peer bool
		course     int
		want       string
	}{
		{true, false, 8, mkwRaceEndReady},
		{true, true, -1, ""},
		{false, false, 8, mkwRaceEndNoPayload},
		{false, false, -1, mkwRaceEndNoPayload},
		{false, true, -1, mkwRaceEndReady},
	} {
		if got := support(test.host, test.peer, test.course); got != test.want {
			t.Errorf("support(host %v, peer %v, course %d) = %q, want %q", test.host, test.peer, test.course, got, test.want)
		}
	}

	// The host cannot report the race, but another player can end it.
	support(false, true, -1)
	ended, ok, message := EndMKWRace("room1", MKWRaceEndModeAuto)
	if !ok || ended.PayloadTargets != 1 || ended.WaitingPlayers != 1 {
		t.Fatalf("EndMKWRace() = %+v, %v, %q", ended, ok, message)
	}
	mutex.Lock()
	messages, _, _ := buildMKWRacePayloadEndMessagesLocked(group, nil)
	mutex.Unlock()
	if len(messages) != 1 || messages[0].receiver != peer {
		t.Fatal("the command did not go to the only payload player")
	}
}
