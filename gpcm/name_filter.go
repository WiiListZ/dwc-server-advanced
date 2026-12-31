package gpcm

import (
	"dwc-server-advanced/common"
	"dwc-server-advanced/logging"
	"fmt"
	"strings"
	"sync/atomic"
	"time"

	"github.com/logrusorgru/aurora/v3"
)

const (
	nameFilterSetting = "name_filter"

	// NameFilterModerator is the moderator shown on automatic bans.
	NameFilterModerator = "Name filter"
)

var nameFilter atomic.Pointer[common.NameFilter]

func loadNameFilter() {
	filter := common.DefaultNameFilter()
	if _, err := db.GetSetting(nameFilterSetting, &filter); err != nil {
		logging.Error("GPCM", "Failed to load the Mii name filter:", err)
		return
	}
	nameFilter.Store(&filter)
}

// GetNameFilter returns the Mii name filter in use.
func GetNameFilter() common.NameFilter {
	if filter := nameFilter.Load(); filter != nil {
		return *filter
	}
	return common.DefaultNameFilter()
}

// SetNameFilter stores the filter and applies it to the players who are online.
// It returns how many of them were banned.
func SetNameFilter(filter common.NameFilter) (int, error) {
	if err := db.SetSetting(nameFilterSetting, filter); err != nil {
		return 0, err
	}
	nameFilter.Store(&filter)

	banned := 0
	for _, match := range MatchOnlineNames(filter) {
		if banForName(match.ProfileID, match.Name, match.Word, match.GameName) {
			KickPlayerCustomMessage(match.ProfileID, filter.Reason, WWFCMsgProfileBannedCustom)
			banned++
		}
	}
	return banned, nil
}

// NameFilterMatch is an online player with a forbidden name.
type NameFilterMatch struct {
	ProfileID uint32 `json:"pid"`
	Name      string `json:"name"`
	Word      string `json:"word"`
	GameName  string `json:"game"`
	// Staff members are never banned automatically.
	Staff bool `json:"staff"`
}

// MatchOnlineNames lists the online players the filter would ban.
func MatchOnlineNames(filter common.NameFilter) []NameFilterMatch {
	matches := []NameFilterMatch{}
	for _, user := range GetOnlineUsers() {
		word, matched := filter.Match(user.Name)
		if !matched {
			continue
		}
		matches = append(matches, NameFilterMatch{
			ProfileID: user.ProfileID,
			Name:      user.Name,
			Word:      word,
			GameName:  user.GameName,
			Staff:     isStaffProfile(user.ProfileID),
		})
	}
	return matches
}

func isStaffProfile(profileID uint32) bool {
	staff, err := db.IsStaffProfile(profileID)
	if err != nil {
		logging.Error("GPCM", "Failed to check whether a profile belongs to the staff:", err)
	}
	return staff
}

// BanExpiry returns when a ban of the given length ends, and its length in
// minutes. The date is nil for a permanent ban.
func BanExpiry(duration string, now time.Time) (expiresAt *time.Time, minutes uint64, ok bool) {
	switch strings.ToLower(strings.TrimSpace(duration)) {
	case "3m":
		minutes = 3
	case "1h":
		minutes = 60
	case "1d":
		minutes = 24 * 60
	case "3d":
		minutes = 3 * 24 * 60
	case "1w":
		minutes = 7 * 24 * 60
	case "4w":
		minutes = 4 * 7 * 24 * 60
	case "6mo":
		minutes = 180 * 24 * 60
	case "permanent":
		return nil, 0, true
	default:
		return nil, 0, false
	}

	end := now.UTC().Add(time.Duration(minutes) * time.Minute)
	return &end, minutes, true
}

// banForName bans a player whose Mii name contains a forbidden word. It must
// not be called with the mutex locked.
func banForName(profileID uint32, name string, word string, gameName string) bool {
	if isStaffProfile(profileID) {
		logging.Warn("GPCM", "The name filter matches a staff member and does nothing:", aurora.Cyan(name))
		return false
	}

	filter := GetNameFilter()
	expiresAt, minutes, ok := BanExpiry(filter.Duration, time.Now())
	if !ok {
		expiresAt, minutes, _ = BanExpiry(common.NameFilterDefaultDuration, time.Now())
	}

	hidden := fmt.Sprintf("The name %q contains %q", name, word)
	if !db.BanUserUntilWithName(profileID, true, expiresAt, filter.Reason, hidden, NameFilterModerator, name) {
		logging.Error("GPCM", "Failed to ban profile", aurora.Cyan(profileID), "for its name")
		return false
	}

	logging.Notice("GPCM", "Banned profile", aurora.Cyan(profileID), "for the name", aurora.Cyan(name).String()+", which contains", aurora.Cyan(word))
	logging.Event("profile_banned", map[string]any{
		"profile_id":     profileID,
		"full_ban":       true,
		"length_minutes": minutes,
		"permanent":      expiresAt == nil,
		"reason":         filter.Reason,
		"reason_hidden":  hidden,
		"moderator":      NameFilterModerator,
	})
	logging.Event("name_filter_ban", map[string]any{
		"profile_id":   profileID,
		"in_game_name": name,
		"word":         word,
		"game_name":    gameName,
	})
	return true
}

// enforceNameFilter bans and disconnects the player when one of the names is
// forbidden. It returns true when the session has ended.
func (g *GameSpySession) enforceNameFilter(names ...string) bool {
	filter := GetNameFilter()
	for _, name := range names {
		word, matched := filter.Match(name)
		if !matched || !banForName(g.User.ProfileId, name, word, g.GameName) {
			continue
		}
		g.replyError(GPError{
			ErrorCode:   ErrLogin.ErrorCode,
			ErrorString: "The Mii name contains a forbidden word.",
			Fatal:       true,
			WWFCMessage: WWFCMsgProfileBannedCustom,
			Reason:      filter.Reason,
		})
		return true
	}
	return false
}
