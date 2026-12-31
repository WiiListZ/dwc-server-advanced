package api

import (
	"dwc-server-advanced/logging"
	"encoding/json"
	"io"
	"net/http"
	"strconv"
)

func HandleUnban(w http.ResponseWriter, r *http.Request) {
	var success bool
	var err string
	var statusCode int

	switch r.Method {
	case http.MethodPost:
		success, err, statusCode = handleUnbanImpl(r)
	case http.MethodOptions:
		statusCode = http.StatusNoContent
		w.Header().Set("Access-Control-Allow-Methods", "POST")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type")
	default:
		err = "Incorrect request. POST only."
		statusCode = http.StatusMethodNotAllowed
		w.Header().Set("Allow", "POST")
	}

	w.Header().Set("Access-Control-Allow-Origin", "*")

	var jsonData []byte

	if statusCode != http.StatusNoContent {
		w.Header().Set("Content-Type", "application/json")

		if success {
			jsonData, _ = json.Marshal(map[string]string{"success": "true"})
		} else {
			jsonData, _ = json.Marshal(map[string]string{"error": err})
		}
	}

	w.Header().Set("Content-Length", strconv.Itoa(len(jsonData)))

	w.WriteHeader(statusCode)
	_, _ = w.Write(jsonData)
}

type UnbanRequestSpec struct {
	Secret    string `json:"secret"`
	ProfileID uint32 `json:"pid"`
}

func handleUnbanImpl(r *http.Request) (bool, string, int) {
	body, err := io.ReadAll(http.MaxBytesReader(nil, r.Body, maxAPIRequestBody))
	if err != nil {
		return false, "Unable to read request body", http.StatusBadRequest
	}

	var req UnbanRequestSpec
	err = json.Unmarshal(body, &req)
	if err != nil {
		return false, err.Error(), http.StatusBadRequest
	}

	if message, status := checkAPISecret(r, req.Secret); status != 0 {
		return false, message, status
	}

	if req.ProfileID == 0 {
		return false, "pid missing or 0 in request", http.StatusBadRequest
	}

	if !db.UnbanUser(req.ProfileID) {
		return false, "Failed to unban user", http.StatusInternalServerError
	}

	logging.Event("profile_unbanned", map[string]any{
		"profile_id": req.ProfileID,
	})

	return true, "", http.StatusOK
}
