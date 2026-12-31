package api

import (
	"dwc-server-advanced/common"
	"net/http"
	"strings"
)

const maxGameNameQueries = 100

// The game list names these games after their Japanese release.
var westernGameTitles = map[string]string{
	"smashbrosxwii": "Super Smash Bros. Brawl",
}

// HandlePublicGameNames serves GET /api/public/game-names?name=mariokartwii,
// where name can repeat. It answers with the title of every game it knows:
// {"mariokartwii": "Mario Kart Wii"}.
func HandlePublicGameNames(w http.ResponseWriter, r *http.Request) {
	if !allowMethod(w, r, http.MethodGet) {
		return
	}

	names := r.URL.Query()["name"]
	if len(names) > maxGameNameQueries {
		names = names[:maxGameNameQueries]
	}

	titles := map[string]string{}
	for _, name := range names {
		if title := gameTitle(name); title != "" {
			titles[name] = title
		}
	}

	writePanelJSON(w, http.StatusOK, titles)
}

// gameTitle is the name of a game as printed on its box, or "" when unknown.
func gameTitle(gameName string) string {
	if title := westernGameTitles[gameName]; title != "" {
		return title
	}

	info := common.GetGameInfoByName(gameName)
	if info == nil {
		return ""
	}

	title := strings.TrimSpace(info.Description)
	for _, platform := range []string{" (Wii)", " (DS)", " (WiiWare)", " (DSiWare)"} {
		title = strings.TrimSuffix(title, platform)
	}
	return title
}
