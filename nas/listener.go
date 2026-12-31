package nas

import (
	"bufio"
	"dwc-server-advanced/logging"
	"errors"
	"io"
	"net"
	"net/http"
	"os"
	"strings"

	"github.com/logrusorgru/aurora/v3"
)

type httpListener struct {
	net.Listener
}

type nasInConn struct {
	net.Conn
	in io.Reader
}

func (c nasInConn) Read(b []byte) (int, error) { return c.in.Read(b) }

func (c nasInConn) Close() error {
	err := c.Conn.Close()
	if closer, ok := c.in.(io.Closer); ok {
		_ = closer.Close()
	}
	return err
}

func (l *httpListener) Accept() (net.Conn, error) {
	conn, err := l.Listener.Accept()
	if err != nil {
		return nil, err
	}

	pr, pw := io.Pipe()
	go func() {
		r := bufio.NewReader(conn)
		if err := filterDuplicateHost(pw, r); err != nil {
			_ = pw.CloseWithError(err)
			return
		}
		_, err := io.Copy(pw, r)
		_ = pw.CloseWithError(err)
	}()
	return &nasInConn{
		Conn: conn,
		in:   pr,
	}, nil
}

func listenAndServe() {
	logging.Notice("NAS", "Starting HTTP server on", aurora.BrightCyan(server.Addr))

	l, err := net.Listen("tcp", server.Addr)
	if err != nil {
		// Without this port neither the games nor the web panel can work
		logging.Error("NAS", "Cannot start the HTTP server on", aurora.BrightCyan(server.Addr).String()+":", err)
		logging.Error("NAS", "Check that no other program uses this port and that the server may open it")
		os.Exit(1)
	}
	listener := &httpListener{Listener: l}

	defer func() {
		// Already closed after a regular shutdown
		_ = listener.Close()
	}()

	err = server.Serve(listener)
	if err != nil && !errors.Is(err, http.ErrServerClosed) {
		logging.Error("NAS", "HTTP server stopped:", err)
		os.Exit(1)
	}
}

type tlsListener struct {
	net.Listener
}

func (l *tlsListener) Accept() (net.Conn, error) {
	conn, err := l.Listener.Accept()
	if err != nil {
		return nil, err
	}

	tlsConn := tlsConnection{
		Conn: conn,
	}

	pr, pw := io.Pipe()
	go func() {
		r := bufio.NewReader(&tlsConn)
		if err := filterDuplicateHost(pw, r); err != nil {
			logging.Error("NAS-TLS:"+conn.RemoteAddr().String(), "Failed to read HTTPS request:", err)
			_ = pw.CloseWithError(err)
			return
		}
		_, err := io.Copy(pw, r)
		_ = pw.CloseWithError(err)
	}()
	return &nasInConn{
		Conn: &tlsConn,
		in:   pr,
	}, nil
}

func listenAndServeTLS() {
	logging.Notice("NAS", "Starting HTTPS server on", aurora.BrightCyan(tlsServer.Addr))

	l, err := net.Listen("tcp", tlsServer.Addr)
	if err != nil {
		logging.Error("NAS-TLS", "Cannot start HTTPS listener:", err)
		return
	}
	listener := &tlsListener{Listener: l}

	defer func() {
		// Already closed after a regular shutdown
		_ = listener.Close()
	}()

	err = tlsServer.Serve(listener)
	if err != nil && !errors.Is(err, http.ErrServerClosed) {
		logging.Error("NAS-TLS", "HTTPS listener stopped:", err)
	}
}

// maxHTTPLine and maxHTTPHeader keep a client from filling the memory with a
// line, or a header, that never ends.
const (
	maxHTTPLine   = 64 << 10
	maxHTTPHeader = 256 << 10
)

var errHTTPHeaderTooLong = errors.New("HTTP header too long")

// readHTTPLine reads one line, including its line break.
func readHTTPLine(r *bufio.Reader) (string, error) {
	var line []byte
	for {
		part, err := r.ReadSlice('\n')
		line = append(line, part...)
		if len(line) > maxHTTPLine {
			return "", errHTTPHeaderTooLong
		}
		if errors.Is(err, bufio.ErrBufferFull) {
			continue
		}
		return string(line), err
	}
}

// filterDuplicateHost wraps a net.Conn and filters out duplicate Host headers from the HTTP request,
// making the invalid requests sent by DWC acceptable to the standard library's HTTP server.
func filterDuplicateHost(w *io.PipeWriter, r *bufio.Reader) error {
	// Read the first line of the HTTP request
	line, err := readHTTPLine(r)
	_, errPipe := w.Write([]byte(line))
	if err != nil || errPipe != nil {
		if errPipe != nil {
			return errPipe
		}
		return err
	}

	// Is this an HTTP request we handle?
	if !strings.HasSuffix(line, "HTTP/1.1\r\n") {
		return nil
	}

	// Iterate through the HTTP headers and remove any duplicate Host headers
	hostSeen := false
	headerSize := 0
	for errPipe == nil {
		line, err = readHTTPLine(r)
		if errors.Is(err, errHTTPHeaderTooLong) {
			return err
		}
		headerSize += len(line)
		if headerSize > maxHTTPHeader {
			return errHTTPHeaderTooLong
		}
		if err != nil || line == "\r\n" || line == "\n" {
			_, errPipe = w.Write([]byte(line))
			break
		}

		if strings.HasPrefix(strings.ToLower(line), "host:") {
			if hostSeen {
				continue
			}
			hostSeen = true
		}
		_, errPipe = w.Write([]byte(line))
	}
	return errPipe
}
