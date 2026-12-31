package api

import (
	"reflect"
	"testing"

	"dwc-server-advanced/database"
)

// Keeping a kicked player out must never open the host to anyone else.
func TestKeepOutOfOpenHost(t *testing.T) {
	tests := []struct {
		name        string
		mode        string
		list        []uint32
		display     []string
		wantList    []uint32
		wantDisplay []string
		wantChanged bool
	}{
		{"block list gains the player", database.OpenHostModeBlacklist, []uint32{5}, []string{"PID 5"}, []uint32{5, 9}, []string{"PID 5", "PID 9"}, true},
		{"missing labels stay aligned", database.OpenHostModeBlacklist, []uint32{5}, nil, []uint32{5, 9}, []string{"PID 5", "PID 9"}, true},
		{"already blocked", database.OpenHostModeBlacklist, []uint32{9}, []string{"PID 9"}, []uint32{9}, []string{"PID 9"}, false},
		{"allow list loses the player", database.OpenHostModeWhitelist, []uint32{9, 5, 7}, []string{"PID 9", "PID 5", "PID 7"}, []uint32{5, 7}, []string{"PID 5", "PID 7"}, true},
		{"not on the allow list", database.OpenHostModeWhitelist, []uint32{5}, []string{"PID 5"}, []uint32{5}, []string{"PID 5"}, false},
		{"off stays off", database.OpenHostModeDisabled, nil, nil, nil, nil, false},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			list, display, changed := keepOutOfOpenHost(test.mode, test.list, test.display, 9, "PID 9")
			if changed != test.wantChanged {
				t.Fatalf("changed = %v, want %v", changed, test.wantChanged)
			}
			if !reflect.DeepEqual(list, test.wantList) || !reflect.DeepEqual(display, test.wantDisplay) {
				t.Fatalf("got %v %q, want %v %q", list, display, test.wantList, test.wantDisplay)
			}
		})
	}
}
