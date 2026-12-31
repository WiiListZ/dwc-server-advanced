package nas

import (
	"bytes"
	"crypto"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	"dwc-server-advanced/logging"
	"encoding/hex"
	"encoding/pem"
	"errors"
	"io"
	"net/http"
	"net/url"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/logrusorgru/aurora/v3"
)

func downloadStage1(w http.ResponseWriter, r *http.Request) {
	ver := r.URL.Path[len(r.URL.Path)-1] - '0'

	path := "payload/stage1.bin"
	if ver != 0 {
		path = "payload/stage1v" + strconv.Itoa(int(ver)) + ".bin"
	}
	dat, err := os.ReadFile(path)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			replyHTTPError(w, http.StatusNotFound, "404 Not Found")
			return
		}
		replyHTTPError(w, http.StatusInternalServerError, "500 Internal Server Error")
		return
	}

	payload := append([]byte{0x01, 0x2C}, dat...)

	w.Header().Set("Content-Type", "text/plain")
	w.Header().Set("Content-Length", strconv.Itoa(len(payload)))
	_, err = w.Write(payload)
	if err != nil {
		logging.Error("NAS", "Error writing stage 1 payload:", err)
	}
}

// payloadClient is shared, so connections to the payload server are reused.
var payloadClient = &http.Client{
	Timeout: 10 * time.Second,
}

func forwardPayloadRequest(w http.ResponseWriter, r *http.Request) {
	moduleName := getModuleName(r)

	r.URL.Scheme = "http"
	r.URL.Host = payloadServerAddress
	r.RequestURI = ""
	r.Host = payloadServerAddress

	resp, err := payloadClient.Do(r)
	if err != nil {
		logging.Error(moduleName, "Error forwarding payload request:", err)
		replyHTTPError(w, http.StatusBadGateway, "502 Bad Gateway")
		return
	}
	defer func() {
		_ = resp.Body.Close()
	}()

	// Copy the response headers and status code
	for key, values := range resp.Header {
		for _, value := range values {
			w.Header().Add(key, value)
		}
	}
	w.WriteHeader(resp.StatusCode)

	// Copy the response body
	if _, err = io.Copy(w, resp.Body); err != nil {
		logging.Error(moduleName, "Error forwarding payload response body:", err)
	}
}

const (
	payloadSignatureOffset = 0x10
	payloadSaltOffset      = 0x110
	payloadSaltEnd         = 0x130

	payloadSignatureSize = payloadSaltOffset - payloadSignatureOffset
)

func readPayloadKey() (*rsa.PrivateKey, error) {
	data, err := os.ReadFile("payload/private-key.pem")
	if err != nil {
		return nil, err
	}

	block, _ := pem.Decode(data)
	if block == nil {
		return nil, errors.New("payload/private-key.pem is not a PEM file")
	}

	parsed, err := x509.ParsePKCS8PrivateKey(block.Bytes)
	if err != nil {
		return nil, err
	}

	key, ok := parsed.(*rsa.PrivateKey)
	if !ok {
		return nil, errors.New("payload/private-key.pem is not an RSA key")
	}
	if key.Size() != payloadSignatureSize {
		return nil, errors.New("payload/private-key.pem must be a 2048-bit RSA key")
	}
	return key, nil
}

func handlePayloadRequest(w http.ResponseWriter, r *http.Request) {
	// Example request:
	// GET /payload?g=RMCPD00&s=4e44b095817f8cfb62e6cffd57e9cfd411004a492784039ea4b2b7ca64717c91&h=9fdb6f60

	moduleName := getModuleName(r)

	u, err := url.Parse(r.URL.String())
	if err != nil {
		logging.Error(moduleName, "Failed to parse URL")
		return
	}

	query, err := url.ParseQuery(u.RawQuery)
	if err != nil {
		logging.Error(moduleName, "Failed to parse URL query")
		return
	}

	// Read payload ID (g) from URL
	game := query.Get("g")
	if len(game) != 7 && len(game) != 9 {
		logging.Error(moduleName, "Invalid or missing game ID:", aurora.Cyan(game))
		return
	}

	if (len(game) == 7 && game[4] != 'D') || (len(game) == 9 && game[4] != 'N') {
		logging.Error(moduleName, "Invalid game ID:", aurora.Cyan(game))
		return
	}

	for i := 0; i < 4; i++ {
		if (game[i] >= 'A' && game[i] <= 'Z') || (game[i] >= '0' && game[i] <= '9') {
			continue
		}

		logging.Error(moduleName, "Invalid game ID char:", aurora.Cyan(game))
		return
	}

	for i := 5; i < len(game); i++ {
		if (game[i] >= '0' && game[i] <= '9') || (game[i] >= 'a' && game[i] <= 'f') {
			continue
		}

		logging.Error(moduleName, "Invalid game ID version:", aurora.Cyan(game))
		return
	}

	dat, err := os.ReadFile("payload/binary/payload." + game + ".bin")
	if err != nil {
		logging.Error(moduleName, "Failed to read payload file")
		return
	}
	if len(dat) < payloadSaltEnd {
		logging.Error(moduleName, "Payload file is too short:", aurora.Cyan(game))
		return
	}

	salt, ok := query["s"]
	if ok {
		if len(salt[0]) != 64 {
			logging.Error(moduleName, "Invalid salt length:", aurora.BrightCyan(len(salt[0])))
			return
		}

		_, err := hex.DecodeString(salt[0])
		if err != nil {
			logging.Error(moduleName, "Invalid salt hex string")
			return
		}

		saltHashTest, ok := query["h"]
		if !ok {
			logging.Error(moduleName, "Request is missing salt hash")
			return
		}

		if len(saltHashTest[0]) != 8 {
			logging.Error(moduleName, "Invalid salt hash length:", aurora.BrightCyan(len(saltHashTest[0])))
			return
		}

		saltHashTestData, err := hex.DecodeString(saltHashTest[0])
		if err != nil {
			logging.Error(moduleName, "Invalid salt hash hex string")
			return
		}

		saltHash, ok := payloadSaltHash(u.RawQuery, query["g"][0], query["s"][0], saltHashTestData)
		if !ok {
			logging.Error(moduleName, "Salt hash mismatch")
			return
		}

		copy(dat[payloadSaltOffset:payloadSaltEnd], saltHash)
	}

	// TODO: Cache the request for a zero salt

	rsaKey, err := readPayloadKey()
	if err != nil {
		logging.Error(moduleName, "Cannot sign the payload:", err)
		return
	}

	// Hash our data then sign
	contentsHash := sha256.Sum256(dat[payloadSaltOffset:])
	signature, err := rsa.SignPKCS1v15(rand.Reader, rsaKey, crypto.SHA256, contentsHash[:])
	if err != nil {
		logging.Error(moduleName, "Cannot sign the payload:", err)
		return
	}

	copy(dat[payloadSignatureOffset:payloadSaltOffset], signature)

	w.Header().Set("Content-Length", strconv.Itoa(len(dat)))
	_, err = w.Write(dat)
	if err != nil {
		logging.Error("NAS", "Error writing payload response body:", err)
	}
}

func payloadSaltHash(rawQuery, game, salt string, expected []byte) ([]byte, bool) {
	hashInputs := []string{"payload?" + rawQueryWithoutHash(rawQuery)}

	legacyInput := "payload?g=" + game + "&s=" + salt
	if hashInputs[0] != legacyInput {
		hashInputs = append(hashInputs, legacyInput)
	}

	for _, input := range hashInputs {
		hashCtx := sha256.New()
		_, err := hashCtx.Write([]byte(input))
		if err != nil {
			panic(err)
		}

		saltHash := hashCtx.Sum(nil)
		if bytes.Equal(expected, saltHash[:4]) {
			return saltHash, true
		}
	}
	return nil, false
}

func rawQueryWithoutHash(rawQuery string) string {
	parts := strings.Split(rawQuery, "&")
	filtered := parts[:0]
	for _, part := range parts {
		if part == "" || strings.HasPrefix(part, "h=") {
			continue
		}
		filtered = append(filtered, part)
	}
	return strings.Join(filtered, "&")
}
