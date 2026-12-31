package gpsp

import (
	"dwc-server-advanced/common"
	"dwc-server-advanced/gpcm"
	"dwc-server-advanced/logging"
	"strconv"
	"strings"
)

var ServerName = "gpsp"

func StartServer(reload bool) {
}

func Shutdown() {
}

func NewConnection(index uint64, address string) {
}

func CloseConnection(index uint64) {
}

func HandlePacket(index uint64, data []byte) {
	moduleName := "GPSP"

	defer logging.RecoverPacket("gpsp", "connection "+strconv.FormatUint(index, 10))

	// TODO: Handle split packets
	var decoded strings.Builder
	decoded.Grow(len(data))
	for _, b := range data {
		decoded.WriteRune(rune(b))
	}
	message := decoded.String()

	commands, err := common.ParseGameSpyMessage(message)
	if err != nil {
		logging.Error(moduleName, "Error parsing message:", err.Error())
		logging.Error(moduleName, "Raw data:", message)
		replyError(moduleName, index, gpcm.ErrParse)
		return
	}

	for _, command := range commands {
		switch command.Command {
		default:
			logging.Error(moduleName, "Unknown command:", command.Command)
			logging.Error(moduleName, "Raw data:", message)
			replyError(moduleName, index, gpcm.ErrParse)

		case "ka":
			err = common.SendPacket(ServerName, index, []byte(`\ka\\final\`))

		case "otherslist":
			err = common.SendPacket(ServerName, index, []byte(handleOthersList(command)))

		case "search":
			err = common.SendPacket(ServerName, index, []byte(handleSearch(command)))
		}
	}
	if err != nil {
		logging.Error(moduleName, "Failed to send packet:", err)
	}
}
