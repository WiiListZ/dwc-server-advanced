package nas

import (
	"bufio"
	"dwc-server-advanced/common"
	"encoding/binary"
	"errors"
	"net/http"
	"os"
	"strings"
	"sync"
	"time"
)

var profanityFilePath = "./profanity.txt"

// profanityMutex guards the two values below.
var (
	profanityMutex     sync.Mutex
	profanityFileLines []string
	lastModTime        time.Time
)

var symbolEquivalences = map[rune]rune{
	'1': 'i',
	'0': 'o',
	'5': 's',
	'4': 'a',
	'3': 'e',
	'7': 't',
	'9': 'g',
	'2': 'z',
	'(': 'c',
}

func CacheProfanityFile() error {
	_, err := profanityList()
	return err
}

// profanityList returns the current word list and reads the file again when it
// has changed. The returned slice is never modified.
func profanityList() ([]string, error) {
	fileInfo, err := os.Stat(profanityFilePath)
	if err != nil {
		return nil, err
	}

	profanityMutex.Lock()
	defer profanityMutex.Unlock()

	if profanityFileLines != nil && !fileInfo.ModTime().After(lastModTime) {
		return profanityFileLines, nil
	}

	file, err := os.Open(profanityFilePath)
	if err != nil {
		return nil, err
	}
	defer func() {
		_ = file.Close()
	}()

	var lines []string
	scanner := bufio.NewScanner(file)
	for scanner.Scan() {
		if line := strings.TrimSpace(scanner.Text()); line != "" {
			lines = append(lines, line)
		}
	}
	if err := scanner.Err(); err != nil {
		return nil, err
	}
	if lines == nil {
		return nil, errors.New("the file '" + profanityFilePath + "' is empty")
	}

	profanityFileLines = lines
	lastModTime = fileInfo.ModTime()
	return lines, nil
}

func normalizeWord(word string) string {
	var normalized strings.Builder
	for _, char := range word {
		if equivalent, exists := symbolEquivalences[char]; exists {
			normalized.WriteRune(equivalent)
		} else {
			normalized.WriteRune(char)
		}
	}
	return normalized.String()
}

func IsBadWord(word string) (bool, error) {
	list, err := profanityList()
	if err != nil {
		return false, err
	}

	return isWordInList(word, list), nil
}

func isWordInList(word string, list []string) bool {
	normalizedWord := normalizeWord(word)
	for _, line := range list {
		if strings.EqualFold(line, word) || strings.EqualFold(line, normalizedWord) {
			return true
		}
	}

	return false
}

func handleAuthProfanityEndpoint(w http.ResponseWriter, r *http.Request) {
	form, err := parseAuthRequest(r)
	if err != nil {
		replyHTTPError(w, 400, "400 Bad Request")
		return
	}

	unitcd := form["unitcd"]
	var wordsEncoding string
	var wordsDefaultEncoding string
	if len(unitcd) != 1 || unitcd[0] != '0' {
		wordsEncoding = "UTF-16BE"
		wordsDefaultEncoding = "UTF-16BE"
	} else {
		wordsEncoding = "UTF-16LE"
		wordsDefaultEncoding = "UTF-16LE"
	}

	// The values of the form are already decoded. An unknown encoding falls
	// back to the default one, like on the real server.
	if wenc, ok := form["wenc"]; ok {
		wordsEncoding = string(wenc)
	}

	if wordsEncoding != "UTF-8" && wordsEncoding != "UTF-16LE" && wordsEncoding != "UTF-16BE" {
		wordsEncoding = wordsDefaultEncoding
	}

	// It's okay for this to not exist/be valid, the real
	// server will just treat the missing input as a single
	// non-profane word
	wordsBytes := form["words"]

	// This field is entirely optional, unsure what
	// specifically it does. Adds extra data to the
	// reply, probably used for handling the word
	// list differently for different regions?
	wordsRegion := string(form["wregion"])

	var words string
	switch wordsEncoding {
	case "UTF-8":
		words = string(wordsBytes)
	case "UTF-16LE":
		words = common.UTF16Decode(wordsBytes, binary.LittleEndian)
	case "UTF-16BE":
		words = common.UTF16Decode(wordsBytes, binary.BigEndian)
	}

	// TODO - Handle wtype? Unsure what this field does, seems to always be an empty string

	// Without a word list nothing is profane
	list, _ := profanityList()

	var result strings.Builder
	for _, word := range strings.Split(words, "\t") {
		if isWordInList(word, list) {
			result.WriteByte('1')
		} else {
			result.WriteByte('0')
		}
	}
	prwords := result.String()

	returncd := ""
	if strings.Contains(prwords, "1") {
		returncd = "040"
	} else {
		returncd = "000"
	}

	reply := map[string]string{
		"returncd": returncd,
		"prwords":  prwords,
	}

	// Only known value of this field that works this way
	if wordsRegion == "A" {
		// TODO - The real server seems to handle the input words differently per region? These values are supposed to differ from prwords
		reply["prwordsA"] = prwords
		reply["prwordsC"] = prwords
		reply["prwordsE"] = prwords
		reply["prwordsJ"] = prwords
		reply["prwordsK"] = prwords
		reply["prwordsP"] = prwords
	}

	writeAuthResponse(w, reply)
}
