package qr2

import (
	"dwc-server-advanced/common"
	"dwc-server-advanced/logging"
	"strconv"
	"time"
)

// MKWRaceEndModeAuto ends the race inside the game: clients that run the
// payload get the WWFC race-end command and finish. The game then ends the race
// of everyone else by itself, 30 seconds after the first player finished, and
// the whole room goes on to the next course selection. No link is ever closed.
const MKWRaceEndModeAuto = "auto"

// The command travels over UDP, so it is sent again to clients that stay silent.
const mkwRaceEndMaxResends = 5

var (
	mkwRaceEndResendDelay = 3 * time.Second
	mkwRaceEndStatusTTL   = 3 * time.Minute
)

// Whether End race can work in a Mario Kart Wii room right now.
const (
	mkwRaceEndReady     = "ready"
	mkwRaceEndNoPayload = "no_payload"
)

const errNoPayloadInRoom = "nobody in this room runs the payload, so the race can only end by itself"

// MKWRaceEndStatus describes the last race-end request of a room.
type MKWRaceEndStatus struct {
	Requested time.Time `json:"requested"`
	Mode      string    `json:"mode"`
	// Payload counts the players the race-end command was sent to.
	Payload int `json:"payload"`
	// Waiting counts the players without the payload, whose race the game ends.
	Waiting    int `json:"waiting"`
	Disconnect int `json:"disconnect"`
	// Finished counts the payload players whose own race has ended.
	Finished int `json:"finished"`
	// Ended is set when a console reports that the race is over for everyone.
	Ended bool `json:"ended"`
	// Results holds the last result each payload client reported, by profile ID.
	Results map[string]string `json:"results,omitempty"`
}

type mkwRaceEndRequest struct {
	status MKWRaceEndStatus
	// silent holds the payload clients that have not reported anything yet.
	silent map[uint32]bool
	// finished holds the payload clients whose own race has ended.
	finished map[uint32]bool
}

func sessionHasPayload(profileID uint32) bool {
	login := logins[profileID]
	return login != nil && login.PayloadFeatures
}

// mkwRaceEndSupportLocked returns mkwRaceEndReady, mkwRaceEndNoPayload, or ""
// when no race is running.
func mkwRaceEndSupportLocked(group *Group) string {
	if group == nil || group.GameName != "mariokartwii" {
		return ""
	}

	hostID := ""
	if group.server != nil {
		hostID = group.server.Data["dwc_pid"]
	}
	hasPayload, hostHasPayload := false, false
	_, targets := mkwRaceEndCommandParticipantsLocked(group)
	for _, target := range targets {
		if sessionHasPayload(target.profileID) {
			hasPayload = true
			hostHasPayload = hostHasPayload || target.session.Data["dwc_pid"] == hostID
		}
	}

	switch {
	case !hasPayload:
		return mkwRaceEndNoPayload
	// Only the host reports the start of a race. When it cannot, the payload
	// clients are asked anyway, and answer if they are not in a race.
	case mkwRaceActive(group) || !hostHasPayload:
		return mkwRaceEndReady
	default:
		return ""
	}
}

// buildMKWRacePayloadEndMessagesLocked addresses the WWFC race-end command to
// the players that run the payload. A non-nil only limits it to those players.
// It returns the players it is sent to and the number of players without the
// payload.
func buildMKWRacePayloadEndMessagesLocked(group *Group, only map[uint32]bool) (messages []queuedServerMatchMessage, payloadIDs []uint32, others int) {
	if group == nil || group.GameName != "mariokartwii" {
		return nil, nil, 0
	}

	sender, targets := mkwRaceEndCommandParticipantsLocked(group)
	if sender == nil {
		return nil, nil, 0
	}
	message, ok := buildServerMatchCommandMessageLocked(sender, common.MatchWWFCMKWRaceEnd, common.MatchCommandData{Version: 90})
	if !ok {
		return nil, nil, 0
	}

	for _, target := range targets {
		if !sessionHasPayload(target.profileID) {
			others++
			continue
		}
		if only != nil && !only[target.profileID] {
			continue
		}
		messages = append(messages, queuedServerMatchMessage{receiver: target.session, message: message})
		payloadIDs = append(payloadIDs, target.profileID)
	}
	return messages, payloadIDs, others
}

func startMKWRaceEndRequestLocked(group *Group, mode string, payloadIDs []uint32, waiting int, disconnected int) *mkwRaceEndRequest {
	request := &mkwRaceEndRequest{
		status: MKWRaceEndStatus{
			Requested:  time.Now().UTC(),
			Mode:       mode,
			Payload:    len(payloadIDs),
			Waiting:    waiting,
			Disconnect: disconnected,
			Results:    map[string]string{},
		},
		silent:   map[uint32]bool{},
		finished: map[uint32]bool{},
	}
	for _, profileID := range payloadIDs {
		request.silent[profileID] = true
	}
	group.mkwRaceEnd = request
	return request
}

func scheduleMKWRaceEndResend(group *Group, request *mkwRaceEndRequest, left int) {
	if left <= 0 {
		return
	}
	time.AfterFunc(mkwRaceEndResendDelay, func() {
		if resendMKWRaceEnd(group, request) > 0 {
			scheduleMKWRaceEndResend(group, request, left-1)
		}
	})
}

// resendMKWRaceEnd sends the command again to the payload clients that have not
// reported anything, and returns how many there are. Clients that did answer are
// left out: a repeated command makes older payloads start over.
func resendMKWRaceEnd(group *Group, request *mkwRaceEndRequest) int {
	mutex.Lock()
	if groups[group.GroupName] != group || group.mkwRaceEnd != request || request.status.Ended || len(request.silent) == 0 {
		mutex.Unlock()
		return 0
	}
	messages, _, _ := buildMKWRacePayloadEndMessagesLocked(group, request.silent)
	mutex.Unlock()

	return sendQueuedServerMatchMessages(messages)
}

// ProcessMKWRaceEndReport records the result a payload client reports for a
// race-end request (wl:mkw_end_race).
func ProcessMKWRaceEndReport(profileID uint32, result string) {
	mutex.Lock()
	login := logins[profileID]
	if login == nil || login.session == nil || login.session.groupPointer == nil {
		mutex.Unlock()
		return
	}
	group := login.session.groupPointer
	request := group.mkwRaceEnd
	if request == nil {
		mutex.Unlock()
		return
	}

	request.status.Results[strconv.FormatUint(uint64(profileID), 10)] = result
	delete(request.silent, profileID)
	switch result {
	// "native_timeout" is what payloads before "race_decided" report.
	case "race_decided", "native_timeout", "finished":
		if !request.finished[profileID] {
			request.finished[profileID] = true
			request.status.Finished++
		}
	}
	if result == "finished" && !request.status.Ended {
		request.status.Ended = true
		endMKWRaceTrackingLocked(group)
	}
	roomID := group.GroupName
	mutex.Unlock()

	logging.Event("matchmaking_room_game_end_result", map[string]any{
		"room_id":    roomID,
		"profile_id": profileID,
		"result":     result,
	})
}

// endMKWRaceTrackingLocked logs the current race and puts the room back to
// course selection in the server's own records.
func endMKWRaceTrackingLocked(group *Group) {
	if !mkwRaceActive(group) {
		return
	}
	if matchLog, ok := panelMatchLogFromGroupLocked(group); ok {
		go recordPanelMatchLog(matchLog, true)
	}
	markMKWRaceEndedLocked(group)
}

// mkwRaceEndStatusLocked returns a copy of the room's recent race-end status.
func mkwRaceEndStatusLocked(group *Group) *MKWRaceEndStatus {
	request := group.mkwRaceEnd
	if request == nil || time.Since(request.status.Requested) > mkwRaceEndStatusTTL {
		return nil
	}
	status := request.status
	status.Results = make(map[string]string, len(request.status.Results))
	for k, v := range request.status.Results {
		status.Results[k] = v
	}
	return &status
}

// SetPayloadFeatures marks a logged-in profile as running the payload.
func SetPayloadFeatures(profileID uint32) {
	mutex.Lock()
	defer mutex.Unlock()

	if login, exists := logins[profileID]; exists {
		login.PayloadFeatures = true
	}
}
