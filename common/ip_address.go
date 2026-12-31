package common

import (
	"encoding/binary"
	"net/netip"
	"strconv"
)

// parseIPv4 reads "1.2.3.4" or "1.2.3.4:5678". Consoles only know IPv4, so
// anything else, IPv6 included, is reported as the zero address instead of
// taking the server down.
func parseIPv4(address string) ([4]byte, uint16) {
	var ip netip.Addr
	var port uint16
	if addrPort, err := netip.ParseAddrPort(address); err == nil {
		ip, port = addrPort.Addr(), addrPort.Port()
	} else if ip, err = netip.ParseAddr(address); err != nil {
		return [4]byte{}, 0
	}

	ip = ip.Unmap()
	if !ip.Is4() {
		return [4]byte{}, port
	}
	return ip.As4(), port
}

func IPFormatToInt(ip string) (int32, uint16) {
	bytes, port := parseIPv4(ip)
	return int32(binary.BigEndian.Uint32(bytes[:])), port
}

func IPFormatNoPortToInt(ip string) int32 {
	intIP, _ := IPFormatToInt(ip)

	return intIP
}

func IPFormatToString(ip string) (string, string) {
	intIP, intPort := IPFormatToInt(ip)

	return strconv.FormatInt(int64(intIP), 10), strconv.FormatUint(uint64(intPort), 10)
}

func IPFormatToStringLE(ip string) (string, string) {
	intIP, intPort := IPFormatToInt(ip)

	// Convert to little endian and print as big endian int
	intIP = int32((uint32(intIP) >> 24) | ((uint32(intIP) & 0x00FF0000) >> 8) | ((uint32(intIP) & 0x0000FF00) << 8) | ((uint32(intIP) & 0x000000FF) << 24))
	return strconv.FormatInt(int64(intIP), 10), strconv.FormatUint(uint64(intPort), 10)
}

// IPFormatBytes returns the four bytes of an IPv4 address in network order.
func IPFormatBytes(ip string) []byte {
	bytes, _ := parseIPv4(ip)
	return bytes[:]
}

var (
	reservedIPList = []struct {
		ip   int32
		mask int32
	}{
		{IPFormatNoPortToInt("0.0.0.0"), 8},       // RFC1122 "This host on this network"
		{IPFormatNoPortToInt("10.0.0.0"), 8},      // RFC1918 Private-Use
		{IPFormatNoPortToInt("100.64.0.0"), 10},   // RFC6598 Shared Address Space
		{IPFormatNoPortToInt("127.0.0.0"), 8},     // RFC1122 Loopback
		{IPFormatNoPortToInt("169.254.0.0"), 16},  // RFC3927 Link-Local
		{IPFormatNoPortToInt("172.16.0.0"), 12},   // RFC1918 Private-Use
		{IPFormatNoPortToInt("192.0.0.0"), 24},    // RFC6890 IETF Protocol Assignments
		{IPFormatNoPortToInt("192.0.2.0"), 24},    // RFC5737 Documentation (TEST-NET-1)
		{IPFormatNoPortToInt("192.31.196.0"), 24}, // RFC7535 AS112-v4
		{IPFormatNoPortToInt("192.52.193.0"), 24}, // RFC7450 AMT
		{IPFormatNoPortToInt("192.88.99.0"), 24},  // RFC7526 6to4 Relay Anycast
		{IPFormatNoPortToInt("192.168.0.0"), 16},  // RFC1918 Private-Use
		{IPFormatNoPortToInt("192.175.48.0"), 24}, // RFC7534 Direct Delegation AS112 Service
		{IPFormatNoPortToInt("198.18.0.0"), 15},   // RFC2544 Benchmarking
		{IPFormatNoPortToInt("198.51.100.0"), 24}, // RFC5737 Documentation (TEST-NET-2)
		{IPFormatNoPortToInt("203.0.113.0"), 24},  // RFC5737 Documentation (TEST-NET-3)
		{IPFormatNoPortToInt("224.0.0.0"), 4},     // RFC1112 Multicast
		{IPFormatNoPortToInt("240.0.0.0"), 4},     // RFC1112 Reserved for Future Use + RFC919 Limited Broadcast
	}
)

func IsReservedIP(ip int32) bool {
	for _, reserved := range reservedIPList {
		rMask := 32 - reserved.mask
		if ip>>rMask == reserved.ip>>rMask {
			return true
		}
	}

	return false
}
