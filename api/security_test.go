package api

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestAttemptLimiter(t *testing.T) {
	limiter := newAttemptLimiter(3, time.Minute)
	now := time.Unix(1000, 0)

	for i := 1; i <= 3; i++ {
		if limiter.retryAfter("a", now) != 0 {
			t.Fatalf("blocked before attempt %d", i)
		}
		if reached := limiter.add("a", now); reached != (i == 3) {
			t.Errorf("attempt %d: limit reached = %v", i, reached)
		}
	}
	if wait := limiter.retryAfter("a", now.Add(20*time.Second)); wait != 40*time.Second {
		t.Errorf("wait = %s, want 40s", wait)
	}
	if limiter.retryAfter("b", now) != 0 {
		t.Error("another key must not be blocked")
	}
	if limiter.retryAfter("a", now.Add(time.Minute)) != 0 {
		t.Error("still blocked after the window")
	}

	limiter.clear("a")
	if limiter.retryAfter("a", now) != 0 {
		t.Error("still blocked after a successful login")
	}
}

func TestAttemptLimiterMemory(t *testing.T) {
	limiter := newAttemptLimiter(3, time.Minute)
	now := time.Unix(1000, 0)
	for i := 0; i < maxLimiterKeys*2; i++ {
		limiter.add(strings.Repeat("x", i%7)+time.Duration(i).String(), now)
	}
	if len(limiter.attempts) > maxLimiterKeys {
		t.Errorf("%d keys kept", len(limiter.attempts))
	}
}

func TestClientAddress(t *testing.T) {
	for _, test := range []struct {
		remote, forwarded, want string
	}{
		{"203.0.113.5:1234", "", "203.0.113.5"},
		// Only a proxy in the local network may report another address
		{"203.0.113.5:1234", "198.51.100.1", "203.0.113.5"},
		{"127.0.0.1:1234", "198.51.100.1", "198.51.100.1"},
		{"172.18.0.2:1234", "6.6.6.6, 198.51.100.1", "198.51.100.1"},
		{"127.0.0.1:1234", "not an address", "127.0.0.1"},
		{"[::1]:1234", "", "::1"},
	} {
		r := httptest.NewRequest(http.MethodGet, "/", nil)
		r.RemoteAddr = test.remote
		if test.forwarded != "" {
			r.Header.Set("X-Forwarded-For", test.forwarded)
		}
		if got := clientAddress(r); got != test.want {
			t.Errorf("clientAddress(%q, %q) = %q, want %q", test.remote, test.forwarded, got, test.want)
		}
	}
}

func TestClientKeyGroupsIPv6(t *testing.T) {
	key := func(remote string) string {
		r := httptest.NewRequest(http.MethodGet, "/", nil)
		r.RemoteAddr = remote
		return clientKey(r)
	}
	if key("[2001:db8:1:2::1]:1") != key("[2001:db8:1:2:ffff::9]:1") {
		t.Error("addresses of one /64 network must share a key")
	}
	if key("[2001:db8:1:2::1]:1") == key("[2001:db8:1:3::1]:1") {
		t.Error("different networks must not share a key")
	}
}

func TestCrossSiteRequest(t *testing.T) {
	for _, test := range []struct {
		method, site, origin string
		forwardedFor         string
		forwardedHost        string
		blocked              bool
	}{
		{method: http.MethodPost, site: "cross-site", blocked: true},
		{method: http.MethodDelete, site: "cross-site", blocked: true},
		{method: http.MethodPost, site: "same-origin", origin: "https://example.com"},
		{method: http.MethodPost},
		{method: http.MethodGet, site: "cross-site"},
		// Plain HTTP: only Origin is there
		{method: http.MethodPost, origin: "http://example.com"},
		{method: http.MethodPost, origin: "http://EXAMPLE.com:8080"},
		{method: http.MethodPost, origin: "http://evil.example", blocked: true},
		{method: http.MethodPost, origin: "null", blocked: true},
		{method: http.MethodGet, origin: "http://evil.example"},
		// Reverse proxies
		{method: http.MethodPost, origin: "https://wfc.example", forwardedFor: "203.0.113.5"},
		{method: http.MethodPost, origin: "https://wfc.example", forwardedFor: "203.0.113.5", forwardedHost: "wfc.example"},
		{method: http.MethodPost, origin: "https://evil.example", forwardedFor: "203.0.113.5", forwardedHost: "wfc.example", blocked: true},
	} {
		called := false
		handler := protectPanel(func(w http.ResponseWriter, r *http.Request) { called = true })
		r := httptest.NewRequest(test.method, "/api/panel/logout", nil)
		r.RemoteAddr = "127.0.0.1:4000"
		for name, value := range map[string]string{
			"Sec-Fetch-Site":   test.site,
			"Origin":           test.origin,
			"X-Forwarded-For":  test.forwardedFor,
			"X-Forwarded-Host": test.forwardedHost,
		} {
			if value != "" {
				r.Header.Set(name, value)
			}
		}
		w := httptest.NewRecorder()
		handler(w, r)
		if called == test.blocked {
			t.Errorf("%+v: handler called = %v", test, called)
		}
		if test.blocked && w.Code != http.StatusForbidden {
			t.Errorf("%+v: status %d", test, w.Code)
		}
	}
}

func TestNewAccountProblem(t *testing.T) {
	long := strings.Repeat("p", maxPasswordBytes)
	for _, test := range []struct {
		username, password string
		ok                 bool
	}{
		{"Mario_64", "password", true},
		{"Zoë K.", long, true},
		{"", "password", false},
		{"mario", "short", false},
		{"mario", long + "p", false},
		{"<script>", "password", false},
		{"a/b", "password", false},
		{strings.Repeat("u", 65), "password", false},
	} {
		if problem := newAccountProblem(test.username, test.password); (problem == "") != test.ok {
			t.Errorf("newAccountProblem(%q, %d bytes) = %q", test.username, len(test.password), problem)
		}
	}
}

func TestSetupCode(t *testing.T) {
	if len(setupCode()) != 10 || !isSetupCode(" "+strings.ToLower(setupCode())+" ") {
		t.Error("the setup code must be accepted")
	}
	if isSetupCode("") || isSetupCode("AAAAAAAAAA") {
		t.Error("a wrong setup code must be refused")
	}
}

func TestAPISecret(t *testing.T) {
	previous := apiSecret
	defer func() { apiSecret = previous }()

	check := func(configured, sent string, remote string) int {
		apiSecret = configured
		r := httptest.NewRequest(http.MethodPost, "/api/ban", nil)
		r.RemoteAddr = remote
		_, status := checkAPISecret(r, sent)
		return status
	}
	if check("secret", "secret", "192.0.2.1:1") != 0 {
		t.Error("the right secret must be accepted")
	}
	if check("secret", "wrong", "192.0.2.1:1") != http.StatusUnauthorized {
		t.Error("a wrong secret must be refused")
	}
	if check("", "", "192.0.2.1:1") != http.StatusUnauthorized {
		t.Error("an empty secret must never be accepted")
	}
	if check(defaultAPISecret, defaultAPISecret, "192.0.2.1:1") != http.StatusUnauthorized {
		t.Error("the example secret must never be accepted")
	}
	for i := 0; i < 20; i++ {
		check("secret", "wrong", "192.0.2.2:1")
	}
	if check("secret", "secret", "192.0.2.2:1") != http.StatusTooManyRequests {
		t.Error("too many wrong secrets must block the address")
	}
}

func TestBanLengthMinutes(t *testing.T) {
	if got := banLengthMinutes(1, 2, 3); got != 24*60+123 {
		t.Errorf("got %d minutes", got)
	}
	if got := banLengthMinutes(1<<63, 1<<63, 1<<63); got != maxBanMinutes {
		t.Errorf("got %d minutes, want the maximum", got)
	}
}
