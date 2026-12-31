package database

import (
	"context"
	"crypto/rand"
	"dwc-server-advanced/common"
	"encoding/hex"
	"net"
	"net/url"
	"os"
	"path/filepath"
	"reflect"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v4"
)

// These tests need a PostgreSQL server. They create a database of their own and
// delete it again:
//
//	DWC_TEST_DATABASE=postgres://postgres:password@127.0.0.1:5432 go test ./database
const testDatabaseVariable = "DWC_TEST_DATABASE"

func openTestDatabase(t *testing.T) *Connection {
	t.Helper()
	address := os.Getenv(testDatabaseVariable)
	if address == "" {
		t.Skip(testDatabaseVariable + " is not set")
	}
	parsed, err := url.Parse(address)
	if err != nil {
		t.Fatal(err)
	}
	password, _ := parsed.User.Password()

	random := make([]byte, 6)
	if _, err := rand.Read(random); err != nil {
		t.Fatal(err)
	}
	name := "dwc_test_" + hex.EncodeToString(random)

	ctx := context.Background()
	parsed.Path = "/postgres"
	admin, err := pgx.Connect(ctx, parsed.String())
	if err != nil {
		t.Fatal(err)
	}
	if _, err := admin.Exec(ctx, "CREATE DATABASE "+name); err != nil {
		t.Fatal(err)
	}

	config := common.DefaultConfig()
	config.Username = parsed.User.Username()
	config.Password = password
	config.DatabaseAddress = net.JoinHostPort(parsed.Hostname(), parsed.Port())
	config.DatabaseName = name

	// The database code reads the rest of its settings from config.yml
	dir := t.TempDir()
	previousDir, err := os.Getwd()
	if err != nil {
		t.Fatal(err)
	}
	schema, err := os.ReadFile(filepath.Join("..", "schema.sql"))
	if err != nil {
		t.Fatal(err)
	}
	if err := os.Chdir(dir); err != nil {
		t.Fatal(err)
	}
	common.ResetConfigForTest()
	if err := common.SaveConfig(config); err != nil {
		t.Fatal(err)
	}

	conn, err := TryConnect(config, 10*time.Second)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		conn.Close()
		if _, err := admin.Exec(ctx, "DROP DATABASE "+name+" WITH (FORCE)"); err != nil {
			t.Error("cannot delete the test database:", err)
		}
		_ = admin.Close(ctx)
		_ = os.Chdir(previousDir)
		common.ResetConfigForTest()
	})

	if err := conn.ApplySchema(string(schema)); err != nil {
		t.Fatal("schema.sql:", err)
	}
	return &conn
}

func updateTables(t *testing.T, c *Connection) {
	t.Helper()
	c.UpdateTables()
	if err := c.UpdatePanelTables(); err != nil {
		t.Fatal(err)
	}
}

func (c *Connection) mustExec(t *testing.T, query string, args ...any) {
	t.Helper()
	if _, err := c.pool.Exec(c.ctx, query, args...); err != nil {
		t.Fatalf("%s: %v", query, err)
	}
}

func login(t *testing.T, c *Connection, userID uint64, deviceID uint32, address string) (User, error) {
	t.Helper()
	return c.LoginUserToGPCM(userID, "RMCJabcd", 0, false, deviceID, address, "Mario", true, 1234, "Wii")
}

func mustLogin(t *testing.T, c *Connection, userID uint64, deviceID uint32, address string) User {
	t.Helper()
	user, err := login(t, c, userID, deviceID, address)
	if err != nil {
		t.Fatalf("login of user %d: %v", userID, err)
	}
	return user
}

func TestTablesCanBeUpdatedTwice(t *testing.T) {
	c := openTestDatabase(t)
	updateTables(t, c)
	updateTables(t, c)
}

func TestBanReachesOnlyTheBannedConsole(t *testing.T) {
	c := openTestDatabase(t)
	updateTables(t, c)

	const dolphinDefault = 0x0403ac68
	first := mustLogin(t, c, 1, dolphinDefault, "192.0.2.1")
	second := mustLogin(t, c, 2, dolphinDefault, "192.0.2.2")
	console := mustLogin(t, c, 3, 0x11223344, "192.0.2.3")
	sameConsole := mustLogin(t, c, 4, 0x11223344, "192.0.2.4")

	expires := time.Now().UTC().Add(time.Hour)
	if !c.BanUserUntilWithName(first.ProfileId, true, &expires, "reason", "hidden", "mod", "Mario") {
		t.Fatal("ban failed")
	}
	if !c.BanUserUntilWithName(console.ProfileId, true, nil, "reason", "hidden", "mod", "Mario") {
		t.Fatal("ban failed")
	}

	if _, err := login(t, c, 1, dolphinDefault, "192.0.2.1"); err != ErrProfileBanned {
		t.Errorf("banned player: %v", err)
	}
	if _, err := login(t, c, 2, dolphinDefault, "192.0.2.2"); err != nil {
		t.Errorf("another player with the shared Dolphin key: %v", err)
	}
	if _, err := login(t, c, 4, 0x11223344, "192.0.2.4"); err != ErrProfileBanned {
		t.Errorf("second profile of the banned console: %v", err)
	}
	_, _ = second, sameConsole

	bans, err := c.ListBans(true)
	if err != nil || len(bans) != 2 {
		t.Fatalf("bans = %v, %v", bans, err)
	}

	// A ban must end at its end, whatever the time zone of the database is
	c.mustExec(t, `UPDATE public.users SET ban_expires = (now() AT TIME ZONE 'UTC') - interval '1 minute' WHERE ban_expires IS NOT NULL`)
	c.mustExec(t, `UPDATE public.consoles SET ban_expires = (now() AT TIME ZONE 'UTC') - interval '1 minute' WHERE ban_expires IS NOT NULL`)
	if _, err := login(t, c, 1, dolphinDefault, "192.0.2.1"); err != nil {
		t.Errorf("player whose ban has ended: %v", err)
	}

	if !c.UnbanUser(console.ProfileId) {
		t.Fatal("unban failed")
	}
	if _, err := login(t, c, 3, 0x11223344, "192.0.2.3"); err != nil {
		t.Errorf("unbanned player: %v", err)
	}
}

func TestRepeatedBanLeavesNoActiveEntry(t *testing.T) {
	c := openTestDatabase(t)
	updateTables(t, c)

	player := mustLogin(t, c, 1, 0x11223344, "192.0.2.1")
	sameConsole := mustLogin(t, c, 2, 0x11223344, "192.0.2.2")
	other := mustLogin(t, c, 3, 0x55667788, "192.0.2.3")
	statuses := func(step string, want ...string) {
		t.Helper()
		bans, err := c.ListBans(true)
		if err != nil {
			t.Fatal(err)
		}
		got := map[string]int{}
		for _, ban := range bans {
			got[ban.Status]++
		}
		expected := map[string]int{}
		for _, status := range want {
			expected[status]++
		}
		if !reflect.DeepEqual(got, expected) {
			t.Errorf("%s: bans = %v, expected %v", step, got, expected)
		}
	}
	ban := func(user User) {
		t.Helper()
		if !c.BanUserUntilWithName(user.ProfileId, true, nil, "reason", "", "mod", "Mario") {
			t.Fatal("ban failed")
		}
	}

	ban(other)
	ban(player)
	ban(sameConsole)
	statuses("second ban", "active", "active", "expired")

	// A restart must not add an entry for the other profiles of the console
	updateTables(t, c)
	statuses("restart", "active", "active", "expired")

	if !c.UnbanUser(player.ProfileId) {
		t.Fatal("unban failed")
	}
	statuses("unban", "active", "revoked", "expired")

	// Entries older versions left running are ended at the start
	c.mustExec(t, `UPDATE public.panel_ban_history SET expires = NULL WHERE expires IS NOT NULL`)
	c.mustExec(t, `
		INSERT INTO public.panel_ban_history (profile_id, moderator, reason, issued)
		SELECT $1, 'mod', 'reason', issued FROM public.panel_ban_history WHERE revoked IS NOT NULL
	`, int64(player.ProfileId))
	statuses("older version", "active", "active", "active", "revoked")
	updateTables(t, c)
	statuses("update", "active", "revoked", "revoked", "expired")

	config := common.GetConfig()
	config.KeepRevokedBans = false
	if err := common.SaveConfig(config); err != nil {
		t.Fatal(err)
	}
	ban(other)
	if !c.UnbanUser(other.ProfileId) {
		t.Fatal("unban failed")
	}
	statuses("unban without history", "expired", "revoked", "revoked", "expired")
}

func TestSessionTimeZone(t *testing.T) {
	c := openTestDatabase(t)
	var zone string
	if err := c.pool.QueryRow(c.ctx, `SELECT current_setting('timezone')`).Scan(&zone); err != nil {
		t.Fatal(err)
	}
	if !strings.EqualFold(zone, "UTC") {
		t.Errorf("time zone = %q", zone)
	}
}

func TestOpenHostIsAvailableToEveryone(t *testing.T) {
	c := openTestDatabase(t)
	updateTables(t, c)

	user := mustLogin(t, c, 1, 0x11223344, "192.0.2.1")
	rights, found, err := c.GetMiscRights(user.ProfileId)
	if err != nil || !found || !rights.OpenHost {
		t.Errorf("new player: %+v, %v, %v", rights, found, err)
	}

	for _, role := range []string{"player", "moderator", "owner"} {
		created, err := c.CreatePanelAccount("account "+role, []byte("hash"), role)
		if err != nil {
			t.Fatal(err)
		}
		account, _, err := c.GetPanelAccountByID(created.ID)
		if err != nil || !account.Rights.OpenHost {
			t.Errorf("new %s account has no Open Host right (%v)", role, err)
		}
	}

	// Accounts from before the default changed get the right once...
	c.mustExec(t, `UPDATE public.panel_accounts SET right_open_host = false`)
	c.mustExec(t, `DELETE FROM public.panel_settings WHERE key = $1`, migrationOpenHostDefault)
	updateTables(t, c)
	account, _, _, err := c.GetPanelAccountByUsername("ACCOUNT PLAYER")
	if err != nil || !account.Rights.OpenHost {
		t.Errorf("existing account did not get the right (%v)", err)
	}

	// ...and a right the owner takes away later stays away.
	c.mustExec(t, `UPDATE public.panel_accounts SET right_open_host = false`)
	updateTables(t, c)
	account, _, _, err = c.GetPanelAccountByUsername("account player")
	if err != nil || account.Rights.OpenHost {
		t.Errorf("a revoked right came back (%v)", err)
	}
}

func TestUpdateKeepsTheLogsOfModerators(t *testing.T) {
	c := openTestDatabase(t)
	updateTables(t, c)

	created, err := c.CreatePanelAccount("mod", []byte("hash"), "moderator")
	if err != nil {
		t.Fatal(err)
	}
	logTypes := func() []string {
		t.Helper()
		account, _, err := c.GetPanelAccountByID(created.ID)
		if err != nil {
			t.Fatal(err)
		}
		return account.Rights.LogTypes
	}

	// Older versions showed every entry to a moderator without any type picked...
	c.mustExec(t, `UPDATE public.panel_accounts SET can_view_logs = true, log_types = ''`)
	c.mustExec(t, `DELETE FROM public.panel_settings WHERE key = $1`, migrationLogTypes)
	updateTables(t, c)
	if got := logTypes(); len(got) != len(PanelLogTypes) {
		t.Errorf("after the update the moderator sees %v, want every type", got)
	}

	// ...and types the owner takes away later stay away.
	c.mustExec(t, `UPDATE public.panel_accounts SET log_types = ''`)
	updateTables(t, c)
	if got := logTypes(); len(got) != 0 {
		t.Errorf("types came back: %v", got)
	}
}

func TestSharedConsolesAreSplit(t *testing.T) {
	c := openTestDatabase(t)
	updateTables(t, c)

	const dolphinDefault = 0x0403ac68
	owner := mustLogin(t, c, 1, dolphinDefault, "192.0.2.1")
	stranger := mustLogin(t, c, 2, dolphinDefault, "192.0.2.2")
	account, err := c.CreatePanelAccount("player", []byte("hash"), "player")
	if err != nil {
		t.Fatal(err)
	}

	// The state older versions left behind: one console for both players
	var shared int
	if err := c.pool.QueryRow(c.ctx, `
		INSERT INTO public.consoles (ng_device_id, account_id, primary_profile_id, linked_at)
		VALUES ($1, $2, $3, now()) RETURNING id
	`, int64(dolphinDefault), account.ID, int64(owner.ProfileId)).Scan(&shared); err != nil {
		t.Fatal(err)
	}
	c.mustExec(t, `UPDATE public.users SET console_id = $1`, shared)
	c.mustExec(t, `DELETE FROM public.consoles WHERE id <> $1`, shared)
	c.mustExec(t, `UPDATE public.panel_accounts SET console_id = $1, profile_id = $2 WHERE id = $3`, shared, int64(owner.ProfileId), account.ID)
	c.mustExec(t, `DELETE FROM public.panel_settings WHERE key = $1`, migrationSharedConsoles)
	updateTables(t, c)

	ids, err := c.ListPanelAccountProfileIDs(account.ID)
	if err != nil {
		t.Fatal(err)
	}
	if len(ids) != 1 || ids[0] != owner.ProfileId {
		t.Errorf("linked profiles = %v, want only %d and not %d", ids, owner.ProfileId, stranger.ProfileId)
	}

	mustLogin(t, c, 1, dolphinDefault, "192.0.2.1")
	mustLogin(t, c, 2, dolphinDefault, "192.0.2.2")
	first, _ := c.ResolveConsoleForProfile(owner.ProfileId)
	second, _ := c.ResolveConsoleForProfile(stranger.ProfileId)
	if first == 0 || second == 0 || first == second {
		t.Errorf("consoles = %d and %d", first, second)
	}
}

func TestStaffProfile(t *testing.T) {
	c := openTestDatabase(t)
	updateTables(t, c)

	for i, role := range []string{"player", "moderator"} {
		user := mustLogin(t, c, uint64(i+1), uint32(0x100+i), "192.0.2."+strconv.Itoa(i+1))
		if staff, err := c.IsStaffProfile(user.ProfileId); err != nil || staff {
			t.Errorf("unlinked profile: %v, %v", staff, err)
		}
		account, err := c.CreatePanelAccount(role, []byte("hash"), role)
		if err != nil {
			t.Fatal(err)
		}
		console, err := c.ResolveConsoleForProfile(user.ProfileId)
		if err != nil {
			t.Fatal(err)
		}
		if _, ok, err := c.LinkPanelAccountConsole(account.ID, console, user.ProfileId); err != nil || !ok {
			t.Fatal(ok, err)
		}
		if staff, err := c.IsStaffProfile(user.ProfileId); err != nil || staff != (role == "moderator") {
			t.Errorf("profile of a %s: %v, %v", role, staff, err)
		}
	}
}

func TestEventLogCategories(t *testing.T) {
	c := openTestDatabase(t)
	updateTables(t, c)

	if _, err := c.InsertEvent("profile_login_rejected", map[string]any{"reason": "The player is banned", "ip_address": "192.0.2.1"}); err != nil {
		t.Fatal(err)
	}
	// One busy category must not push the others out of the log
	c.mustExec(t, `
		INSERT INTO public.events (event_type, event_data, event_time)
		SELECT 'group_joined', '{"group_name":"ABC","profile_id":1}', (now() AT TIME ZONE 'UTC') + n * interval '1 millisecond'
		FROM generate_series(1, 5000) n
	`)
	if _, err := c.InsertEvent("natneg_failed", map[string]any{"group_name": "ABC", "reason": "Timed out"}); err != nil {
		t.Fatal(err)
	}

	logs, err := c.ListPanelEventLogs(time.Time{}, time.Time{}, true, 500)
	if err != nil {
		t.Fatal(err)
	}
	found := map[string]int{}
	for _, entry := range logs {
		found[entry.Type]++
	}
	if found["security"] != 1 || found["network"] != 1 || found["match"] == 0 {
		t.Errorf("entries per category = %v", found)
	}
	if len(logs) > 500+2*200 {
		t.Errorf("%d entries for a limit of 500", len(logs))
	}
}

func TestEventLogNamesPlayers(t *testing.T) {
	c := openTestDatabase(t)
	updateTables(t, c)

	c.mustExec(t, `
		INSERT INTO public.users (profile_id, user_id, gsbrcd, password, ng_device_id, email, unique_nick, last_ingamesn)
		VALUES (1000000001, 1, 'RMCP1234567', '', '{1}', '', '', 'Mario')
	`)
	if _, err := c.InsertEvent("mkw_invalid_ghost_upload", map[string]any{"profile_id": 1000000001}); err != nil {
		t.Fatal(err)
	}
	if _, err := c.InsertEvent("mkw_invalid_ghost_upload", map[string]any{"profile_id": 1000000002}); err != nil {
		t.Fatal(err)
	}

	logs, err := c.ListPanelEventLogs(time.Time{}, time.Time{}, true, 500)
	if err != nil || len(logs) != 2 {
		t.Fatal(logs, err)
	}
	for _, entry := range logs {
		known := entry.TargetPID == 1000000001
		if known != (entry.TargetName == "Mario") || known != (entry.TargetFC != "") {
			t.Errorf("entry = %+v", entry)
		}
	}
}

func TestReportSummaryShowsTheLatestReason(t *testing.T) {
	db := openTestDatabase(t)
	for i, reason := range []string{"Slow connection", "Finishes every race in 40 seconds."} {
		if err := db.RecordRoomReport("A7KD", "mariokartwii", "anybody", uint32(1000+i), "Reporter", "", "user", 2000, "Speedy", "", reason); err != nil {
			t.Fatal(err)
		}
	}
	reports, err := db.ListRoomReportSummaries()
	if err != nil {
		t.Fatal(err)
	}
	if len(reports) != 1 {
		t.Fatalf("got %d reported players, want 1", len(reports))
	}
	if got := reports[0]; got.ReportCount != 2 || got.LastReason != "Finishes every race in 40 seconds." {
		t.Errorf("got %d reports, latest %q", got.ReportCount, got.LastReason)
	}
}

func TestSettingRoundTrip(t *testing.T) {
	c := openTestDatabase(t)
	updateTables(t, c)

	filter := common.DefaultNameFilter()
	filter.Words = append(filter.Words, common.NameFilterWord{Word: "bad", WholeWord: true})
	if err := c.SetSetting("name_filter", filter); err != nil {
		t.Fatal(err)
	}
	loaded := common.NameFilter{}
	if found, err := c.GetSetting("name_filter", &loaded); err != nil || !found {
		t.Fatal(found, err)
	}
	if len(loaded.Words) != 1 || loaded.Words[0] != filter.Words[0] || loaded.Duration != filter.Duration {
		t.Errorf("loaded %+v", loaded)
	}
}
