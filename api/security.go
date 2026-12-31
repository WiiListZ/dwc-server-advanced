package api

import (
	"crypto/rand"
	"crypto/subtle"
	"dwc-server-advanced/logging"
	"math"
	"net"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode"
	"unicode/utf8"

	"golang.org/x/crypto/bcrypt"
)

const (
	// maxPasswordBytes is the longest password bcrypt accepts.
	maxPasswordBytes = 72

	// defaultAPISecret is the value shipped in config_example.yml. It is public,
	// so it never gives access to anything.
	defaultAPISecret = "change-me-to-a-long-random-secret"

	maxAPIRequestBody = 64 << 10

	// securityEventInterval groups repeated security events of one client.
	securityEventInterval = time.Minute
)

// attemptLimiter counts attempts per key and refuses more than limit of them
// within one window.
type attemptLimiter struct {
	limit  int
	window time.Duration

	mutex    sync.Mutex
	attempts map[string]*attemptCount
}

type attemptCount struct {
	count int
	reset time.Time
}

const maxLimiterKeys = 10000

func newAttemptLimiter(limit int, window time.Duration) *attemptLimiter {
	return &attemptLimiter{limit: limit, window: window, attempts: map[string]*attemptCount{}}
}

// retryAfter returns how long the key stays blocked, or 0.
func (l *attemptLimiter) retryAfter(key string, now time.Time) time.Duration {
	l.mutex.Lock()
	defer l.mutex.Unlock()

	attempt, ok := l.attempts[key]
	if !ok || !now.Before(attempt.reset) || attempt.count < l.limit {
		return 0
	}
	return attempt.reset.Sub(now)
}

// add counts one attempt and reports whether the key has just reached the limit.
func (l *attemptLimiter) add(key string, now time.Time) bool {
	l.mutex.Lock()
	defer l.mutex.Unlock()

	attempt, ok := l.attempts[key]
	if !ok || !now.Before(attempt.reset) {
		if len(l.attempts) >= maxLimiterKeys {
			l.dropExpired(now)
		}
		attempt = &attemptCount{reset: now.Add(l.window)}
		l.attempts[key] = attempt
	}
	attempt.count++
	return attempt.count == l.limit
}

func (l *attemptLimiter) clear(key string) {
	l.mutex.Lock()
	defer l.mutex.Unlock()
	delete(l.attempts, key)
}

// dropExpired frees memory. When every key is still active the table is
// emptied, because a client with that many addresses is not stopped by it.
func (l *attemptLimiter) dropExpired(now time.Time) {
	for key, attempt := range l.attempts {
		if !now.Before(attempt.reset) {
			delete(l.attempts, key)
		}
	}
	if len(l.attempts) >= maxLimiterKeys {
		l.attempts = map[string]*attemptCount{}
	}
}

var (
	// Failed logins of one address against one username, and against any.
	loginLimiter        = newAttemptLimiter(10, 5*time.Minute)
	loginAddressLimiter = newAttemptLimiter(40, 5*time.Minute)

	registerLimiter  = newAttemptLimiter(5, time.Hour)
	setupLimiter     = newAttemptLimiter(10, 5*time.Minute)
	linkStartLimiter = newAttemptLimiter(5, 10*time.Minute)
	linkCodeLimiter  = newAttemptLimiter(5, 10*time.Minute)
	apiSecretLimiter = newAttemptLimiter(20, 5*time.Minute)
)

// clientAddress returns the address of the visitor without the port. Behind a
// reverse proxy on this machine or in the local network, that is the last
// address the proxy added to X-Forwarded-For.
func clientAddress(r *http.Request) string {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		host = r.RemoteAddr
	}
	ip := net.ParseIP(host)
	if ip == nil {
		return host
	}

	if ip.IsLoopback() || ip.IsPrivate() {
		forwarded := strings.Split(strings.Join(r.Header.Values("X-Forwarded-For"), ","), ",")
		if real := net.ParseIP(strings.TrimSpace(forwarded[len(forwarded)-1])); real != nil {
			ip = real
		}
	}
	return ip.String()
}

// clientKey groups the addresses one visitor can choose from: an IPv6
// customer usually owns a whole /64 network.
func clientKey(r *http.Request) string {
	address := clientAddress(r)
	ip := net.ParseIP(address)
	if ip == nil || ip.To4() != nil {
		return address
	}
	return ip.Mask(net.CIDRMask(64, 128)).String()
}

func writeTooManyAttempts(w http.ResponseWriter, wait time.Duration) {
	seconds := int(math.Ceil(wait.Seconds()))
	w.Header().Set("Retry-After", strconv.Itoa(seconds))
	minutes := (seconds + 59) / 60
	unit := " minutes"
	if minutes == 1 {
		unit = " minute"
	}
	writePanelError(w, http.StatusTooManyRequests, "too many attempts, try again in "+strconv.Itoa(minutes)+unit)
}

// requestIsHTTPS is true when the visitor uses HTTPS, on this server or on the
// reverse proxy in front of it.
func requestIsHTTPS(r *http.Request) bool {
	return r.TLS != nil || strings.EqualFold(strings.TrimSpace(r.Header.Get("X-Forwarded-Proto")), "https")
}

// unknownAccountHash is checked when the username does not exist, so the answer
// takes as long as for a wrong password and usernames cannot be probed.
var unknownAccountHash = sync.OnceValue(func() []byte {
	hash, err := bcrypt.GenerateFromPassword([]byte(randomSetupCode()), bcrypt.DefaultCost)
	if err != nil {
		return nil
	}
	return hash
})

// newAccountProblem checks the credentials of an account that is about to be
// created. It returns "" when they are fine.
func newAccountProblem(username, password string) string {
	switch {
	case username == "":
		return "username required"
	case len(username) > 64:
		return "username too long"
	case !utf8.ValidString(username):
		return "username contains invalid characters"
	case len(password) < 8:
		return "password must be at least 8 characters"
	case len(password) > maxPasswordBytes:
		return "password must be at most 72 characters"
	}
	for _, r := range username {
		if !unicode.IsLetter(r) && !unicode.IsDigit(r) && !strings.ContainsRune(" ._-", r) {
			return "username may only contain letters, digits, spaces, dots, dashes and underscores"
		}
	}
	return ""
}

// setupCode protects the creation of the owner account: whoever reaches a new
// server first must also be able to read its console.
var setupCode = sync.OnceValue(randomSetupCode)

func randomSetupCode() string {
	// Without 0/O and 1/I, which are easy to confuse
	const letters = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
	random := make([]byte, 10)
	if _, err := rand.Read(random); err != nil {
		panic(err)
	}
	for i, b := range random {
		random[i] = letters[int(b)%len(letters)]
	}
	return string(random)
}

func isSetupCode(code string) bool {
	code = strings.ToUpper(strings.TrimSpace(code))
	return subtle.ConstantTimeCompare([]byte(code), []byte(setupCode())) == 1
}

// announceSetupCode prints the setup code while no owner account exists.
func announceSetupCode() {
	required, err := setupRequired()
	if err != nil || !required {
		return
	}
	logging.Notice("API", "No owner account exists yet. Open /login on this computer to create it, or use this setup code from another one:", setupCode())
}

// protectPanel wraps the handlers of the web panel and refuses requests that
// another website sends through the browser of a logged-in user.
func protectPanel(handler http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")

		if isCrossSiteRequest(r) {
			logging.EventThrottled("panel_request_blocked:"+clientKey(r), securityEventInterval, "panel_request_blocked", map[string]any{
				"reason":     r.Method + " " + r.URL.Path,
				"ip_address": clientAddress(r),
			})
			writePanelError(w, http.StatusForbidden, "cross-site request blocked")
			return
		}
		handler(w, r)
	}
}

func isCrossSiteRequest(r *http.Request) bool {
	switch r.Method {
	case http.MethodGet, http.MethodHead, http.MethodOptions:
		return false
	}
	if site := r.Header.Get("Sec-Fetch-Site"); site != "" {
		return site == "cross-site"
	}

	// Browsers only send Sec-Fetch-Site to HTTPS and localhost. Origin is also
	// sent over plain HTTP, and names the website the request comes from.
	origin := r.Header.Get("Origin")
	if origin == "" {
		return false
	}
	source, err := url.Parse(origin)
	if err != nil || source.Hostname() == "" {
		return true
	}
	for _, host := range []string{r.Host, r.Header.Get("X-Forwarded-Host")} {
		if strings.EqualFold(source.Hostname(), hostWithoutPort(host)) {
			return false
		}
	}

	// A reverse proxy that does not pass the public host on hides the host the
	// browser used, so the origin cannot be judged.
	return !behindProxy(r) || r.Header.Get("X-Forwarded-Host") != ""
}

func hostWithoutPort(host string) string {
	if parsed, err := url.Parse("//" + host); err == nil {
		return parsed.Hostname()
	}
	return host
}

// behindProxy reports whether a reverse proxy on this machine or on the local
// network forwarded the request.
func behindProxy(r *http.Request) bool {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		host = r.RemoteAddr
	}
	ip := net.ParseIP(host)
	return ip != nil && (ip.IsLoopback() || ip.IsPrivate()) && r.Header.Get("X-Forwarded-For") != ""
}

// apiSecretUsable is false for an empty secret and for the example value.
func apiSecretUsable(secret string) bool {
	return secret != "" && secret != defaultAPISecret
}

// checkAPISecret verifies the secret of /api/ban, /api/unban and /api/kick. It
// returns the status code to answer with, or 0 when the secret is right.
func checkAPISecret(r *http.Request, secret string) (string, int) {
	key := clientKey(r)
	now := time.Now()
	if apiSecretLimiter.retryAfter(key, now) > 0 {
		return "Too many requests with a wrong API secret", http.StatusTooManyRequests
	}

	if apiSecretUsable(apiSecret) && subtle.ConstantTimeCompare([]byte(secret), []byte(apiSecret)) == 1 {
		return "", 0
	}

	apiSecretLimiter.add(key, now)
	logging.EventThrottled("api_secret_rejected:"+key, securityEventInterval, "api_secret_rejected", map[string]any{
		"endpoint":   r.URL.Path,
		"ip_address": clientAddress(r),
	})
	return "Invalid API secret in request", http.StatusUnauthorized
}

// maxBanMinutes is 100 years. Longer bans are shortened to it, because the
// expiry date would overflow.
const maxBanMinutes = 100 * 365 * 24 * 60

func banLengthMinutes(days, hours, minutes uint64) uint64 {
	return min(min(days, maxBanMinutes)*24*60+min(hours, maxBanMinutes)*60+min(minutes, maxBanMinutes), maxBanMinutes)
}
