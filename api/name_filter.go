package api

import (
	"dwc-server-advanced/common"
	"dwc-server-advanced/gpcm"
	"dwc-server-advanced/logging"
	"net/http"
	"strings"
	"time"
)

// hiddenName replaces a forbidden Mii name on the public website.
const hiddenName = "Name hidden"

type nameFilterRequest struct {
	common.NameFilter
	// Name is tried against the filter by a preview.
	Name string `json:"name"`
}

// HandlePanelNameFilter manages the automatic bans for Mii names:
//
//	GET  current filter
//	PUT  saves the filter and applies it to the online players
//	POST previews an unsaved filter: online players it would ban, and one name
func HandlePanelNameFilter(w http.ResponseWriter, r *http.Request) {
	account, ok := requirePanelRight(w, r, panelRightViewBans, "view bans")
	if !ok {
		return
	}

	if r.Method == http.MethodGet {
		writePanelJSON(w, http.StatusOK, gpcm.GetNameFilter())
		return
	}
	if r.Method != http.MethodPut && r.Method != http.MethodPost {
		w.Header().Set("Allow", "GET, PUT, POST")
		writePanelError(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	if account.Role != "owner" {
		writePanelError(w, http.StatusForbidden, "owner account required")
		return
	}

	req := nameFilterRequest{}
	if !readPanelJSON(w, r, &req) {
		return
	}
	filter := req.NameFilter
	if err := filter.Normalize(); err != nil {
		writePanelError(w, http.StatusBadRequest, err.Error())
		return
	}
	if _, _, ok := gpcm.BanExpiry(filter.Duration, time.Now()); !ok {
		writePanelError(w, http.StatusBadRequest, "invalid duration")
		return
	}

	if r.Method == http.MethodPost {
		// The preview also answers while the filter is still switched off
		filter.Enabled = true
		word, _ := filter.Match(req.Name)
		writePanelJSON(w, http.StatusOK, map[string]any{
			"word":   word,
			"online": gpcm.MatchOnlineNames(filter),
		})
		return
	}

	banned, err := gpcm.SetNameFilter(filter)
	if err != nil {
		logging.Error("API:NameFilter", "Failed to save the name filter:", err)
		writePanelError(w, http.StatusInternalServerError, "failed to save the name filter")
		return
	}

	logging.Event("name_filter_changed", map[string]any{
		"moderator": account.Username,
		"enabled":   filter.Enabled,
		"words":     len(filter.Words),
		"banned":    banned,
	})
	writePanelJSON(w, http.StatusOK, map[string]any{"filter": filter, "banned": banned})
}

// publicPlayerName hides names the filter forbids, so a banned name does not
// stay readable in the public ban list.
func publicPlayerName(name string) string {
	filter := gpcm.GetNameFilter()
	if _, matched := filter.Match(strings.TrimSpace(name)); matched {
		return hiddenName
	}
	return name
}
