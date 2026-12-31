package sake

import (
	"dwc-server-advanced/database"
	"testing"
)

func TestSortRecords(t *testing.T) {
	record := func(id int32, value string) database.SakeRecord {
		fields := map[string]database.SakeField{}
		if value != "" {
			fields["score"] = database.SakeField{Value: value}
		}
		return database.SakeRecord{RecordId: id, Fields: fields}
	}

	for order, want := range map[string][]int32{
		"":           {1, 2, 3, 4},
		"score":      {4, 1, 3, 2},
		"score desc": {3, 1, 4, 2},
		"unknown":    {1, 2, 3, 4},
	} {
		// 10 is after 9 only when compared as numbers
		records := []database.SakeRecord{record(1, "9"), record(2, ""), record(3, "10"), record(4, "-1.5")}
		sortRecords(records, order)
		for i, id := range want {
			if records[i].RecordId != id {
				t.Errorf("sort %q: position %d is record %d, want %d", order, i, records[i].RecordId, id)
			}
		}
	}
}
