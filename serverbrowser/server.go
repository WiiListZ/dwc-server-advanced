package serverbrowser

import (
	"dwc-server-advanced/common"
	"dwc-server-advanced/logging"
	"dwc-server-advanced/qr2"
	"encoding/binary"
	"errors"
	"fmt"
	"regexp"
	"strconv"
	"strings"

	"github.com/logrusorgru/aurora/v3"
)

const (
	// Server flags
	UnsolicitedUDPFlag         = 1 << 0 // 0x01 / 1
	PrivateIPFlag              = 1 << 1 // 0x02 / 2
	ConnectNegotiateFlag       = 1 << 2 // 0x04 / 4
	ICMPIPFlag                 = 1 << 3 // 0x08 / 8
	NonstandardPortFlag        = 1 << 4 // 0x10 / 16
	NonstandardPrivatePortFlag = 1 << 5 // 0x20 / 32
	HasKeysFlag                = 1 << 6 // 0x40 / 64
	HasFullRulesFlag           = 1 << 7 // 0x80 / 128

	// Key Type list
	KeyTypeString = 0x00
	KeyTypeByte   = 0x01
	KeyTypeShort  = 0x02

	// Options for ServerListRequest
	SendFieldsForAllOption  = 1 << 0 // 0x01 / 1
	NoServerListOption      = 1 << 1 // 0x02 / 2
	PushUpdatesOption       = 1 << 2 // 0x04 / 4
	AlternateSourceIPOption = 1 << 3 // 0x08 / 8
	SendGroupsOption        = 1 << 5 // 0x20 / 32
	NoListCacheOption       = 1 << 6 // 0x40 / 64
	LimitResultCountOption  = 1 << 7 // 0x80 / 128
)

var (
	ErrIndexOutOfBoundsError = errors.New("index is out of bounds")
)

func popString(buffer []byte, index int) (string, int, error) {
	if index < 0 || index >= len(buffer) {
		return "", 0, ErrIndexOutOfBoundsError
	}

	str, err := common.GetString(buffer[index:])

	if err != nil {
		return "", 0, err
	}

	return str, index + len(str) + 1, nil
}

func popBytes(buffer []byte, index int, size int) ([]byte, int, error) {
	bufferLen := len(buffer)

	if index < 0 || index >= bufferLen {
		return nil, 0, ErrIndexOutOfBoundsError
	}
	if size < 0 || index+size > bufferLen {
		return nil, 0, ErrIndexOutOfBoundsError
	}

	return buffer[index : index+size], index + size, nil
}

func popUint32(buffer []byte, index int) (uint32, int, error) {
	if index < 0 || index+4 > len(buffer) {
		return 0, 0, ErrIndexOutOfBoundsError
	}

	return binary.BigEndian.Uint32(buffer[index:]), index + 4, nil
}

var (
	regexSelfLookup         = regexp.MustCompile(`^dwc_pid ?= ?(\d{1,10})$`)
	regexMatchmakingProfile = regexp.MustCompile(`\bdwc_pid\s*!=\s*(\d{1,10})\b`)
)

// isPrivateField reports whether a field would reveal the address of a player or
// is only kept for the server itself, such as +gppublicip.
func isPrivateField(field string) bool {
	return field == "publicip" || field == "publicport" || strings.HasPrefix(field, "localip") || field == "localport" ||
		strings.HasPrefix(field, "+")
}

func handleServerListRequest(moduleName string, connIndex uint64, address string, buffer []byte) {
	index := 9
	queryGame, index, err := popString(buffer, index)
	if err != nil {
		logging.Error(moduleName, "Invalid queryGame")
		return
	}

	gameName, index, err := popString(buffer, index)
	if err != nil {
		logging.Error(moduleName, "Invalid gameName")

		return
	}
	challenge, index, err := popBytes(buffer, index, 8)
	if err != nil {
		logging.Error(moduleName, "Invalid challenge")
		return
	}

	filter, index, err := popString(buffer, index)
	if err != nil {
		logging.Error(moduleName, "Invalid filter")
		return
	}

	fields, index, err := popString(buffer, index)
	if err != nil {
		logging.Error(moduleName, "Invalid fields")
		return
	}

	options, _, err := popUint32(buffer, index)
	if err != nil {
		logging.Error(moduleName, "Invalid options")
		return
	}

	logging.Info(moduleName, "Server list:", aurora.Cyan(queryGame), "/", aurora.Cyan(filter[:min(len(filter), 200)]))

	gameInfo := common.GetGameInfoByName(gameName)
	if gameInfo == nil {
		// Game doesn't exist in the game list.
		return
	}

	// The reply starts with the client's address
	output := common.IPFormatBytes(address)
	_, port := common.IPFormatToInt(address)
	output = binary.BigEndian.AppendUint16(output, port)

	var fieldList []string
	if options&NoServerListOption == 0 {
		for _, field := range strings.Split(fields, "\\") {
			if len(field) == 0 || field == " " {
				continue
			}

			if isPrivateField(field) {
				continue
			}

			// The number of fields is sent as one byte
			if len(fieldList) == 0xFF {
				break
			}
			fieldList = append(fieldList, field)
		}
	} else {
		filter = ""
	}

	output = append(output, byte(len(fieldList)))
	for _, field := range fieldList {
		output = append(output, 0x00)             // Key type (0 = string, 1 = byte, 2 = short)
		output = append(output, []byte(field)...) // String
		output = append(output, 0x00)             // String terminator
	}
	output = append(output, 0x00) // Zero length string to end the list

	callerPublicIP, _ := common.IPFormatToString(address)

	servers := []map[string]string{}
	if options&NoServerListOption == 0 && filter != "" && filter != " " && filter != "0" {
		if match := regexSelfLookup.FindStringSubmatch(filter); match != nil {
			// Self lookup is handled differently
			servers = filterSelfLookup(moduleName, qr2.GetSessionServers(queryGame), queryGame, match[1], callerPublicIP)
		} else if match := regexMatchmakingProfile.FindStringSubmatch(filter); match != nil {
			profileID, err := strconv.ParseUint(match[1], 10, 32)
			if err != nil {
				servers = filterServers(moduleName, qr2.GetSessionServers(queryGame), queryGame, filter)
			} else if server, assignment, ok := qr2.GetForcedRoomServer(uint32(profileID), queryGame); ok {
				logging.Notice(moduleName, "Forced matchmaking result for", aurora.Cyan(profileID), "to room", aurora.Cyan(assignment.RoomID))
				servers = []map[string]string{server}
			} else {
				servers = filterServers(moduleName, qr2.GetSessionServers(queryGame), queryGame, filter)
			}
		} else {
			servers = filterServers(moduleName, qr2.GetSessionServers(queryGame), queryGame, filter)
		}
	}

	for _, server := range servers {
		var flags byte
		var flagsBuffer []byte

		// Server will always have keys
		flags |= HasKeysFlag

		var natneg string
		var exists bool
		if natneg, exists = server["natneg"]; exists && natneg != "0" {
			flags |= ConnectNegotiateFlag
		}

		var publicip string
		if publicip, exists = server["publicip"]; !exists {
			logging.Error(moduleName, "Server exists without public IP")
			continue
		}

		if publicip == callerPublicIP || server["+gppublicip"] == callerPublicIP {
			// Use the real public IP if it matches the caller's
			ip, err := strconv.ParseInt(publicip, 10, 32)
			if err != nil {
				logging.Error(moduleName, "Server has invalid public IP value:", aurora.Cyan(publicip))
				continue
			}

			flagsBuffer = binary.BigEndian.AppendUint32(flagsBuffer, uint32(ip))

			var port string
			port, exists = server["publicport"]
			if !exists {
				// Fall back to local port if public port doesn't exist
				if port, exists = server["localport"]; !exists {
					logging.Error(moduleName, "Server exists without port (publicip =", aurora.Cyan(publicip).String()+")")
					continue
				}
			}

			portValue, err := strconv.ParseUint(port, 10, 16)
			if err != nil {
				logging.Error(moduleName, "Server has invalid port value:", aurora.Cyan(port))
				continue
			}

			if portValue < 1024 {
				logging.Error(moduleName, "Server uses reserved port:", aurora.Cyan(portValue))
				continue
			}

			flags |= NonstandardPortFlag
			flagsBuffer = binary.BigEndian.AppendUint16(flagsBuffer, uint16(portValue))

			// Use the first local IP if it exists
			if localip0, exists := server["localip0"]; exists {
				flags |= PrivateIPFlag

				// localip is written like "192.168.255.255" for example, so it needs to be parsed
				ipSplit := strings.Split(localip0, ".")
				if len(ipSplit) != 4 {
					logging.Error(moduleName, "Server has invalid local IP:", aurora.Cyan(localip0))
					continue
				}

				err = nil
				for _, s := range ipSplit {
					var val uint64
					val, err = strconv.ParseUint(s, 10, 8)
					if err != nil {
						break
					}

					flagsBuffer = append(flagsBuffer, byte(val))
				}

				if err != nil {
					logging.Error(moduleName, "Server has invalid local IP value:", aurora.Cyan(localip0))
					continue
				}
			}

			if localport, exists := server["localport"]; exists {
				portValue, err = strconv.ParseUint(localport, 10, 16)
				if err != nil {
					logging.Error(moduleName, "Server has invalid local port value:", aurora.Cyan(localport))
					continue
				}

				flags |= NonstandardPrivatePortFlag
				flagsBuffer = binary.BigEndian.AppendUint16(flagsBuffer, uint16(portValue))
			}

			flags |= ICMPIPFlag
			flagsBuffer = append(flagsBuffer, 0, 0, 0, 0)
		} else {
			// Regular server, hide the public IP until match reservation is made
			var searchIDStr string
			if searchIDStr, exists = server["+searchid"]; !exists {
				logging.Error(moduleName, "Server exists without search ID")
				continue
			}

			searchID, err := strconv.ParseInt(searchIDStr, 10, 64)
			if err != nil {
				logging.Error(moduleName, "Server has invalid search ID value:", aurora.Cyan(searchIDStr))
				continue
			}

			// Append low value as public IP
			flagsBuffer = binary.BigEndian.AppendUint32(flagsBuffer, uint32(searchID&0xffffffff))
			// Append high value as public port
			flags |= NonstandardPortFlag
			flagsBuffer = binary.BigEndian.AppendUint16(flagsBuffer, uint16((searchID>>32)&0xffff))

			flags |= PrivateIPFlag | NonstandardPrivatePortFlag
			flagsBuffer = append(flagsBuffer, 0, 0, 0, 0, 0, 0)

			flags |= ICMPIPFlag
			flagsBuffer = append(flagsBuffer, 0, 0, 0, 0)
		}

		// Append the server buffer to the output
		output = append(output, flags)
		output = append(output, flagsBuffer...)

		if (flags & HasKeysFlag) == 0 {
			// Server does not have keys, so skip them
			continue
		}

		// Add the requested fields
		for _, field := range fieldList {
			output = append(output, 0xff)

			if str, exists := server[field]; exists {
				output = append(output, []byte(str)...)
			}

			// Add null terminator
			output = append(output, 0x00)
		}
	}

	if options&NoServerListOption == 0 {
		// Server with 0 flags and IP of 0xffffffff terminates the list
		output = append(output, []byte{0x00, 0xff, 0xff, 0xff, 0xff}...)
	}

	// Write the encrypted reply
	if err := common.SendPacket(ServerName, connIndex, common.EncryptTypeX([]byte(gameInfo.SecretKey), challenge, output)); err != nil {
		logging.Error(moduleName, "Failed to send packet:", err)
	}
}

func handleSendMessageRequest(moduleName string, address string, buffer []byte) {
	if len(buffer) < 9 {
		logging.Error(moduleName, "Message request is too short")
		logging.ReportMalformedPacket("SB", address, "message request is too short")
		return
	}

	// Read search ID from buffer
	searchID := uint64(binary.BigEndian.Uint32(buffer[3:7]))
	searchID |= uint64(binary.BigEndian.Uint16(buffer[7:9])) << 32

	logging.Notice(moduleName, "Send message from to", aurora.Cyan(fmt.Sprintf("%012x", searchID)))

	// Copied because the buffer is used again for the next request
	message := append([]byte(nil), buffer[9:]...)
	go qr2.SendClientMessage(address, searchID, message)
}
