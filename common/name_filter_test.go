package common

import "testing"

func testFilter(words ...NameFilterWord) *NameFilter {
	return &NameFilter{Enabled: true, Words: words, AllowedNames: []string{"Badminton"}}
}

func TestNameFilterMatch(t *testing.T) {
	filter := testFilter(
		NameFilterWord{Word: "bad"},
		NameFilterWord{Word: "ass", WholeWord: true},
		NameFilterWord{Word: "1488"},
		NameFilterWord{Word: "very evil"},
		NameFilterWord{Word: "плохо"},
	)

	for name, want := range map[string]string{
		"Mario":           "",
		"":                "",
		"bad":             "bad",
		"xXBADXx":         "bad",
		"B4d guy":         "bad",
		"b a d":           "bad",
		"b.a.d":           "bad",
		"ｂａｄ":             "bad",
		"bàd":             "bad",
		"b\u200ba\u200bd": "bad",
		"bаd":             "bad", // Cyrillic а
		"Bob Adam":        "",    // not joined over a space
		"Badminton":       "",    // allowed name
		"badminton2":      "bad",
		"Bass":            "",
		"big ass":         "ass",
		"big_ass":         "ass",
		"a s s":           "ass",
		"user1488":        "1488",
		"VERY  EVIL!":     "very evil",
		"evil very":       "",
		"Плохо":           "плохо",
		"\ue068\ue028":    "",
	} {
		got, matched := filter.Match(name)
		if got != want || matched != (want != "") {
			t.Errorf("Match(%q) = %q, %v, want %q", name, got, matched, want)
		}
	}
}

func TestNameFilterDisabled(t *testing.T) {
	filter := testFilter(NameFilterWord{Word: "bad"})
	filter.Enabled = false
	if _, matched := filter.Match("bad"); matched {
		t.Error("a disabled filter must not match")
	}
	var none *NameFilter
	if _, matched := none.Match("bad"); matched {
		t.Error("a missing filter must not match")
	}
}

func TestNameFilterNormalize(t *testing.T) {
	filter := NameFilter{
		Words:        []NameFilterWord{{Word: "  Bad  "}, {Word: "bad"}, {Word: " "}, {Word: "xx", WholeWord: true}},
		AllowedNames: []string{" Badminton ", "BADMINTON", ""},
	}
	if err := filter.Normalize(); err != nil {
		t.Fatal(err)
	}
	if len(filter.Words) != 2 || filter.Words[0].Word != "Bad" {
		t.Errorf("words = %v", filter.Words)
	}
	if len(filter.AllowedNames) != 1 {
		t.Errorf("allowed names = %v", filter.AllowedNames)
	}
	if filter.Reason != NameFilterDefaultReason {
		t.Errorf("reason = %q", filter.Reason)
	}

	for _, word := range []string{"a", "xx", "!?", "...."} {
		filter := NameFilter{Words: []NameFilterWord{{Word: word}}}
		if err := filter.Normalize(); err == nil {
			t.Errorf("the word %q must be refused", word)
		}
	}
}
