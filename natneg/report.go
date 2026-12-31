package natneg

import (
	"dwc-server-advanced/logging"
	"dwc-server-advanced/qr2"
	"fmt"
	"net"

	"github.com/logrusorgru/aurora/v3"
)

func (session *NATNEGSession) handleReport(conn net.PacketConn, addr net.Addr, buffer []byte, _moduleName string, version byte) {
	if len(buffer) < 9 {
		logging.Error(_moduleName, "Invalid packet size")
		logging.ReportMalformedPacket("NATNEG", addr.String(), "report is too short")
		return
	}

	response := createPacketHeader(version, NNReportReply, session.Cookie)
	response = append(response, buffer[:9]...)
	response[14] = 0
	_, _ = conn.WriteTo(response, addr)

	// portType := buffer[0]
	clientIndex := buffer[1]
	result := buffer[2]
	// natType := buffer[3]
	// mappingScheme := buffer[7]
	// gameName, err := common.GetString(buffer[11:])

	moduleName := "NATNEG:" + fmt.Sprintf("%08x/", session.Cookie) + addr.String()
	logging.Notice(moduleName, "Report from", aurora.BrightCyan(clientIndex), "result:", aurora.Cyan(result))

	// A client that is not connecting only repeats a report it already sent
	client := session.Clients[clientIndex]
	if client != nil && client.ConnectingIndex != clientIndex && session.Clients[client.ConnectingIndex] != nil {
		client.Result[client.ConnectingIndex] = result
		connecting := session.Clients[client.ConnectingIndex]
		client.ConnectingIndex = clientIndex
		client.ConnectAck = false

		if otherResult, hasResult := connecting.Result[clientIndex]; hasResult {
			outcome := qr2.NATNEGFailed
			if result == 1 && otherResult == 1 {
				outcome = qr2.NATNEGSucceeded
			}
			qr2.ProcessNATNEGReport(outcome, client.ServerIP, connecting.ServerIP)
		}
	}

	// Send remaining requests
	session.sendConnectRequests(moduleName)
}
