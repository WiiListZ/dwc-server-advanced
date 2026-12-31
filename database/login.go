package database

import (
	"dwc-server-advanced/common"
	"dwc-server-advanced/logging"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v4"
	"github.com/logrusorgru/aurora/v3"
)

const (
	// SearchUserBan finds a ban by profile, device or IP address. $1 are the
	// device IDs of the player and $6 the ones shared by many players, which
	// must not spread the ban of one player to everybody else.
	SearchUserBan = `
	WITH known_ng_device_ids AS (
		WITH RECURSIVE device_tree AS (
			SELECT device.id AS device_id
			FROM users
			CROSS JOIN LATERAL unnest(ng_device_id) AS device(id)
			WHERE allow_default_keys = FALSE AND ng_device_id && $1
			  AND device.id <> ALL($6::bigint[])
			UNION
			SELECT device.id
			FROM device_tree dt
			JOIN users ON allow_default_keys = FALSE AND ng_device_id && array[dt.device_id]
			CROSS JOIN LATERAL unnest(ng_device_id) AS device(id)
			WHERE device.id <> ALL($6::bigint[])
		) SELECT array_agg(DISTINCT device_id) FROM device_tree
	) SELECT has_ban, COALESCE(ban_tos, false), ng_device_id, COALESCE(ban_reason, '')
	FROM users
	WHERE has_ban = true
	  AND (profile_id = $2
	  	OR (allow_default_keys = FALSE AND ng_device_id && (SELECT * FROM known_ng_device_ids))
	  	OR last_ip_address = $3
		OR ($4 != '' AND last_ip_address = $4))
	  AND (ban_expires IS NULL OR ban_expires > $5)
	ORDER BY COALESCE(ban_tos, false) DESC LIMIT 1`
)

var (
	ErrDeviceIDMismatch   = errors.New("NG device ID mismatch")
	ErrProhibitedDeviceID = errors.New("used prohibited NG device ID in request")
	ErrProfileBanned      = errors.New("profile is banned")
)

// mayAddDeviceID reports whether a profile may be used from a device it was
// never used on. mode is the allowMultipleDeviceIDs setting.
func mayAddDeviceID(mode string, sameIPAddress bool) bool {
	switch mode {
	case common.DeviceIDModeAlways:
		return true
	case common.DeviceIDModeSameIPAddress:
		return sameIPAddress
	default:
		return false
	}
}

// LoginUserToGPCM logs a player in and creates the profile on the first login.
// When the login is refused the returned user holds what is known about them.
func (c *Connection) LoginUserToGPCM(userId uint64, gsbrcd string, profileId uint32, defaultKey bool, ngDeviceId uint32, ipAddress string, ingamesn string, deviceAuth bool, consoleFriendCode uint64, consoleType string) (User, error) {
	var exists bool
	err := c.pool.QueryRow(c.ctx, DoesUserExist, userId, gsbrcd).Scan(&exists)
	if err != nil {
		return User{}, err
	}

	user := User{
		UserId:   userId,
		GsbrCode: gsbrcd,
	}

	var lastIPAddress *string

	if !exists {
		user.ProfileId = profileId
		user.NgDeviceId = []uint32{ngDeviceId}
		if ngDeviceId == 0 {
			user.NgDeviceId = []uint32{}
		}
		user.UniqueNick = common.Base32Encode(userId) + gsbrcd
		user.Email = user.UniqueNick + "@nds"
		user.OpenHost = false
		user.OpenHostMode = OpenHostModeDisabled
		user.RightOpenHost = true

		// Create the GPCM account
		err := c.CreateUser(&user)
		if err != nil {
			logging.Error("DATABASE", "Error creating user:", aurora.Cyan(userId), aurora.Cyan(gsbrcd), aurora.Cyan(user.ProfileId), "\nerror:", err.Error())
			return User{}, err
		}

		logging.Notice("DATABASE", "Created new GPCM user:", aurora.Cyan(userId), aurora.Cyan(gsbrcd), aurora.Cyan(user.ProfileId))
		user.Created = true
	} else {
		var firstName *string
		var lastName *string
		var allowDefaultKeys bool

		err := c.pool.QueryRow(c.ctx, GetUserProfileID, userId, gsbrcd).Scan(&user.ProfileId, &user.NgDeviceId, &user.Email, &user.UniqueNick, &firstName, &lastName, &user.OpenHost, &user.OpenHostMode, &user.OpenHostList, &user.RightOpenHost, &lastIPAddress, &allowDefaultKeys)
		if err != nil {
			return User{}, err
		}

		user.OpenHostMode = NormalizeOpenHostMode(user.OpenHostMode)

		if defaultKey && !allowDefaultKeys && !common.GetConfig().AllowDefaultDolphinKeys {
			return user, ErrProhibitedDeviceID
		}

		if firstName != nil {
			user.FirstName = *firstName
		}

		if lastName != nil {
			user.LastName = *lastName
		}

		validDeviceId := false
		deviceIdList := ""
		for index, id := range user.NgDeviceId {
			if id == ngDeviceId {
				validDeviceId = true
			}

			if !validDeviceId && id == 0 {
				// Replace the 0 with the actual device ID
				user.NgDeviceId[index] = ngDeviceId
				_, err = c.pool.Exec(c.ctx, UpdateUserNGDeviceID, user.ProfileId, user.NgDeviceId)
				validDeviceId = true
			}

			deviceIdList += aurora.Cyan(fmt.Sprintf("%08x", id)).String() + ", "
		}

		if !validDeviceId && ngDeviceId != 0 {
			if len(user.NgDeviceId) > 0 {
				sameIPAddress := lastIPAddress != nil && ipAddress == *lastIPAddress
				if !mayAddDeviceID(common.GetConfig().AllowMultipleDeviceIDs, sameIPAddress) {
					logging.Error("DATABASE", "NG device ID mismatch for profile", aurora.Cyan(user.ProfileId), "- expected one of {", deviceIdList[:len(deviceIdList)-2], "} but got", aurora.Cyan(fmt.Sprintf("%08x", ngDeviceId)))
					return user, ErrDeviceIDMismatch
				}

				logging.Warn("DATABASE", "Adding NG device ID", aurora.Cyan(fmt.Sprintf("%08x", ngDeviceId)), "to profile", aurora.Cyan(user.ProfileId))
			}

			user.NgDeviceId = append(user.NgDeviceId, ngDeviceId)
			_, err = c.pool.Exec(c.ctx, UpdateUserNGDeviceID, user.ProfileId, user.NgDeviceId)
		} else if deviceAuth && !validDeviceId && ngDeviceId == 0 {
			if len(user.NgDeviceId) > 0 && !common.GetConfig().AllowConnectWithoutDeviceID {
				logging.Error("DATABASE", "NG device ID not provided for profile", aurora.Cyan(user.ProfileId), "- expected one of {", deviceIdList[:len(deviceIdList)-2], "} but got", aurora.Cyan("00000000"))
				return user, ErrDeviceIDMismatch
			}
		}

		if err != nil {
			return User{}, err
		}

		if profileId != 0 && user.ProfileId != profileId {
			err := c.UpdateProfileID(&user, profileId)
			if err != nil {
				logging.Warn("DATABASE", "Could not update", aurora.Cyan(userId), aurora.Cyan(gsbrcd), "profile ID from", aurora.Cyan(user.ProfileId), "to", aurora.Cyan(profileId))
			} else {
				logging.Notice("DATABASE", "Updated GPCM user profile ID:", aurora.Cyan(userId), aurora.Cyan(gsbrcd), aurora.Cyan(user.ProfileId))
			}
		}

		logging.Notice("DATABASE", "Log in GPCM user:", aurora.Cyan(userId), aurora.Cyan(user.GsbrCode), "-", aurora.Cyan(user.ProfileId))
	}

	// This should be set if the user already knows its own profile ID
	if profileId != 0 && user.LastName == "" {
		c.UpdateProfile(&user, map[string]string{
			"lastname": "000000000" + gsbrcd,
		})
	}

	// Update the user's last IP address and ingamesn
	if deviceAuth {
		_, err = c.pool.Exec(c.ctx, UpdateUserLastIPAddress, user.ProfileId, ipAddress, ingamesn)
		if err != nil {
			return User{}, err
		}
	}

	emptyString := ""
	if lastIPAddress == nil {
		lastIPAddress = &emptyString
	}

	// Attach this user to its console row (best effort) so panel features can
	// reason about console-level bans + linking.
	if consoleID, err := c.ensureConsoleForDevices(user.ProfileId, user.NgDeviceId); err != nil {
		logging.Warn("DATABASE", "Failed to ensure console row:", err.Error())
	} else if consoleID > 0 {
		_ = c.AttachUserToConsole(user.ProfileId, consoleID)
		_ = c.TouchConsoleLogin(consoleID, consoleType, consoleFriendCode)
	}

	// Find ban from device ID or IP address
	var banExists bool
	var fullBan bool // Otherwise the player is only kept out of public matches
	var bannedDeviceIdList []uint32
	var banReason string
	timeNow := time.Now().UTC()
	err = c.pool.QueryRow(c.ctx, SearchUserBan, uniqueDeviceIDs(user.NgDeviceId), user.ProfileId, ipAddress, *lastIPAddress, timeNow, common.SharedDeviceIDs).
		Scan(&banExists, &fullBan, &bannedDeviceIdList, &banReason)

	if err != nil {
		if err != pgx.ErrNoRows {
			return User{}, err
		}

		banExists = false
	}

	if banExists {
		// Find first device ID in common
		bannedDeviceId := uint32(0)
		for _, id := range bannedDeviceIdList {
			for _, id2 := range user.NgDeviceId {
				if id == id2 {
					bannedDeviceId = id
					break
				}
			}

			if bannedDeviceId != 0 {
				break
			}
		}

		if bannedDeviceId == 0 && len(bannedDeviceIdList) > 0 {
			bannedDeviceId = bannedDeviceIdList[len(bannedDeviceIdList)-1]
		}

		if fullBan {
			logging.Warn("DATABASE", "Profile", aurora.Cyan(user.ProfileId), "is banned")
			user.RestrictedDeviceId = bannedDeviceId
			user.BanReason = banReason
			return user, ErrProfileBanned
		}

		logging.Warn("DATABASE", "Profile", aurora.Cyan(user.ProfileId), "is restricted")
		user.Restricted = true
		user.RestrictedDeviceId = bannedDeviceId
		user.BanReason = banReason
	}

	return user, nil
}

func (c *Connection) LoginUserToGameStats(userId uint64, gsbrcd string) (User, error) {
	user := User{
		UserId:   userId,
		GsbrCode: gsbrcd,
	}

	var firstName *string
	var lastName *string
	var lastIPAddress *string
	var allowDefaultKeys bool

	err := c.pool.QueryRow(c.ctx, GetUserProfileID, userId, gsbrcd).Scan(&user.ProfileId, &user.NgDeviceId, &user.Email, &user.UniqueNick, &firstName, &lastName, &user.OpenHost, &user.OpenHostMode, &user.OpenHostList, &user.RightOpenHost, &lastIPAddress, &allowDefaultKeys)
	if err != nil {
		return User{}, err
	}

	user.OpenHostMode = NormalizeOpenHostMode(user.OpenHostMode)

	if firstName != nil {
		user.FirstName = *firstName
	}

	if lastName != nil {
		user.LastName = *lastName
	}

	return user, nil
}
