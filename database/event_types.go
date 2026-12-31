package database

import (
	"encoding/json"
	"slices"
	"sort"
	"strconv"
	"strings"
	"time"
)

// eventInfo describes how an event of the events table appears in the activity
// log of the panel. The pid, room, moderator, reason and name fields hold the
// key of the event data shown in the matching column.
type eventInfo struct {
	category string
	level    string
	summary  string

	pid       string
	room      string
	moderator string
	reason    string
	name      string

	// describe adjusts the entry for data the fields above cannot express.
	describe func(entry *PanelEventLog, data map[string]any)
}

// Categories of the activity log, see panelLogTypes in the web panel.
const (
	categorySecurity = "security"
	categoryNetwork  = "network"
	categorySession  = "session"
	categoryMatch    = "match"
	categoryPanel    = "panel"
	categoryGhost    = "ghost"
)

// hiddenEvents are stored, but the activity log shows them from their own table.
var hiddenEvents = []string{
	"profile_banned",
	"profile_unbanned",
	"room_player_kicked",
	"login_message_created",
}

// hiddenEventInfo has the category and the name of the hidden events.
var hiddenEventInfo = map[string]eventInfo{
	"profile_banned":        {category: "ban", summary: "Player banned"},
	"profile_unbanned":      {category: "unban", summary: "Player unbanned"},
	"room_player_kicked":    {category: "kick", summary: "Player kicked from a private room"},
	"login_message_created": {category: "message", summary: "Login message sent"},
}

// eventCatalogue lists every event of the activity log. An event that is not
// here is neither stored in the database nor shown in the panel.
var eventCatalogue = map[string]eventInfo{
	// Player sessions
	"profile_created":      {category: categorySession, level: "success", summary: "Profile created", pid: "profile_id"},
	"received_login_info":  {category: categorySession, summary: "Login information received", name: "in_game_name"},
	"logged_in":            {category: categorySession, summary: "Logged in", pid: "profile_id", name: "in_game_name"},
	"logged_out":           {category: categorySession, summary: "Logged out", pid: "profile_id"},
	"device_authenticated": {category: categorySession, summary: "Payload device authenticated", pid: "profile_id"},
	"panel_logged_in":      {category: categorySession, summary: "Panel login", moderator: "username"},

	"login_message_delivered": {category: "message", summary: "Login message delivered", pid: "profile_id", moderator: "moderator"},

	// Security alerts
	"reported_bad_packet": {category: categorySecurity, level: "danger", summary: "Potential cheating: bad packet reported", pid: "sender_id",
		describe: describeSuspect("sender_id")},
	"reported_stall": {category: categorySecurity, level: "warn", summary: "Potential cheating: room stall reported", pid: "stalling_id",
		describe: describeSuspect("stalling_id")},
	"room_player_reported":      {category: categorySecurity, level: "warn", summary: "Room player reported", pid: "profile_id", room: "room_id", reason: "reason", moderator: "account"},
	"mkw_invalid_ghost_upload":  {category: categorySecurity, level: "danger", summary: "Potential cheating: invalid Mario Kart Wii ghost upload", pid: "profile_id"},
	"invalid_elo_detected":      {category: categorySecurity, level: "danger", summary: "Potential cheating: invalid VR/BR value", pid: "profile_id", reason: "reason"},
	"invalid_player_data":       {category: categorySecurity, level: "danger", summary: "Potential cheating: invalid player data", pid: "profile_id", reason: "reason"},
	"exploit_blocked":           {category: categorySecurity, level: "danger", summary: "Exploit attempt blocked", pid: "profile_id", reason: "reason"},
	"name_filter_ban":           {category: categorySecurity, level: "danger", summary: "Player banned for a forbidden Mii name", pid: "profile_id", name: "in_game_name"},
	"profile_login_rejected":    {category: categorySecurity, level: "warn", summary: "Game login rejected", pid: "profile_id", reason: "reason", name: "in_game_name"},
	"profile_spoof_blocked":     {category: categorySecurity, level: "danger", summary: "Connection claimed a profile that is not its own", pid: "profile_id", reason: "reason"},
	"restricted_player_blocked": {category: categorySecurity, level: "warn", summary: "Restricted player kept out of a public match", pid: "profile_id"},
	"malformed_packet":          {category: categorySecurity, level: "warn", summary: "Malformed packet dropped", reason: "reason"},
	"panel_login_failed":        {category: categorySecurity, level: "warn", summary: "Failed panel login", moderator: "username", reason: "reason"},
	"panel_login_blocked":       {category: categorySecurity, level: "danger", summary: "Panel login blocked after too many attempts", moderator: "username"},
	"panel_link_code_blocked":   {category: categorySecurity, level: "danger", summary: "Too many wrong profile link codes", pid: "profile_id", moderator: "account"},
	"panel_request_blocked":     {category: categorySecurity, level: "danger", summary: "Cross-site panel request blocked", reason: "reason"},
	"api_secret_rejected":       {category: categorySecurity, level: "danger", summary: "API request with a wrong secret", reason: "endpoint"},

	// Network events
	"natneg_succeeded":          {category: categoryNetwork, level: "success", summary: "NAT negotiation succeeded", room: "group_name"},
	"natneg_failed":             {category: categoryNetwork, level: "warn", summary: "NAT negotiation failed", room: "group_name", reason: "reason"},
	"server_session_opened":     {category: categoryNetwork, summary: "Matchmaking session opened", pid: "profile_id"},
	"server_session_closed":     {category: categoryNetwork, summary: "Matchmaking session closed", pid: "profile_id", reason: "reason"},
	"player_connection_timeout": {category: categoryNetwork, level: "warn", summary: "Player connection timed out", pid: "profile_id", reason: "reason"},
	"backend_started":           {category: categoryNetwork, level: "success", summary: "Server started"},
	"backend_stopped":           {category: categoryNetwork, level: "warn", summary: "Server stopped"},

	"gpcm_returned_error": {category: "error", level: "warn", summary: "GPCM error returned", pid: "profile_id", reason: "error_string", describe: describeGPCMError},

	// Matches
	"group_created":      {category: categoryMatch, summary: "Match group created", room: "group_name", pid: "host_id"},
	"group_deleted":      {category: categoryMatch, summary: "Match group deleted", room: "group_name", reason: "reason"},
	"group_joined":       {category: categoryMatch, summary: "Player joined match group", room: "group_name", pid: "profile_id"},
	"group_left":         {category: categoryMatch, summary: "Player left match group", room: "group_name", pid: "profile_id"},
	"group_host_changed": {category: categoryMatch, summary: "Match host changed", room: "group_name", pid: "new_host_id"},

	// Moderation and panel actions
	"profile_kicked":                      {category: "kick", level: "warn", summary: "Profile kicked", pid: "profile_id", moderator: "moderator", reason: "reason"},
	"profile_forced_room_join":            {category: categoryPanel, level: "warn", summary: "Forced room join queued", pid: "profile_id", room: "room_id", moderator: "moderator"},
	"matchmaking_room_created":            {category: categoryPanel, summary: "Matchmaking room created", pid: "profile_id", room: "room_id", moderator: "moderator"},
	"matchmaking_room_deleted":            {category: categoryPanel, level: "warn", summary: "Matchmaking room deleted", room: "room_id", moderator: "moderator"},
	"matchmaking_room_game_end_attempted": {category: categoryPanel, level: "warn", summary: "Started game end attempted", room: "room_id", moderator: "moderator"},
	"matchmaking_room_game_end_result":    {category: categoryPanel, summary: "Race end result", pid: "profile_id", room: "room_id", describe: describeRaceEnd},
	"matchmaking_room_game_end_fallback":  {category: categoryPanel, level: "warn", summary: "Race end not confirmed, peer links closed", room: "room_id"},
	"profile_link_requested":              {category: categoryPanel, summary: "Profile link code requested", pid: "profile_id", moderator: "account"},
	"profile_linked":                      {category: categoryPanel, level: "success", summary: "Panel account linked to profile", pid: "profile_id", moderator: "account"},
	"profile_unlinked":                    {category: categoryPanel, level: "warn", summary: "Panel account unlinked from profile", pid: "profile_id", moderator: "account"},
	"profile_open_host_changed":           {category: categoryPanel, summary: "Open Host changed", pid: "profile_id", moderator: "account"},
	"profile_misc_right_changed":          {category: categoryPanel, level: "warn", summary: "Player permission changed", pid: "profile_id", moderator: "moderator"},
	"room_player_reports_removed":         {category: categoryPanel, summary: "Player reports removed", pid: "profile_id", moderator: "moderator"},
	"room_player_reports_reset":           {category: categoryPanel, level: "warn", summary: "Player reports reset", pid: "profile_id", moderator: "moderator"},
	"panel_account_created":               {category: categoryPanel, level: "success", summary: "Panel account created", moderator: "moderator", name: "username"},
	"panel_account_updated":               {category: categoryPanel, level: "warn", summary: "Panel account changed", moderator: "moderator", name: "username"},
	"panel_account_deleted":               {category: categoryPanel, level: "warn", summary: "Panel account deleted", moderator: "moderator", name: "username"},
	"site_profile_cleared":                {category: categoryPanel, level: "warn", summary: "Website profile cleared", moderator: "moderator", name: "username"},
	"name_filter_changed":                 {category: categoryPanel, summary: "Mii name filter changed", moderator: "moderator"},
	"disabled_game_added":                 {category: categoryPanel, level: "warn", summary: "Game blocked", moderator: "moderator"},
	"disabled_game_updated":               {category: categoryPanel, summary: "Blocked game updated", moderator: "moderator"},
	"disabled_game_removed":               {category: categoryPanel, level: "success", summary: "Game unblocked", moderator: "moderator"},
	"server_update_scheduled":             {category: categoryPanel, summary: "Server update scheduled", moderator: "moderator"},
	"server_update_installing":            {category: categoryPanel, level: "warn", summary: "Installing server update, restarting"},
	"server_updated":                      {category: categoryPanel, level: "success", summary: "Server updated"},
	"server_settings_changed":             {category: categoryPanel, summary: "Server settings changed", moderator: "moderator"},
	"server_restart_requested":            {category: categoryPanel, level: "warn", summary: "Server restart requested", moderator: "moderator"},
	"https_certificates_generated":        {category: categoryPanel, level: "success", summary: "HTTPS certificates generated", moderator: "moderator"},

	// Mario Kart Wii ghosts
	"panel_mkw_ranking_deleted":  {category: categoryGhost, level: "warn", summary: "Mario Kart Wii ranking deleted", moderator: "moderator"},
	"panel_mkw_profile_cleared":  {category: categoryGhost, level: "danger", summary: "Mario Kart Wii profile rankings cleared", pid: "profile_id", moderator: "moderator"},
	"panel_mkw_ghost_downloaded": {category: categoryGhost, summary: "Moderator downloaded Mario Kart Wii ghost", pid: "profile_id", moderator: "moderator"},
	"mkw_ghost_downloaded":       {category: categoryGhost, summary: "Mario Kart Wii ghost downloaded by game client", pid: "profile_id"},
	"mkw_ghost_uploaded":         {category: categoryGhost, level: "success", summary: "Mario Kart Wii ghost uploaded", pid: "profile_id"},
}

func describeSuspect(key string) func(*PanelEventLog, map[string]any) {
	return func(entry *PanelEventLog, data map[string]any) {
		if suspect := panelEventString(data, key); suspect != "" {
			entry.Summary += " against PID " + suspect
		}
	}
}

func describeGPCMError(entry *PanelEventLog, data map[string]any) {
	if panelEventString(data, "fatal") == "true" {
		entry.Level = "danger"
	}
	code := panelEventString(data, "dwc_error_code")
	if code == "" || code == "0" {
		code = panelEventString(data, "error_code")
	}
	if code != "" {
		entry.Summary += ": " + code
	}
}

// raceEndResults puts what the payload reports about a race end into words.
var raceEndResults = map[string]string{
	"waiting_for_race":               "waiting for the race to start",
	"race_decided":                   "ended for this player",
	"finished":                       "race over",
	"not_in_race":                    "this player was not in a race",
	"end_failed":                     "the game did not end the race",
	"native_timeout":                 "ended for this player",
	"native_timeout_failed":          "the game did not end the race",
	"server_decision_message":        "notice shown",
	"server_decision_message_failed": "notice not shown",
}

func describeRaceEnd(entry *PanelEventLog, data map[string]any) {
	result := panelEventString(data, "result")
	if label, ok := raceEndResults[result]; ok {
		entry.Summary += ": " + label
	} else {
		entry.Summary += ": " + result
	}
	if result == "race_decided" || result == "finished" {
		entry.Level = "success"
	}
}

// StoredEventTypes returns the events written to the events table.
func StoredEventTypes() []string {
	return append(listedEventTypes(), hiddenEvents...)
}

// listedEventTypes returns the events the activity log reads from the events table.
func listedEventTypes() []string {
	types := make([]string, 0, len(eventCatalogue))
	for eventType := range eventCatalogue {
		types = append(types, eventType)
	}
	slices.Sort(types)
	return types
}

// EventTypeInfo names an event a webhook can report.
type EventTypeInfo struct {
	Type     string `json:"type"`
	Category string `json:"category"`
	Label    string `json:"label"`
}

// EventTypes returns every event, sorted by name.
func EventTypes() []EventTypeInfo {
	types := make([]EventTypeInfo, 0, len(eventCatalogue)+len(hiddenEventInfo))
	for _, events := range []map[string]eventInfo{eventCatalogue, hiddenEventInfo} {
		for eventType, info := range events {
			types = append(types, EventTypeInfo{Type: eventType, Category: info.category, Label: info.summary})
		}
	}
	slices.SortFunc(types, func(a, b EventTypeInfo) int { return strings.Compare(a.Label, b.Label) })
	return types
}

// EventCategory returns the activity log category of an event, or "".
func EventCategory(eventType string) string {
	return eventCatalogue[eventType].category
}

// EventAffectsLogs reports whether an event adds an entry to the activity log.
func EventAffectsLogs(eventType string) bool {
	if _, ok := eventCatalogue[eventType]; ok {
		return true
	}
	return eventType == "panel_match_log_recorded" || slices.Contains(hiddenEvents, eventType)
}

func panelEventLogFromDatabaseEvent(id int, eventType string, eventData string, eventTime time.Time) (PanelEventLog, bool) {
	info, ok := eventCatalogue[eventType]
	if !ok {
		return PanelEventLog{}, false
	}

	data := map[string]any{}
	if eventData != "" {
		if err := json.Unmarshal([]byte(eventData), &data); err != nil || data == nil {
			data = map[string]any{"raw": eventData}
		}
	}

	entry := PanelEventLog{
		ID:        "event-" + strconv.Itoa(id),
		Type:      info.category,
		Level:     info.level,
		CreatedAt: eventTime,
		Summary:   info.summary,
	}
	if entry.Level == "" {
		entry.Level = "info"
	}

	// A value shown in a column of its own is not repeated in the details.
	shown := map[string]bool{}
	column := func(dst *string, key string) {
		if key == "" {
			return
		}
		if value := panelEventString(data, key); value != "" {
			*dst = value
			shown[key] = true
		}
	}
	if info.pid != "" {
		entry.TargetPID = panelEventUint32(data, info.pid)
		shown[info.pid] = entry.TargetPID != 0 || panelEventString(data, info.pid) == "0"
	}
	column(&entry.RoomID, info.room)
	column(&entry.Moderator, info.moderator)
	column(&entry.Reason, info.reason)
	column(&entry.TargetName, info.name)
	if info.describe != nil {
		info.describe(&entry, data)
	}

	entry.Extra = panelEventExtra(data, shown)
	return entry, true
}

func panelEventString(data map[string]any, key string) string {
	switch v := data[key].(type) {
	case nil:
		return ""
	case string:
		return strings.TrimSpace(v)
	case bool:
		return strconv.FormatBool(v)
	case float64:
		return strconv.FormatFloat(v, 'f', -1, 64)
	default:
		encoded, err := json.Marshal(v)
		if err != nil {
			return ""
		}
		return string(encoded)
	}
}

func panelEventUint32(data map[string]any, key string) uint32 {
	parsed, err := strconv.ParseUint(panelEventString(data, key), 10, 32)
	if err != nil {
		return 0
	}
	return uint32(parsed)
}

func panelEventExtra(data map[string]any, shown map[string]bool) string {
	keys := make([]string, 0, len(data))
	for key := range data {
		if !shown[key] {
			keys = append(keys, key)
		}
	}
	sort.Strings(keys)

	details := logDetails{}
	for _, key := range keys {
		if key == "peers" {
			details.addPeers(data[key])
			continue
		}
		details.add(key, panelEventString(data, key))
	}
	return details.String()
}

// logDetails is the text with the details of an activity log entry. The panel
// splits it into its keys and values: "key=value | key=value".
type logDetails []string

const logDetailSeparator = " | "

func (d *logDetails) add(key string, value string) {
	if value != "" {
		*d = append(*d, key+"="+strings.ReplaceAll(value, logDetailSeparator, " / "))
	}
}

func (d logDetails) with(key string, value string) logDetails {
	d.add(key, value)
	return d
}

func (d logDetails) String() string {
	return strings.Join(d, logDetailSeparator)
}

// addPeers makes the two consoles of a NAT negotiation readable.
func (d *logDetails) addPeers(value any) {
	peers, ok := value.([]any)
	if !ok {
		return
	}

	for i, peer := range peers {
		peerData, ok := peer.(map[string]any)
		if !ok {
			continue
		}
		label := panelEventString(peerData, "ip_address")
		if pid := panelEventString(peerData, "profile_id"); pid != "" {
			label = strings.TrimSpace("PID " + pid + " " + label)
		}
		if failed := panelEventString(peerData, "failed_count"); failed != "" {
			label += " (" + failed + " failed)"
		}
		d.add("peer_"+strconv.Itoa(i+1), label)
	}
}
