package common

import "slices"

// SharedDeviceIDs are NG device IDs used by many unrelated players, such as the
// default keys of Dolphin. They do not identify a console.
var SharedDeviceIDs = []uint32{
	0x02000001, // Internal use
	0x0403ac68, // Dolphin default

	// Publicly shared key dumps
	0x02023f0a,
	0x0204cef9, // From RR
	0x038c864b,
	0x040e3f97,
	0x0411bbe5,
	0x04cb7515,
	0x066deb49,
	0x06bcc32d,
	0x06d0437a,
	0x0812f46b,
	0x089120c8,
	0x0a305428, // From RR
	0x0a447b97, // From RR
	0x0a1e97cf, // From RR
	0x0e19d5ed,
	0x0e31482b,
	0x2428a8cb,
	0x247dd10b,
}

// IsSharedDeviceID reports whether many players use the NG device ID.
func IsSharedDeviceID(id uint32) bool {
	return slices.Contains(SharedDeviceIDs, id)
}
