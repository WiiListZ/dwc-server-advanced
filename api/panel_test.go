package api

import (
	"strings"
	"testing"
)

// Browsers turn every newline into \n before they compare a script with the
// policy, so a page built on Windows must get the same hash.
func TestContentSecurityPolicyNewlines(t *testing.T) {
	const page = "<head>\n<script>\nlet a = 1\n</script>\n</head>"
	want := contentSecurityPolicy(page, "'self'")
	if !strings.Contains(want, "'sha256-") {
		t.Fatalf("no script hash in %q", want)
	}
	for _, newline := range []string{"\r\n", "\r"} {
		if got := contentSecurityPolicy(strings.ReplaceAll(page, "\n", newline), "'self'"); got != want {
			t.Errorf("newline %q: got %q, want %q", newline, got, want)
		}
	}
}

func TestContentSecurityPolicyForbidsOtherScripts(t *testing.T) {
	policy := contentSecurityPolicy("<p>no script</p>", "'self'")
	if strings.Contains(policy, "sha256") {
		t.Errorf("hash without a script: %q", policy)
	}
	for _, directive := range strings.Split(policy, ";") {
		if strings.HasPrefix(strings.TrimSpace(directive), "script-src") && strings.Contains(directive, "unsafe") {
			t.Errorf("unsafe scripts allowed: %q", directive)
		}
	}
}
