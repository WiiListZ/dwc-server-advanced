package natneg

import (
	"dwc-server-advanced/common"
	"dwc-server-advanced/logging"
	"encoding/binary"
	"net"
	"time"

	"github.com/logrusorgru/aurora/v3"
)

func (session *NATNEGSession) sendConnectRequests(moduleName string) {
	for id, sender := range session.Clients {
		if !sender.isMapped() || sender.ConnectingIndex != id {
			continue
		}

		for destID, destination := range session.Clients {
			if id == destID || !destination.isMapped() || destination.ConnectingIndex != destID {
				continue
			}

			if _, hasResult := destination.Result[id]; hasResult {
				continue
			}

			logging.Notice(moduleName, "Exchange connect requests between", aurora.BrightCyan(id), "and", aurora.BrightCyan(destID))
			sender.ConnectingIndex = destID
			sender.ConnectAck = false
			destination.ConnectingIndex = id
			destination.ConnectAck = false

			go func(sender *NATNEGClient, destination *NATNEGClient) {
				for session.repeatConnectRequests(sender, destination) {
					time.Sleep(500 * time.Millisecond)
				}
			}(sender, destination)

			// The sender is busy now, the others wait for its report
			break
		}
	}
}

// repeatConnectRequests sends the connect requests two clients have not
// confirmed yet. It returns false when there is nothing left to send.
func (session *NATNEGSession) repeatConnectRequests(sender *NATNEGClient, destination *NATNEGClient) bool {
	session.mutex.Lock()
	defer session.mutex.Unlock()

	if !session.Open {
		return false
	}

	sent := false
	if !destination.ConnectAck && destination.ConnectingIndex == sender.Index {
		sent = true
		sender.sendConnectRequestPacket(natnegConn, destination, session.Version)
	}
	if !sender.ConnectAck && sender.ConnectingIndex == destination.Index {
		sent = true
		destination.sendConnectRequestPacket(natnegConn, sender, session.Version)
	}
	return sent
}

func (client *NATNEGClient) sendConnectRequestPacket(conn net.PacketConn, destination *NATNEGClient, version byte) {
	connectHeader := createPacketHeader(version, NNConnectRequest, destination.Cookie)
	connectHeader = append(connectHeader, common.IPFormatBytes(client.ServerIP)...)
	_, port := common.IPFormatToInt(client.ServerIP)
	connectHeader = binary.BigEndian.AppendUint16(connectHeader, port)
	// Two bytes: "gotyourdata" and "finished"
	connectHeader = append(connectHeader, 0x42, 0x00)

	destIPAddr, err := net.ResolveUDPAddr("udp", destination.NegotiateIP)
	if err != nil {
		logging.Error("NATNEG", "Invalid client address:", err)
		return
	}
	_, _ = conn.WriteTo(connectHeader, destIPAddr)
}

func (session *NATNEGSession) handleConnectReply(conn net.PacketConn, addr net.Addr, buffer []byte, moduleName string, version byte) {
	common.MaybeUnused(conn, version)

	if len(buffer) < 2 {
		logging.Error(moduleName, "Invalid packet size")
		logging.ReportMalformedPacket("NATNEG", addr.String(), "connect reply is too short")
		return
	}

	// portType := buffer[0]
	clientIndex := buffer[1]
	// useGamePort := buffer[2]
	// localIPBytes := buffer[3:7]

	if client, exists := session.Clients[clientIndex]; exists {
		client.ConnectAck = true
	}
}
