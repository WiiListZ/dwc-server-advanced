package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestHandlePublicGameNames(t *testing.T) {
	recorder := httptest.NewRecorder()
	HandlePublicGameNames(recorder, httptest.NewRequest(http.MethodGet, "/api/public/game-names?name=mariokartwii&name=nosuchgame", nil))

	if recorder.Code != http.StatusOK {
		t.Fatalf("status = %d", recorder.Code)
	}

	var titles map[string]string
	if err := json.Unmarshal(recorder.Body.Bytes(), &titles); err != nil {
		t.Fatal(err)
	}
	if len(titles) != 1 || titles["mariokartwii"] != "Mario Kart Wii" {
		t.Fatalf("titles = %v", titles)
	}
}
