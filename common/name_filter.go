package common

import (
	"errors"
	"fmt"
	"strings"
	"unicode"
	"unicode/utf8"

	"golang.org/x/text/unicode/norm"
)

// NameFilter bans players automatically when the name of their Mii contains a
// forbidden word.
type NameFilter struct {
	Enabled bool `json:"enabled"`
	// Words is the list of forbidden words.
	Words []NameFilterWord `json:"words"`
	// AllowedNames are complete names the filter always accepts. They fix
	// harmless names that happen to contain a forbidden word.
	AllowedNames []string `json:"allowed_names"`
	// Duration is one of the ban lengths of the panel, like "1w" or "permanent".
	Duration string `json:"duration"`
	// Reason is shown to the banned player and in the public ban list.
	Reason string `json:"reason"`
}

// NameFilterWord is one forbidden word.
type NameFilterWord struct {
	Word string `json:"word"`
	// WholeWord only matches the word on its own, not inside a longer word.
	WholeWord bool `json:"whole_word"`
}

const (
	NameFilterDefaultDuration = "1w"
	NameFilterDefaultReason   = "Inappropriate Mii name"

	maxNameFilterEntries    = 500
	maxNameFilterWordLength = 32
	maxNameFilterReason     = 200
)

// DefaultNameFilter is used until the owner saves a filter.
func DefaultNameFilter() NameFilter {
	return NameFilter{
		Words:        []NameFilterWord{},
		AllowedNames: []string{},
		Duration:     NameFilterDefaultDuration,
		Reason:       NameFilterDefaultReason,
	}
}

// Normalize trims the lists, removes duplicates and reports entries that would
// ban the wrong players. The duration is checked by the caller.
func (f *NameFilter) Normalize() error {
	words := []NameFilterWord{}
	seen := map[string]bool{}
	for _, entry := range f.Words {
		entry.Word = strings.Join(strings.Fields(entry.Word), " ")
		if entry.Word == "" {
			continue
		}
		if utf8.RuneCountInString(entry.Word) > maxNameFilterWordLength {
			return fmt.Errorf("a word may have at most %d characters", maxNameFilterWordLength)
		}

		key := strings.Join(nameWords(entry.Word), " ")
		if key == "" {
			return fmt.Errorf("%q contains no letters or digits", entry.Word)
		}
		if !entry.WholeWord && isASCII(key) && len(key) < 3 {
			return fmt.Errorf("%q is too short and would match many harmless names: use at least 3 characters or match it as a whole word only", entry.Word)
		}
		if seen[key] {
			continue
		}
		seen[key] = true
		words = append(words, entry)
	}

	allowed := []string{}
	seen = map[string]bool{}
	for _, name := range f.AllowedNames {
		name = strings.TrimSpace(name)
		key := exactName(name)
		if key == "" || seen[key] {
			continue
		}
		if utf8.RuneCountInString(name) > maxNameFilterWordLength {
			return fmt.Errorf("an allowed name may have at most %d characters", maxNameFilterWordLength)
		}
		seen[key] = true
		allowed = append(allowed, name)
	}

	if len(words) > maxNameFilterEntries || len(allowed) > maxNameFilterEntries {
		return fmt.Errorf("a list may have at most %d entries", maxNameFilterEntries)
	}

	f.Words = words
	f.AllowedNames = allowed
	f.Reason = strings.TrimSpace(f.Reason)
	if f.Reason == "" {
		f.Reason = NameFilterDefaultReason
	}
	if utf8.RuneCountInString(f.Reason) > maxNameFilterReason {
		return errors.New("the reason must be 200 characters or less")
	}
	return nil
}

// Match returns the first forbidden word the name contains. It ignores
// upper and lower case, accents, and common ways to hide a word such as
// digits for letters or spaces between them.
func (f *NameFilter) Match(name string) (string, bool) {
	if f == nil || !f.Enabled || len(f.Words) == 0 {
		return "", false
	}

	exact := exactName(name)
	if exact == "" {
		return "", false
	}
	for _, allowed := range f.AllowedNames {
		if exactName(allowed) == exact {
			return "", false
		}
	}

	words := nameWords(name)
	// Punctuation inside a word, as in "b.a.d"
	chunks := nameChunks(name)
	for _, entry := range f.Words {
		if matchesWord(entry, words, chunks) {
			return entry.Word, true
		}
	}
	return "", false
}

func matchesWord(entry NameFilterWord, words []string, chunks []string) bool {
	forbidden := nameWords(entry.Word)
	if len(forbidden) == 0 {
		return false
	}

	if entry.WholeWord {
		phrase := " " + strings.Join(forbidden, " ") + " "
		return strings.Contains(" "+strings.Join(words, " ")+" ", phrase) ||
			strings.Contains(" "+strings.Join(chunks, " ")+" ", phrase)
	}

	compact := strings.Join(forbidden, "")
	if len(forbidden) > 1 {
		return strings.Contains(strings.Join(chunks, ""), compact)
	}
	for _, chunk := range chunks {
		if strings.Contains(chunk, compact) {
			return true
		}
	}
	return false
}

// nameWords splits a name at everything that is not a letter or a digit.
func nameWords(name string) []string {
	return joinSingleLetters(strings.FieldsFunc(foldName(name), func(r rune) bool {
		return !isNameLetter(r)
	}))
}

// nameChunks splits a name at spaces only and removes other separators.
func nameChunks(name string) []string {
	chunks := []string{}
	for _, field := range strings.Fields(foldName(name)) {
		letters := strings.Map(func(r rune) rune {
			if isNameLetter(r) {
				return r
			}
			return -1
		}, field)
		if letters != "" {
			chunks = append(chunks, letters)
		}
	}
	return joinSingleLetters(chunks)
}

// joinSingleLetters turns "b a d" back into "bad".
func joinSingleLetters(words []string) []string {
	out := []string{}
	single := false
	for _, word := range words {
		isSingle := utf8.RuneCountInString(word) == 1
		if isSingle && single {
			out[len(out)-1] += word
		} else {
			out = append(out, word)
		}
		single = isSingle
	}
	return out
}

func isNameLetter(r rune) bool {
	return unicode.IsLetter(r) || unicode.IsDigit(r)
}

func isASCII(s string) bool {
	for i := 0; i < len(s); i++ {
		if s[i] >= utf8.RuneSelf {
			return false
		}
	}
	return true
}

func exactName(name string) string {
	return strings.ToLower(norm.NFKC.String(strings.TrimSpace(name)))
}

// lookalikes maps characters often used in place of a Latin letter. The word
// list goes through the same mapping, so numbers still match themselves.
var lookalikes = map[rune]rune{
	'0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '8': 'b', '9': 'g',
	'!': 'i', '|': 'i', '@': 'a', '$': 's', '€': 'e', '£': 'l', '¥': 'y',

	// Letters without a decomposition
	'ø': 'o', 'đ': 'd', 'ł': 'l', 'ı': 'i', 'æ': 'a', 'œ': 'o',

	// Cyrillic and Greek letters that look Latin
	'а': 'a', 'в': 'b', 'с': 'c', 'е': 'e', 'н': 'h', 'і': 'i', 'к': 'k', 'м': 'm',
	'о': 'o', 'р': 'p', 'ѕ': 's', 'т': 't', 'у': 'y', 'х': 'x',
	'α': 'a', 'β': 'b', 'ε': 'e', 'η': 'n', 'ι': 'i', 'κ': 'k', 'ν': 'v', 'ο': 'o',
	'ρ': 'p', 'τ': 't', 'υ': 'u', 'χ': 'x',
}

// foldName removes accents and full-width forms, and maps lookalikes.
func foldName(name string) string {
	var out strings.Builder
	for _, r := range norm.NFKD.String(name) {
		if unicode.Is(unicode.Mn, r) || unicode.Is(unicode.Cf, r) {
			// Accents and invisible characters
			continue
		}
		r = unicode.ToLower(r)
		if letter, ok := lookalikes[r]; ok {
			r = letter
		}
		out.WriteRune(r)
	}
	return out.String()
}
