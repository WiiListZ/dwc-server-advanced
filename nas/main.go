package nas

import (
	"context"
	"crypto/tls"
	"dwc-server-advanced/api"
	"dwc-server-advanced/common"
	"dwc-server-advanced/gamestats"
	"dwc-server-advanced/logging"
	"dwc-server-advanced/race"
	"dwc-server-advanced/sake"
	"html"
	"net/http"
	"regexp"
	"strconv"
	"time"

	"github.com/logrusorgru/aurora/v3"
)

var (
	serverName           string
	server, tlsServer    *http.Server
	payloadServerAddress string
)

var (
	authMux      = http.NewServeMux()
	dlsMux       = http.NewServeMux()
	sakeMux      = http.NewServeMux()
	gamestatsMux = http.NewServeMux()
	raceMux      = http.NewServeMux()
)

var hostMuxes = map[*regexp.Regexp]*http.ServeMux{
	regexp.MustCompile(`^(nas|naswii)\.`):                         authMux,
	regexp.MustCompile(`^dls1\.`):                                 dlsMux,
	regexp.MustCompile(`(\.|^)gamestats2?\.(gs\.|gamespy\.com$)`): gamestatsMux,
	regexp.MustCompile(`(\.|^)sake\.(gs\.|gamespy\.com$)`):        sakeMux,
	regexp.MustCompile(`(\.|^)race\.(gs\.|gamespy\.com$)`):        raceMux,
}

// maxGameRequestBody limits what a game may send in one request. The largest
// legitimate body is a ghost upload, which stays far below this.
const maxGameRequestBody = 4 << 20

func StartServer(reload bool) {
	// Get config
	config := common.GetConfig()
	serverName = config.ServerName
	address := *config.NASAddress + ":" + config.NASPort
	payloadServerAddress = config.PayloadServerAddress

	err := CacheProfanityFile()
	if err != nil {
		logging.Info("NAS", err)
	}

	server = &http.Server{
		Addr:        address,
		Handler:     http.HandlerFunc(handleRequest),
		IdleTimeout: 20 * time.Second,
		ReadTimeout: 10 * time.Second,
	}

	authMux.HandleFunc("/ac", handleAuthAccountEndpoint)
	authMux.HandleFunc("/pr", handleAuthProfanityEndpoint)

	dlsMux.HandleFunc("/download", handleDownloadEndpoint)

	if payloadServerAddress != "" {
		// Forward the request to the payload server
		authMux.HandleFunc("/payload", forwardPayloadRequest)
		authMux.HandleFunc("/payload/", forwardPayloadRequest)
	} else {
		authMux.HandleFunc("/payload", handlePayloadRequest)
	}

	for i := 0; i <= 9; i++ {
		authMux.HandleFunc("/w"+strconv.Itoa(i), downloadStage1)
	}

	authMux.HandleFunc("/nastest.jsp", handleNASTest)

	http.HandleFunc("GET conntest.nintendowifi.net/", handleConnectionTest)

	api.RegisterHandlers(http.DefaultServeMux)
	sake.RegisterHandlers(sakeMux)
	race.RegisterHandlers(raceMux)
	gamestatsMux.HandleFunc("/", gamestats.HandleWebRequest)

	http.HandleFunc("/", handleRootOrUnknown)
	authMux.HandleFunc("/", handleUnknown)
	sakeMux.HandleFunc("/", handleUnknown)
	raceMux.HandleFunc("/", handleUnknown)

	go listenAndServe()
	if config.EnableHTTPS {
		tlsServer = &http.Server{
			Addr:        *config.NASAddressHTTPS + ":" + config.NASPortHTTPS,
			Handler:     http.HandlerFunc(handleTLSRequest),
			IdleTimeout: server.IdleTimeout,
			ReadTimeout: server.ReadTimeout,
		}

		go func() {
			if setupTLS(config) {
				listenAndServeTLS()
			} else {
				logging.Error("NAS-TLS", "HTTPS is unavailable; HTTP and the web panel remain available. Add the configured certificate files and restart the server.")
			}
		}()
	}
}

func Shutdown() {
	if server == nil {
		return
	}

	ctx, release := context.WithTimeout(context.Background(), 10*time.Second)
	defer release()

	api.StopEventStreams()
	if tlsServer != nil {
		if err := tlsServer.Shutdown(ctx); err != nil {
			logging.Error("NAS-TLS", "Error on HTTPS shutdown:", err)
		}
	}

	err := server.Shutdown(ctx)
	if err != nil {
		logging.Error("NAS", "Error on HTTP shutdown:", err)
	}
}

// handleTLSRequest marks requests that arrived over HTTPS. The TLS layer is a
// custom one, so net/http cannot see it, and the panel needs to know in order
// to set secure cookies.
func handleTLSRequest(w http.ResponseWriter, r *http.Request) {
	if r.TLS == nil {
		r.TLS = &tls.ConnectionState{HandshakeComplete: true}
	}
	handleRequest(w, r)
}

func handleRequest(w http.ResponseWriter, r *http.Request) {
	// Check for host-specific muxes
	for regex, mux := range hostMuxes {
		if regex.MatchString(r.Host) {
			r.Body = http.MaxBytesReader(w, r.Body, maxGameRequestBody)
			mux.ServeHTTP(w, r)
			return
		}
	}

	http.DefaultServeMux.ServeHTTP(w, r)
}

func getModuleName(r *http.Request) string {
	return "NAS:" + r.RemoteAddr
}

func handleRootOrUnknown(w http.ResponseWriter, r *http.Request) {
	if r.URL.Path == "/" {
		api.HandleRoot(w, r)
		return
	}

	handleUnknown(w, r)
}

func replyHTTPError(w http.ResponseWriter, errorCode int, errorString string) {
	response := "<html>\n" +
		"<head><title>" + html.EscapeString(errorString) + "</title></head>\n" +
		"<body>\n" +
		"<center><h1>" + html.EscapeString(errorString) + "</h1></center>\n" +
		"<hr><center>" + html.EscapeString(serverName) + "</center>\n" +
		"</body>\n" +
		"</html>\n"

	w.Header().Set("Content-Type", "text/html")
	w.Header().Set("Content-Length", strconv.Itoa(len(response)))
	w.Header().Set("Connection", "close")
	w.Header().Set("Server", "Nintendo")
	w.WriteHeader(errorCode)
	_, _ = w.Write([]byte(response))
}

func handleUnknown(w http.ResponseWriter, r *http.Request) {
	logging.Info(getModuleName(r), "Unknown request:", aurora.Yellow(r.Method), aurora.Cyan(r.Host+r.URL.Path))
	replyHTTPError(w, http.StatusNotFound, "404 Not Found")
}

func handleNASTest(w http.ResponseWriter, r *http.Request) {
	response := "" +
		"<html>\n" +
		"<body>\n" +
		"</br>AuthServer is up</br> \n" +
		"\n" +
		"</body>\n" +
		"</html>\n"

	w.Header().Set("Content-Type", "text/html;charset=ISO-8859-1")
	w.Header().Set("Content-Length", strconv.Itoa(len(response)))
	w.Header().Set("Connection", "close")
	w.Header().Set("NODE", "authserver-service.authserver.svc.cluster.local")
	w.Header().Set("Server", "Nintendo")

	w.WriteHeader(200)
	_, _ = w.Write([]byte(response))
}
