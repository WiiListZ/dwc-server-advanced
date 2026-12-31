package common

import (
	"bytes"
	"crypto/rand"
	"encoding/binary"
	"errors"
	"unicode/utf16"
)

const (
	upperLetters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
	hexDigits    = "0123456789abcdef"
)

// randomFrom picks n characters of alphabet with a cryptographically secure
// generator. The result is also used for tokens and API secrets, so it must
// not be predictable.
func randomFrom(alphabet string, n int) string {
	// Bytes at or above limit would favour the first characters.
	limit := 256 - 256%len(alphabet)
	out := make([]byte, 0, n)
	buf := make([]byte, n+n/4+8)
	for len(out) < n {
		if _, err := rand.Read(buf); err != nil {
			panic("no secure random source: " + err.Error())
		}
		for _, b := range buf {
			if int(b) < limit && len(out) < n {
				out = append(out, alphabet[int(b)%len(alphabet)])
			}
		}
	}
	return string(out)
}

// RandomString returns n random uppercase letters.
func RandomString(n int) string {
	return randomFrom(upperLetters, n)
}

// RandomHexString returns n random lowercase hexadecimal digits.
func RandomHexString(n int) string {
	return randomFrom(hexDigits, n)
}

func UTF16ToByteArray(wideString []uint16) []byte {
	byteArray := make([]byte, len(wideString)*2)
	for i, b := range wideString {
		byteArray[(i*2)+0] = byte(b >> 8)
		byteArray[(i*2)+1] = byte(b >> 0)
	}
	return byteArray
}

func GetString(buf []byte) (string, error) {
	nullTerminator := bytes.IndexByte(buf, 0)

	if nullTerminator == -1 {
		return "", errors.New("buf is not null-terminated")
	}

	return string(buf[:nullTerminator]), nil
}

func GetWideString(buf []byte, byteOrder binary.ByteOrder) (string, error) {
	var utf16String []uint16
	for i := 0; i < len(buf)/2; i++ {
		if buf[i*2] == 0 && buf[i*2+1] == 0 {
			break
		}

		utf16String = append(utf16String, byteOrder.Uint16(buf[i*2:i*2+2]))
	}
	return string(utf16.Decode(utf16String)), nil
}

// IsUppercaseAlphanumeric checks if the given string is composed exclusively of uppercase alphanumeric characters.
func IsUppercaseAlphanumeric(str string) bool {
	strLength := len(str)

	if strLength == 0 {
		return false
	}

	for i := 0; i < strLength; i++ {
		c := str[i]

		if (c < '0' || c > '9') && (c < 'A' || c > 'Z') {
			return false
		}
	}

	return true
}

func StringInSlice(str string, slice []string) bool {
	for _, s := range slice {
		if s == str {
			return true
		}
	}
	return false
}
