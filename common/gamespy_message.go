package common

import (
	"errors"
	"strconv"
	"strings"
)

type GameSpyCommand struct {
	Command      string
	CommandValue string
	OtherValues  map[string]string
}

var (
	ErrInvalidGameSpyCommand = errors.New("invalid GameSpy command received")
	ErrNoGameStatsDataLength = errors.New("no data length found in GameStats message")
)

func parseGameSpyMessage(msg string, gameStats bool) ([]GameSpyCommand, error) {
	if !strings.Contains(msg, `\final\`) {
		return nil, ErrInvalidGameSpyCommand
	}

	var commands []GameSpyCommand
	for len(msg) > 0 && string(msg[0]) == `\` && strings.Contains(msg, `\final\`) {
		foundCommand := false
		g := GameSpyCommand{
			OtherValues: map[string]string{},
		}

		for len(msg) > 0 && string(msg[0]) == `\` {
			keyEnd := strings.Index(msg[1:], `\`) + 1
			if keyEnd < 2 {
				return nil, ErrInvalidGameSpyCommand
			}

			key := msg[1:keyEnd]
			value := ""
			msg = msg[keyEnd+1:]

			if key == "final" {
				// We are done.
				break
			}

			if gameStats && key == "data" {
				if g.OtherValues["length"] == "" {
					return nil, ErrNoGameStatsDataLength
				}

				dataLength, err := strconv.Atoi(g.OtherValues["length"])
				if err != nil {
					return nil, err
				}

				// One more byte must follow the data. The comparison is written
				// this way so a huge length cannot overflow.
				if dataLength < 0 || dataLength >= len(msg) {
					return nil, ErrInvalidGameSpyCommand
				}

				value = msg[:dataLength]
				msg = msg[dataLength:]
				if msg[0] == '\\' {
					msg = msg[1:]
				}
			} else if strings.Contains(msg, `\`) {
				if msg[0] != '\\' {
					valueEnd := strings.Index(msg[1:], `\`)
					value = msg[:valueEnd+1]
					msg = msg[valueEnd+1:]
				}
			} else {
				// We have most likely reached the end of the line.
				// However, we do not want to exit out without parsing the final key.
				value = msg
			}

			if !foundCommand {
				g.Command = key
				g.CommandValue = value
				foundCommand = true
			} else {
				g.OtherValues[key] = value
			}
		}

		commands = append(commands, g)
	}

	return commands, nil
}

func ParseGameSpyMessage(msg string) ([]GameSpyCommand, error) {
	return parseGameSpyMessage(msg, false)
}

func ParseGameStatsMessage(msg string) ([]GameSpyCommand, error) {
	return parseGameSpyMessage(msg, true)
}

func CreateGameSpyMessage(command GameSpyCommand) string {
	var query strings.Builder
	writePair := func(key, value string) {
		query.WriteByte('\\')
		query.WriteString(key)
		query.WriteByte('\\')
		query.WriteString(value)
	}

	if command.Command != "" {
		writePair(command.Command, command.CommandValue)
	}

	// The data of a getpdr response must be the last value.
	dataLast := false
	for k, v := range command.OtherValues {
		if command.Command == "getpdr" && k == "data" {
			dataLast = true
			continue
		}
		writePair(k, v)
	}
	if dataLast {
		writePair("data", command.OtherValues["data"])
	}

	query.WriteString(`\final\`)
	return query.String()
}
