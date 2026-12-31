package database

import (
	"dwc-server-advanced/common"
	"dwc-server-advanced/logging"

	"github.com/jackc/pgx/v4"
)

// UpdateTables brings the tables of an older version up to date. Run it before
// anything else uses the database, and never twice at the same time.
func (c *Connection) UpdateTables() {
	update := func(name, query string) {
		if _, err := c.pool.Exec(c.ctx, query); err != nil {
			logging.Error("DATABASE", "Failed to update", name+":", err)
		}
	}

	update("users", `
	ALTER TABLE ONLY public.users
		ADD IF NOT EXISTS last_ip_address character varying DEFAULT ''::character varying,
		ADD IF NOT EXISTS last_ingamesn character varying DEFAULT ''::character varying,
		ADD IF NOT EXISTS has_ban boolean DEFAULT false,
		ADD IF NOT EXISTS ban_issued timestamp without time zone,
		ADD IF NOT EXISTS ban_expires timestamp without time zone,
		ADD IF NOT EXISTS ban_revoked timestamp without time zone,
		ADD IF NOT EXISTS ban_reason character varying,
		ADD IF NOT EXISTS ban_reason_hidden character varying,
		ADD IF NOT EXISTS ban_moderator character varying,
		ADD IF NOT EXISTS ban_tos boolean,
		ADD IF NOT EXISTS open_host boolean DEFAULT true,
		ADD IF NOT EXISTS open_host_mode character varying DEFAULT 'disabled',
		ADD IF NOT EXISTS open_host_list bigint[] DEFAULT ARRAY[]::bigint[],
		ADD IF NOT EXISTS open_host_list_display text[] DEFAULT ARRAY[]::text[],
		ADD IF NOT EXISTS right_open_host boolean DEFAULT true,
		ADD IF NOT EXISTS allow_default_keys boolean DEFAULT false;
	`)

	// Backfill open_host_mode from legacy open_host bool. Guarded by NULL so
	// the rewrite runs once; subsequent edits to open_host_mode persist.
	update("Open Host mode", `
	UPDATE public.users
	SET open_host_mode = CASE WHEN open_host THEN 'blacklist' ELSE 'disabled' END
	WHERE open_host_mode IS NULL OR open_host_mode = '';
	`)

	// Default mode flipped from blacklist to disabled. Idempotent: only
	// changes the column default when it still says 'blacklist'.
	update("Open Host mode default", `
	DO $openhostmode$
	BEGIN
		IF (SELECT column_default FROM information_schema.columns
			WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'open_host_mode') = '''blacklist''::character varying' THEN
			ALTER TABLE public.users ALTER COLUMN open_host_mode SET DEFAULT 'disabled';
		END IF;
	END
	$openhostmode$;
	`)

	// open_host became a default-on right; flip the column default and
	// backfill rows that still carry the legacy default-false. Guarded by
	// the current column_default so this only runs once.
	update("Open Host default", `
	DO $openhost$
	BEGIN
		IF (SELECT column_default FROM information_schema.columns
			WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'open_host') = 'false' THEN
			ALTER TABLE public.users ALTER COLUMN open_host SET DEFAULT true;
			UPDATE public.users SET open_host = true WHERE open_host = false;
		END IF;
	END
	$openhost$;
	`)

	update("device IDs", `
	DO $$ 
	BEGIN
		IF (SELECT data_type FROM information_schema.columns
			WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'ng_device_id') != 'ARRAY' THEN
			ALTER TABLE public.users
				ALTER COLUMN ng_device_id TYPE bigint[] using array[ng_device_id];
		END IF;
	END $$;
	`)

	update("Mario Kart Wii ghosts", `
	ALTER TABLE ONLY public.mario_kart_wii_sake
		ADD IF NOT EXISTS id serial PRIMARY KEY,
		ADD IF NOT EXISTS upload_time timestamp without time zone;
	`)
}

// Settings keys that mark a one-time migration as done.
const (
	migrationOpenHostDefault = "migration_open_host_default"
	migrationSharedConsoles  = "migration_shared_consoles"
	migrationLogTypes        = "migration_log_types"
)

// migrateOnce runs a migration in a transaction unless its marker is set.
func (c *Connection) migrateOnce(marker string, migrate func(tx pgx.Tx) error) error {
	tx, err := c.pool.Begin(c.ctx)
	if err != nil {
		return err
	}
	defer func() {
		_ = tx.Rollback(c.ctx)
	}()

	result, err := tx.Exec(c.ctx, `
		INSERT INTO public.panel_settings (key, value)
		VALUES ($1, 'true')
		ON CONFLICT (key) DO NOTHING
	`, marker)
	if err != nil {
		return err
	}
	if result.RowsAffected() == 0 {
		return nil
	}
	if err := migrate(tx); err != nil {
		return err
	}
	return tx.Commit(c.ctx)
}

// splitSharedConsoles separates players that were stored as one console because
// they use the same shared device ID, see ensureConsoleForDevices. An account
// linked to such a console keeps the profile it proved to own and loses the
// ones of other players. Existing bans stay as they are.
func (c *Connection) splitSharedConsoles() error {
	return c.migrateOnce(migrationSharedConsoles, func(tx pgx.Tx) error {
		// The profile a linked account proved to own moves to its own console.
		if _, err := tx.Exec(c.ctx, `
			INSERT INTO public.consoles
				(ng_device_id, account_id, primary_profile_id, console_type, console_friend_code, display_name, linked_at, last_login_at)
			SELECT $2 + c.primary_profile_id, c.account_id, c.primary_profile_id, c.console_type, c.console_friend_code,
			       c.display_name, c.linked_at, c.last_login_at
			FROM public.consoles c
			JOIN public.users u ON u.profile_id = c.primary_profile_id
			WHERE c.ng_device_id = ANY($1::bigint[])
			  AND c.account_id IS NOT NULL
			ON CONFLICT (ng_device_id) DO NOTHING
		`, common.SharedDeviceIDs, sharedConsoleBase); err != nil {
			return err
		}
		if _, err := tx.Exec(c.ctx, `
			UPDATE public.panel_accounts a
			SET console_id = own.id,
			    profile_id = own.primary_profile_id
			FROM public.consoles shared
			JOIN public.consoles own ON own.ng_device_id = $2 + shared.primary_profile_id
			WHERE a.console_id = shared.id
			  AND shared.ng_device_id = ANY($1::bigint[])
		`, common.SharedDeviceIDs, sharedConsoleBase); err != nil {
			return err
		}

		// Everybody else gets a console on the next login.
		players, err := tx.Exec(c.ctx, `
			UPDATE public.users u
			SET console_id = own.id
			FROM public.consoles shared
			LEFT JOIN public.consoles own ON own.ng_device_id = $2 + shared.primary_profile_id
			WHERE u.console_id = shared.id
			  AND shared.ng_device_id = ANY($1::bigint[])
			  AND own.primary_profile_id = u.profile_id
		`, common.SharedDeviceIDs, sharedConsoleBase)
		if err != nil {
			return err
		}
		others, err := tx.Exec(c.ctx, `
			UPDATE public.users u
			SET console_id = NULL
			FROM public.consoles shared
			WHERE u.console_id = shared.id
			  AND shared.ng_device_id = ANY($1::bigint[])
		`, common.SharedDeviceIDs)
		if err != nil {
			return err
		}

		for _, query := range []string{
			`UPDATE public.panel_ban_history h
			SET console_id = NULL, ng_device_id = NULL
			FROM public.consoles shared
			WHERE h.console_id = shared.id AND shared.ng_device_id = ANY($1::bigint[])`,
			`UPDATE public.panel_accounts a
			SET console_id = NULL
			FROM public.consoles shared
			WHERE a.console_id = shared.id AND shared.ng_device_id = ANY($1::bigint[])`,
			`DELETE FROM public.consoles WHERE ng_device_id = ANY($1::bigint[])`,
		} {
			if _, err := tx.Exec(c.ctx, query, common.SharedDeviceIDs); err != nil {
				return err
			}
		}

		if total := players.RowsAffected() + others.RowsAffected(); total > 0 {
			logging.Notice("DATABASE", "Separated", total, "players that share a device ID, such as the default Dolphin keys")
		}
		return nil
	})
}

// repairBanHistory adds bans that are missing from the history, and ends the
// entries older versions left running: a ban replaced by a newer one stayed
// active, even after the player was unbanned.
func (c *Connection) repairBanHistory() error {
	_, err := c.pool.Exec(c.ctx, `
		INSERT INTO public.panel_ban_history (
			profile_id, gsbrcd, ingame_name, reason, reason_hidden, moderator, tos, issued, expires, revoked
		)
		SELECT u.profile_id,
		       COALESCE(u.gsbrcd, ''),
		       COALESCE(u.last_ingamesn, ''),
		       u.ban_reason,
		       u.ban_reason_hidden,
		       u.ban_moderator,
		       u.ban_tos,
		       u.ban_issued,
		       u.ban_expires,
		       u.ban_revoked
		FROM public.users u
		WHERE u.ban_issued IS NOT NULL
		  AND (
		       (u.has_ban = true AND (u.ban_expires IS NULL OR u.ban_expires > CURRENT_TIMESTAMP - INTERVAL '1 month'))
		    OR (u.has_ban = false AND u.ban_revoked IS NOT NULL AND u.ban_revoked > CURRENT_TIMESTAMP - INTERVAL '1 month')
		  )
		  AND NOT EXISTS (
		    SELECT 1
		    FROM public.panel_ban_history h
		    WHERE h.issued = u.ban_issued
		      AND (h.profile_id = u.profile_id OR h.console_id = u.console_id)
		  );

		-- The other profiles of a banned console used to get an entry of their
		-- own: it ends together with the ban of the console.
		UPDATE public.panel_ban_history h
		SET expires = ban.expires,
		    revoked = ban.revoked
		FROM public.users u, public.panel_ban_history ban
		WHERE u.profile_id = h.profile_id
		  AND h.console_id IS NULL
		  AND h.revoked IS NULL
		  AND ban.console_id = u.console_id
		  AND ban.issued = h.issued
		  AND (ban.revoked IS NOT NULL OR ban.expires IS DISTINCT FROM h.expires);

		UPDATE public.panel_ban_history h
		SET expires = newer.issued
		FROM (
			SELECT older.id, MIN(later.issued) AS issued
			FROM public.panel_ban_history older
			JOIN public.panel_ban_history later
			  ON later.issued > older.issued
			 AND (later.console_id = older.console_id
			      OR (older.console_id IS NULL AND later.profile_id = older.profile_id))
			WHERE older.revoked IS NULL
			GROUP BY older.id
		) newer
		WHERE h.id = newer.id
		  AND (h.expires IS NULL OR h.expires > newer.issued);
	`)
	return err
}

// grantLogTypes gives every log type to the moderators who have none picked.
// Older versions showed them the whole activity log, so an update must not take
// it away. It runs once: afterwards the owner can leave them without any.
func (c *Connection) grantLogTypes() error {
	return c.migrateOnce(migrationLogTypes, func(tx pgx.Tx) error {
		_, err := tx.Exec(c.ctx, `
			UPDATE public.panel_accounts
			SET log_types = $1
			WHERE role IN ('owner', 'moderator')
			  AND can_view_logs = true
			  AND COALESCE(log_types, '') = ''
		`, encodeLogTypes(PanelLogTypes))
		return err
	})
}

// grantOpenHostByDefault gives the Open Host right to every existing account
// and to the players linked to one. Player accounts used to be created without
// it, which also took it away from their linked profiles. The marker makes this
// run once, so the right can still be taken away from somebody afterwards.
func (c *Connection) grantOpenHostByDefault() error {
	return c.migrateOnce(migrationOpenHostDefault, func(tx pgx.Tx) error {
		accounts, err := tx.Exec(c.ctx, `UPDATE public.panel_accounts SET right_open_host = true WHERE right_open_host = false`)
		if err != nil {
			return err
		}
		players, err := tx.Exec(c.ctx, `
			UPDATE public.users u
			SET right_open_host = true
			WHERE u.right_open_host = false
			  AND (
			       EXISTS (SELECT 1 FROM public.consoles c WHERE c.id = u.console_id AND c.account_id IS NOT NULL)
			    OR EXISTS (SELECT 1 FROM public.panel_accounts a WHERE a.profile_id = u.profile_id)
			  )
		`)
		if err != nil {
			return err
		}

		if total := accounts.RowsAffected() + players.RowsAffected(); total > 0 {
			logging.Notice("DATABASE", "Open Host is now available to everyone:", accounts.RowsAffected(), "accounts and", players.RowsAffected(), "players updated")
		}
		return nil
	})
}
