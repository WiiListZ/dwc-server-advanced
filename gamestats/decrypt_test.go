package gamestats

import "testing"

func TestDecryptMessage(t *testing.T) {
	encrypt := func(message string) string {
		out := []byte(message)
		for i := range out {
			out[i] ^= "GameSpy3D"[i%9]
		}
		return string(out)
	}

	first, second := `\auth\\gamename\mariokartwii`, `\ka\`
	encrypted := encrypt(first) + `\final\` + encrypt(second) + `\final\`
	if got, want := decryptMessage([]byte(encrypted)), first+`\final\`+second+`\final\`; got != want {
		t.Errorf("got %q, want %q", got, want)
	}

	// The end of one marker used to be read past the buffer
	for _, data := range []string{"", `\final\`, `\final\final\`, `\final\\final\`, "x"} {
		decryptMessage([]byte(data))
	}
}
