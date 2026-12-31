package serverbrowser

import (
	"dwc-server-advanced/common"
	"dwc-server-advanced/logging"
	"encoding/binary"
	"encoding/gob"
	"os"

	"github.com/linkdata/deadlock"
	"github.com/logrusorgru/aurora/v3"
)

var ServerName = "serverbrowser"

const (
	// Requests sent from the client
	ServerListRequest   = 0x00
	ServerInfoRequest   = 0x01
	SendMessageRequest  = 0x02
	KeepaliveReply      = 0x03
	MapLoopRequest      = 0x04
	PlayerSearchRequest = 0x05

	// Requests sent from the server to the client
	PushKeysMessage     = 0x01
	PushServerMessage   = 0x02
	KeepaliveMessage    = 0x03
	DeleteServerMessage = 0x04
	MapLoopMessage      = 0x05
	PlayerSearchMessage = 0x06
)

var (
	connBuffers = map[uint64]*[]byte{}
	mutex       = deadlock.RWMutex{}
)

func StartServer(reload bool) {
	if !reload {
		return
	}

	// Load connection state
	file, err := os.Open("state/sb_connections.gob")
	common.ShouldNotError(err)
	defer func() {
		common.ShouldNotError(file.Close())
	}()

	decoder := gob.NewDecoder(file)
	common.ShouldNotError(decoder.Decode(&connBuffers))

	logging.Notice("SB", "Loaded", aurora.Cyan(len(connBuffers)), "connections")
}

func Shutdown() {
	// Save connection state
	file, err := os.OpenFile("state/sb_connections.gob", os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0644)
	common.ShouldNotError(err)
	defer func() {
		common.ShouldNotError(file.Close())
	}()

	encoder := gob.NewEncoder(file)
	common.ShouldNotError(encoder.Encode(connBuffers))

	logging.Notice("SB", "Saved", aurora.Cyan(len(connBuffers)), "connections")
}

func NewConnection(index uint64, address string) {
}

func CloseConnection(index uint64) {
	mutex.Lock()
	delete(connBuffers, index)
	mutex.Unlock()
}

// maxPacketSize is the largest request a game sends.
const maxPacketSize = 0x1000

func HandlePacket(index uint64, data []byte, address string) {
	moduleName := "SB:" + address

	mutex.Lock()
	buffer := []byte{}
	if stored := connBuffers[index]; stored != nil {
		buffer = *stored
	}
	delete(connBuffers, index)
	mutex.Unlock()

	buffer = append(buffer, data...)

	// Requests start with their size. They can arrive in fragments, or several
	// of them at once.
	for len(buffer) >= 2 {
		packetSize := int(binary.BigEndian.Uint16(buffer[:2]))
		if packetSize < 3 || packetSize > maxPacketSize {
			logging.Error(moduleName, "Invalid packet size - terminating")
			logging.ReportMalformedPacket("SB", address, "invalid request size")
			_ = common.CloseConnection(ServerName, index)
			return
		}
		if len(buffer) < packetSize {
			break
		}

		handleRequest(moduleName, index, address, buffer[:packetSize])
		buffer = buffer[packetSize:]
	}

	if len(buffer) == 0 {
		return
	}

	// Copied so that the handled requests can be freed
	rest := append([]byte(nil), buffer...)
	mutex.Lock()
	connBuffers[index] = &rest
	mutex.Unlock()
}

func handleRequest(moduleName string, index uint64, address string, request []byte) {
	switch request[2] {
	case ServerListRequest:
		// logging.Info(moduleName, "Command:", aurora.Yellow("SERVER_LIST_REQUEST"))
		handleServerListRequest(moduleName, index, address, request)

	case ServerInfoRequest:
		logging.Info(moduleName, "Command:", aurora.Yellow("SERVER_INFO_REQUEST"))

	case SendMessageRequest:
		// logging.Info(moduleName, "Command:", aurora.Yellow("SEND_MESSAGE_REQUEST"))
		handleSendMessageRequest(moduleName, address, request)

	case KeepaliveReply:
		logging.Info(moduleName, "Command:", aurora.Yellow("KEEPALIVE_REPLY"))

	case MapLoopRequest:
		logging.Info(moduleName, "Command:", aurora.Yellow("MAPLOOP_REQUEST"))

	case PlayerSearchRequest:
		logging.Info(moduleName, "Command:", aurora.Yellow("PLAYER_SEARCH_REQUEST"))

	default:
		logging.Error(moduleName, "Unknown command:", aurora.Cyan(request[2]))
	}
}
