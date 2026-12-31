package api

import (
	"dwc-server-advanced/common"
	"dwc-server-advanced/database"
	"dwc-server-advanced/logging"
	"net/http"
	"strings"
)

var (
	db database.Connection

	apiSecret string
)

func StartServer(reload bool) {
	// Get config
	config := common.GetConfig()

	apiSecret = config.APISecret
	if apiSecret == defaultAPISecret {
		logging.Warn("API", "apiSecret still has the public example value, so /api/ban, /api/unban and /api/kick stay disabled. Set a long random secret to use them.")
	}

	// Start SQL
	db = database.Start(config)
	loadDisabledGames()
	loadProfiles()
	announceSetupCode()

	startPanelEventStream()

	startUpdater()
}

// panelRouter adds the checks of protectPanel to every panel endpoint.
type panelRouter struct {
	*http.ServeMux
}

func (mux panelRouter) HandleFunc(pattern string, handler http.HandlerFunc) {
	if strings.HasPrefix(pattern, "/api/panel/") {
		handler = protectPanel(handler)
	}
	mux.ServeMux.HandleFunc(pattern, handler)
}

func Shutdown() {
	db.Close()
}

func RegisterHandlers(router *http.ServeMux) {
	mux := panelRouter{router}

	mux.HandleFunc("/panel", HandlePanel)
	mux.HandleFunc("/panel/", HandlePanel)
	mux.HandleFunc("/settings", HandleSettings)
	mux.HandleFunc("/settings/", HandleSettings)
	mux.HandleFunc("/errors", HandleErrorsPage)
	mux.HandleFunc("/errors/", HandleErrorsPage)
	mux.HandleFunc("/login", HandleLogin)
	mux.HandleFunc("/login/", HandleLogin)
	mux.HandleFunc("/assets/", HandleAssets)
	mux.HandleFunc("/u/", HandleProfilePage)

	mux.HandleFunc("/api/public/errors", HandlePublicErrors)
	mux.HandleFunc("/api/public/game-names", HandlePublicGameNames)
	mux.HandleFunc("/api/public/bans", HandlePublicBans)
	mux.HandleFunc("/api/public/rooms", HandlePublicRooms)
	mux.HandleFunc("/api/public/users", HandlePublicUsers)
	mux.HandleFunc("/api/public/profiles/", HandlePublicProfile)
	mux.HandleFunc("/api/public/avatars/", HandlePublicAvatar)
	mux.HandleFunc("/api/public/profile-links", HandlePublicProfileLinks)
	mux.HandleFunc("/api/panel/session", HandlePanelSession)
	mux.HandleFunc("/api/panel/setup", HandlePanelSetup)
	mux.HandleFunc("/api/panel/login", HandlePanelLogin)
	mux.HandleFunc("/api/panel/register", HandlePanelRegister)
	mux.HandleFunc("/api/panel/logout", HandlePanelLogout)
	mux.HandleFunc("/api/panel/accounts", HandlePanelAccounts)
	mux.HandleFunc("/api/panel/users", HandlePanelUsers)
	mux.HandleFunc("/api/panel/bans", HandlePanelBans)
	mux.HandleFunc("/api/panel/rooms", HandlePanelRooms)
	mux.HandleFunc("/api/panel/matches", HandlePanelMatches)
	mux.HandleFunc("/api/panel/logs", HandlePanelLogs)
	mux.HandleFunc("/api/panel/events", HandlePanelEvents)
	mux.HandleFunc("/api/panel/link/start", HandlePanelProfileLinkStart)
	mux.HandleFunc("/api/panel/link/complete", HandlePanelProfileLinkComplete)
	mux.HandleFunc("/api/panel/link/unlink", HandlePanelProfileUnlink)
	mux.HandleFunc("/api/panel/console/me", HandlePanelConsoleSummary)
	mux.HandleFunc("/api/panel/console/primary", HandlePanelConsolePrimary)
	mux.HandleFunc("/api/panel/my/rooms", HandlePanelMyRooms)
	mux.HandleFunc("/api/panel/my/bans", HandlePanelMyBans)
	mux.HandleFunc("/api/panel/my/kick", HandlePanelMyRoomKick)
	mux.HandleFunc("/api/panel/my/report", HandlePanelMyRoomReport)
	mux.HandleFunc("/api/panel/my/open-host", HandlePanelMyOpenHost)
	mux.HandleFunc("/api/panel/my/profile", HandlePanelMyProfile)
	mux.HandleFunc("/api/panel/my/profile/avatar", HandlePanelMyProfileAvatar)
	mux.HandleFunc("/api/panel/profile-moderation", HandlePanelProfileModeration)
	mux.HandleFunc("/api/panel/reports", HandlePanelReports)
	mux.HandleFunc("/api/panel/reports/details", HandlePanelReportDetails)
	mux.HandleFunc("/api/panel/misc-rights", HandlePanelMiscRights)
	mux.HandleFunc("/api/panel/ban", HandlePanelBan)
	mux.HandleFunc("/api/panel/unban", HandlePanelUnban)
	mux.HandleFunc("/api/panel/name-filter", HandlePanelNameFilter)
	mux.HandleFunc("/api/panel/kick", HandlePanelKick)
	mux.HandleFunc("/api/panel/login-message", HandlePanelLoginMessage)
	mux.HandleFunc("/api/panel/join-room", HandlePanelJoinRoom)
	mux.HandleFunc("/api/panel/create-room", HandlePanelCreateRoom)
	mux.HandleFunc("/api/panel/delete-room", HandlePanelDeleteRoom)
	mux.HandleFunc("/api/panel/end-game", HandlePanelEndGame)
	mux.HandleFunc("/api/panel/mkw/top10", HandlePanelMKWTop10)
	mux.HandleFunc("/api/panel/mkw/search", HandlePanelMKWSearch)
	mux.HandleFunc("/api/panel/mkw/ghost", HandlePanelMKWGhostDownload)
	mux.HandleFunc("/api/panel/mkw/delete-ranking", HandlePanelMKWDeleteRanking)
	mux.HandleFunc("/api/panel/mkw/clear-profile", HandlePanelMKWClearProfile)
	mux.HandleFunc("/api/panel/disabled-games", HandlePanelDisabledGames)
	mux.HandleFunc("/api/panel/game-list", HandlePanelGameList)
	mux.HandleFunc("/api/panel/update", HandlePanelUpdate)
	mux.HandleFunc("/api/panel/server-settings", HandlePanelServerSettings)
	mux.HandleFunc("/api/panel/https-certificates", HandlePanelHTTPSCertificates)
	mux.HandleFunc("/api/panel/server-restart", HandlePanelServerRestart)
	mux.HandleFunc("/api/panel/server-console", HandlePanelServerConsole)
	mux.HandleFunc("/api/panel/docs", HandlePanelDocs)
	mux.HandleFunc("/api/panel/server-files", HandlePanelServerFiles)
	mux.HandleFunc("/api/panel/server-files/download", HandlePanelServerFileDownload)
	mux.HandleFunc("/api/panel/server-files/content", HandlePanelServerFileContent)
	mux.HandleFunc("/api/panel/server-files/upload", HandlePanelServerFileUpload)
	mux.HandleFunc("/api/panel/server-files/mkdir", HandlePanelServerFolderCreate)
	mux.HandleFunc("/api/panel/server-files/open", HandlePanelServerFolderOpen)

	mux.HandleFunc("/api/groups", HandleGroups)
	mux.HandleFunc("/api/stats", HandleStats)
	mux.HandleFunc("/api/ban", HandleBan)
	mux.HandleFunc("/api/unban", HandleUnban)
	mux.HandleFunc("/api/kick", HandleKick)
}
