package main

import (
	"dwc-server-advanced/api"
	"dwc-server-advanced/common"
	"dwc-server-advanced/database"
	"dwc-server-advanced/gamestats"
	"dwc-server-advanced/gpcm"
	"dwc-server-advanced/gpsp"
	"dwc-server-advanced/logging"
	"dwc-server-advanced/nas"
	"dwc-server-advanced/natneg"
	"dwc-server-advanced/qr2"
	"dwc-server-advanced/race"
	"dwc-server-advanced/sake"
	"dwc-server-advanced/serverbrowser"
	"errors"
	"fmt"
	"io"
	"net"
	"net/rpc"
	"os"
	"os/exec"
	"os/signal"
	"strconv"
	"sync"
	"sync/atomic"
	"syscall"
	"time"

	"github.com/logrusorgru/aurora/v3"
)

var (
	config common.Config

	// launchArgs are the command line arguments without --dir, used to
	// restart the server after an update.
	launchArgs []string
)

func main() {
	for _, arg := range os.Args[1:] {
		if arg == "--version" || arg == "-v" {
			fmt.Println("dwc-server-advanced", common.Version)
			return
		}
	}

	args := chdirToDataDir(os.Args[1:])
	launchArgs = args
	if len(args) > 0 && args[0] == "--generate-https" {
		if err := nas.GenerateHTTPSCertificates(common.GetConfig()); err != nil {
			fmt.Fprintln(os.Stderr, "HTTPS certificate generation incomplete:", err)
			os.Exit(1)
		}
		fmt.Println("HTTPS certificate files are ready.")
		return
	}
	api.SetHTTPSCertificateGenerator(nas.GenerateHTTPSCertificates)

	if len(args) == 0 || args[0] != "backend" {
		runFirstSetupIfNeeded()
	}

	config = common.GetConfig()
	logging.SetLevel(*config.LogLevel)

	// Separate frontend and backend into two separate processes.
	// This is to allow restarting the backend without closing all connections.
	noSignal := false
	noReload := false

	if len(args) > 1 {
		for _, arg := range args[1:] {
			switch arg {
			case "--nosignal":
				noSignal = true
			case "--noreload":
				noReload = true
			}
		}
	}

	// Start the backend instead of the frontend if the first argument is "backend"
	if len(args) > 0 && args[0] == "backend" {
		backendMain(noSignal, noReload)
	} else {
		frontendMain(noSignal, len(args) > 0 && args[0] == "frontend")
	}
}

type RPCPacket struct {
	Server  string
	Index   uint64
	Address string
	Data    []byte
}

// startEventLog updates the tables, before any server uses them, and stores
// every event of the activity log in the database.
func startEventLog() {
	eventDB := database.Start(config)
	eventDB.UpdateTables()
	if err := eventDB.UpdatePanelTables(); err != nil {
		logging.Error("BACKEND", "Failed to update the database tables:", err)
		panic(err)
	}
	eventDB.RecordEvents()
}

// backendMain starts all the servers and creates an RPC server to communicate with the frontend
func backendMain(noSignal, noReload bool) {
	config.RegisterWebhooks()

	err := os.Mkdir("state", 0755)
	if err != nil && !os.IsExist(err) {
		panic(err)
	}

	sigExit := make(chan os.Signal, 1)
	signal.Notify(sigExit, syscall.SIGINT, syscall.SIGTERM)

	if err := logging.SetOutput(config.LogOutput); err != nil {
		logging.Error("BACKEND", err)
	}

	common.ShouldNotError(rpc.Register(&RPCPacket{}))

	address := config.BackendAddress

	l, err := net.Listen("tcp", address)
	if err != nil {
		logging.Error("BACKEND", "Failed to listen on", aurora.BrightCyan(address))
		panic(err)
	}

	common.ConnectFrontend()
	api.SetDocumentation(embeddedDocs)

	uuid := ""
	if !noReload {
		uuid = loadUuidFile()
	}

	reload, err := common.VerifyState(uuid)
	common.ShouldNotError(err)

	wg := &sync.WaitGroup{}
	startEventLog()

	actions := []func(bool){nas.StartServer, gpcm.StartServer, qr2.StartServer, gpsp.StartServer, serverbrowser.StartServer, race.StartServer, sake.StartServer, natneg.StartServer, api.StartServer, gamestats.StartServer}
	wg.Add(len(actions))
	for _, action := range actions {
		go func(ac func(bool)) {
			defer wg.Done()
			ac(reload)
		}(action)
	}

	// Wait for all servers to start
	wg.Wait()

	logging.Event("backend_started", map[string]any{"version": common.Version})

	go func() {
		for {
			conn, err := l.Accept()
			if err != nil {
				logging.Error("BACKEND", "Failed to accept connection on", aurora.BrightCyan(address), ":", err)
				time.Sleep(acceptRetryDelay)
				continue
			}

			go rpc.ServeConn(conn)
		}
	}()

	logging.Notice("BACKEND", "Listening on", aurora.BrightCyan(address))

	common.ShouldNotError(common.Ready())

	// Wait for a signal to shutdown
	<-sigExit

	if noSignal {
		select {}
	}

	stateUuid, err := common.Shutdown()
	common.ShouldNotError(err)

	common.ShouldNotError((&RPCPacket{}).Shutdown(stateUuid, &struct{}{}))
}

func loadUuidFile() string {
	stateFile, err := os.Open("state/uuid.txt")
	if err != nil {
		return ""
	}

	defer func() {
		common.ShouldNotError(stateFile.Close())
	}()

	uuid, err := io.ReadAll(stateFile)
	if err != nil {
		logging.Error("BACKEND", "Failed to read state file:", err)
		return ""
	}

	return string(uuid)
}

// RPCPacket.NewConnection is called by the frontend to notify the backend of a new connection
func (r *RPCPacket) NewConnection(args RPCPacket, _ *struct{}) error {
	defer logging.RecoverPacket(args.Server, args.Address)

	switch args.Server {
	case "serverbrowser":
		serverbrowser.NewConnection(args.Index, args.Address)
	case "gpcm":
		gpcm.NewConnection(args.Index, args.Address)
	case "gpsp":
		gpsp.NewConnection(args.Index, args.Address)
	case "gamestats":
		gamestats.NewConnection(args.Index, args.Address)
	}

	return nil
}

// RPCPacket.HandlePacket is called by the frontend to forward a packet to the backend
func (r *RPCPacket) HandlePacket(args RPCPacket, _ *struct{}) error {
	defer logging.RecoverPacket(args.Server, args.Address)

	switch args.Server {
	case "serverbrowser":
		serverbrowser.HandlePacket(args.Index, args.Data, args.Address)
	case "gpcm":
		gpcm.HandlePacket(args.Index, args.Data)
	case "gpsp":
		gpsp.HandlePacket(args.Index, args.Data)
	case "gamestats":
		gamestats.HandlePacket(args.Index, args.Data)
	}

	return nil
}

// RPCPacket.CloseConnection is called by the frontend to notify the backend of a closed connection
func (r *RPCPacket) CloseConnection(args RPCPacket, _ *struct{}) error {
	defer logging.RecoverPacket(args.Server, args.Address)

	switch args.Server {
	case "serverbrowser":
		serverbrowser.CloseConnection(args.Index)
	case "gpcm":
		gpcm.CloseConnection(args.Index)
	case "gpsp":
		gpsp.CloseConnection(args.Index)
	case "gamestats":
		gamestats.CloseConnection(args.Index)
	}

	return nil
}

// RPCPacket.Shutdown is called by the frontend to shutdown the backend
func (r *RPCPacket) Shutdown(stateUuid string, _ *struct{}) error {
	logging.EventSynced("backend_stopped", map[string]any{"version": common.Version})

	if stateUuid == "" {
		os.Exit(0)
		return nil
	}

	wg := &sync.WaitGroup{}
	actions := []func(){nas.Shutdown, gpcm.Shutdown, qr2.Shutdown, gpsp.Shutdown, serverbrowser.Shutdown, race.Shutdown, sake.Shutdown, natneg.Shutdown, api.Shutdown, gamestats.Shutdown}
	wg.Add(len(actions))
	for _, action := range actions {
		go func(ac func()) {
			defer wg.Done()
			ac()
		}(action)
	}

	wg.Wait()

	stateFile, err := os.OpenFile("state/uuid.txt", os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0644)
	if err != nil {
		panic(err)
	}

	_, err = stateFile.WriteString(stateUuid)
	if err != nil {
		panic(err)
	}

	err = stateFile.Close()
	if err != nil {
		panic(err)
	}

	os.Exit(0)
	return nil
}

type serverInfo struct {
	rpcName  string
	protocol string
	port     int
}

type RPCFrontendPacket struct {
	Server string
	Index  uint64
	Data   []byte
}

var (
	rpcClient *rpc.Client

	// This mutex could be locked for a very long time, don't use deadlock detection
	rpcMutex   sync.Mutex
	rpcWaiting atomic.Bool

	rpcBusyCount sync.WaitGroup
	backendReady = make(chan struct{})
	frontendUuid string

	// Separate from rpcMutex: the backend sends packets while the frontend
	// holds rpcMutex and waits for the backend to finish.
	connectionsMutex sync.Mutex
	connections      = map[string]map[uint64]net.Conn{}

	integrated = false

	// currentBackend is the backend process started by this frontend, if any.
	currentBackend atomic.Pointer[backendProcess]
)

const (
	// acceptRetryDelay avoids a busy loop while the system is out of sockets.
	acceptRetryDelay = 100 * time.Millisecond

	// clientWriteTimeout is how long a client may take to accept a packet
	// before its connection is considered dead.
	clientWriteTimeout = 10 * time.Second

	backendRestartDelay = 10 * time.Second
)

type backendProcess struct {
	cmd *exec.Cmd
	// ready is set once the backend accepts connections.
	ready atomic.Bool
	// stopping is set when the backend was asked to exit.
	stopping atomic.Bool
}

// expectBackendExit marks the coming exit of the backend as intended.
func expectBackendExit() {
	if process := currentBackend.Load(); process != nil {
		process.stopping.Store(true)
	}
}

// isBackendGone reports whether an RPC error only says that the backend exited
// before it could reply, which is what a shutdown request makes it do.
func isBackendGone(err error) bool {
	if errors.Is(err, rpc.ErrShutdown) || errors.Is(err, io.EOF) || errors.Is(err, io.ErrUnexpectedEOF) {
		return true
	}
	var netErr *net.OpError
	return errors.As(err, &netErr)
}

func addConnection(server string, index uint64, conn net.Conn) {
	connectionsMutex.Lock()
	defer connectionsMutex.Unlock()
	if connections[server] == nil {
		connections[server] = map[uint64]net.Conn{}
	}
	connections[server][index] = conn
}

func getConnection(server string, index uint64) net.Conn {
	connectionsMutex.Lock()
	defer connectionsMutex.Unlock()
	return connections[server][index]
}

// removeConnection reports whether conn was still registered.
func removeConnection(server string, index uint64, conn net.Conn) bool {
	connectionsMutex.Lock()
	defer connectionsMutex.Unlock()
	if connections[server][index] != conn {
		return false
	}
	delete(connections[server], index)
	return true
}

func closeAllConnections() {
	connectionsMutex.Lock()
	defer connectionsMutex.Unlock()
	for _, server := range connections {
		for index, conn := range server {
			_ = conn.Close()
			delete(server, index)
		}
	}
}

// frontendMain starts the backend process and communicates with it using RPC
func frontendMain(noSignal, noBackend bool) {
	rpcWaiting.Store(false)

	integrated = !noBackend

	sigExit := make(chan os.Signal, 1)
	signal.Notify(sigExit, syscall.SIGINT, syscall.SIGTERM)

	// Don't allow the frontend to output to a file (there's no reason to)
	logOutput := config.LogOutput
	if logOutput == "StdOutAndFile" {
		logOutput = "StdOut"
	}

	if err := logging.SetOutput(logOutput); err != nil {
		logging.Error("FRONTEND", err)
	}

	rpcMutex.Lock()

	waitForRestartedPort(config.FrontendAddress)
	startFrontendServer()

	if !noBackend {
		go startBackendProcess(false, true)
	} else {
		go waitForBackend()
	}

	servers := []serverInfo{
		{rpcName: "serverbrowser", protocol: "tcp", port: 28910},
		{rpcName: "gpcm", protocol: "tcp", port: 29900},
		{rpcName: "gpsp", protocol: "tcp", port: 29901},
		{rpcName: "gamestats", protocol: "tcp", port: 29920},
	}

	for _, server := range servers {
		go frontendListen(server)
	}

	// Wait for a signal to shutdown
	<-sigExit

	if noSignal {
		select {}
	}

	// If we're waiting for the backend to connect, then don't try to lock the
	// mutex because it's never going to unlock
	expectBackendExit()
	if rpcWaiting.Load() {
		logging.Notice("FRONTEND", "Backend rpcClient is not connected")
		// Nobody can ask this backend to stop anymore, don't leave it behind.
		if process := currentBackend.Load(); process != nil {
			_ = process.cmd.Process.Kill()
		}
		return
	}

	rpcMutex.Lock()
	if rpcClient == nil {
		logging.Notice("FRONTEND", "Backend rpcClient is not connected")
		rpcMutex.Unlock()
		return
	}
	rpcMutex.Unlock()

	logging.Notice("FRONTEND", "Sending RPCPacket.Shutdown")
	if err := rpcClient.Call("RPCPacket.Shutdown", "", nil); err != nil && !isBackendGone(err) {
		logging.Error("FRONTEND", "Failed to shut down backend:", err)
	}
	_ = rpcClient.Close()
}

// startFrontendServer starts the frontend RPC server.
func startFrontendServer() {
	common.ShouldNotError(rpc.Register(&RPCFrontendPacket{}))
	address := config.FrontendAddress

	l, err := net.Listen("tcp", address)
	if err != nil {
		logging.Error("FRONTEND", "Failed to listen on", aurora.BrightCyan(address))
		panic(err)
	}

	logging.Notice("FRONTEND", "Listening on", aurora.BrightCyan(address))

	go func() {
		for {
			conn, err := l.Accept()
			if err != nil {
				logging.Error("FRONTEND", "Failed to accept connection on", aurora.BrightCyan(address))
				time.Sleep(acceptRetryDelay)
				continue
			}

			go rpc.ServeConn(conn)
		}
	}()
}

// startBackendProcess starts the backend process and (optionally) waits for the RPC server to start.
// If wait is true, expects the RPC mutex to be locked.
func startBackendProcess(reload bool, wait bool) {
	exe, err := os.Executable()
	if err != nil {
		logging.Error("FRONTEND", "Failed to get executable path")
		panic(err)
	}

	logging.Info("FRONTEND", "Running from", aurora.BrightCyan(exe))
	if wd, err := os.Getwd(); err == nil {
		logging.Info("FRONTEND", "Server folder", aurora.BrightCyan(wd))
	}

	var cmd *exec.Cmd
	if reload {
		cmd = exec.Command(exe, "backend", "--nosignal")
	} else {
		cmd = exec.Command(exe, "backend", "--noreload", "--nosignal")
	}

	// The backend prints through the frontend, whose console buffer then
	// holds everything the terminal shows.
	cmd.Stdout = io.MultiWriter(os.Stdout, logging.ConsoleWriter())
	cmd.Stderr = io.MultiWriter(os.Stderr, logging.ConsoleWriter())
	err = cmd.Start()
	if err != nil {
		logging.Error("FRONTEND", "Failed to start backend process")
		panic(err)
	}

	process := &backendProcess{cmd: cmd}
	currentBackend.Store(process)
	go watchBackendProcess(process)

	if wait {
		waitForBackend()
	}
}

// watchBackendProcess reacts to a backend that exits on its own.
func watchBackendProcess(process *backendProcess) {
	err := process.cmd.Wait()
	if process.stopping.Load() {
		return
	}

	if process.ready.Load() {
		// Every session is lost with the backend. Exit so that the service
		// manager or the operator starts the server from a clean state.
		logging.Error("FRONTEND", "The backend stopped unexpectedly:", err)
		os.Exit(1)
	}

	// Most often the database is not reachable yet, see the output above.
	logging.Error("FRONTEND", "The backend could not start:", err, "- trying again in", backendRestartDelay)
	time.Sleep(backendRestartDelay)
	if !process.stopping.Load() {
		startBackendProcess(false, false)
	}
}

// waitForBackend waits for the backend to start.
// Expects the RPC mutex to be locked.
func waitForBackend() {
	rpcWaiting.Store(true)
	<-backendReady
	backendReady = make(chan struct{})

	for {
		client, err := rpc.Dial("tcp", config.FrontendBackendAddress)
		if err == nil {
			rpcClient = client
			rpcMutex.Unlock()

			rpcWaiting.Store(false)
			logging.Notice("FRONTEND", "Connected to backend")

			return
		}

		<-time.After(50 * time.Millisecond)
	}
}

// frontendListen listens on the specified port and forwards each packet to the backend
func frontendListen(server serverInfo) {
	address := *config.GameSpyAddress + ":" + strconv.Itoa(server.port)
	l, err := net.Listen(server.protocol, address)
	if err != nil {
		logging.Error("FRONTEND", "Failed to listen on", aurora.BrightCyan(address))
		return
	}

	logging.Notice("FRONTEND", "Listening on", aurora.BrightCyan(address), "for", aurora.BrightCyan(server.rpcName))

	// Increment by 1 for each connection, never decrement. Unlikely to overflow but it doesn't matter if it does.
	count := uint64(0)

	for {
		conn, err := l.Accept()
		if err != nil {
			logging.Error("FRONTEND", "Failed to accept connection on", aurora.BrightCyan(address))
			time.Sleep(acceptRetryDelay)
			continue
		}

		if server.protocol == "tcp" {
			err := conn.(*net.TCPConn).SetKeepAlive(true)
			if err != nil {
				logging.Warn("FRONTEND", "Unable to set keepalive", err.Error())
			}
		}

		count++

		go handleConnection(server, conn, count)
	}
}

// handleConnection forwards packets between the frontend and backend
func handleConnection(server serverInfo, conn net.Conn, index uint64) {
	defer func() {
		_ = conn.Close()
	}()

	rpcMutex.Lock()
	rpcBusyCount.Add(1)
	addConnection(server.rpcName, index, conn)
	rpcMutex.Unlock()

	err := rpcClient.Call("RPCPacket.NewConnection", RPCPacket{Server: server.rpcName, Index: index, Address: conn.RemoteAddr().String(), Data: []byte{}}, nil)

	rpcBusyCount.Done()

	if err != nil {
		logging.Error("FRONTEND", "Failed to forward new connection to backend:", err)
		removeConnection(server.rpcName, index, conn)
		return
	}

	// The RPC call returns once the packet is handled, so the buffer is free
	// again for the next read.
	buffer := make([]byte, 1024)
	for {
		n, err := conn.Read(buffer)
		if err != nil {
			break
		}

		if n == 0 {
			continue
		}

		rpcMutex.Lock()
		rpcBusyCount.Add(1)
		rpcMutex.Unlock()

		// Forward the packet to the backend
		err = rpcClient.Call("RPCPacket.HandlePacket", RPCPacket{Server: server.rpcName, Index: index, Address: conn.RemoteAddr().String(), Data: buffer[:n]}, nil)

		rpcBusyCount.Done()

		if err != nil {
			logging.Error("FRONTEND", "Failed to forward packet to backend:", err)
			if err == rpc.ErrShutdown {
				os.Exit(1)
			}
			break
		}
	}

	rpcMutex.Lock()
	if !removeConnection(server.rpcName, index, conn) {
		rpcMutex.Unlock()
		return
	}

	rpcBusyCount.Add(1)
	rpcMutex.Unlock()

	err = rpcClient.Call("RPCPacket.CloseConnection", RPCPacket{Server: server.rpcName, Index: index, Address: conn.RemoteAddr().String(), Data: []byte{}}, nil)

	rpcBusyCount.Done()

	if err != nil {
		logging.Error("FRONTEND", "Failed to forward close connection to backend:", err)
		if err == rpc.ErrShutdown {
			os.Exit(1)
		}
	}
}

var (
	ErrBadIndex = errors.New("incorrect connection index")
	ErrorBusy   = errors.New("backend is busy")
)

// RPCFrontendPacket.SendPacket is called by the backend to send a packet to a connection
func (r *RPCFrontendPacket) SendPacket(args RPCFrontendPacket, _ *struct{}) error {
	conn := getConnection(args.Server, args.Index)
	if conn == nil {
		return ErrBadIndex
	}

	// A client that stopped reading must not block the backend.
	if err := conn.SetWriteDeadline(time.Now().Add(clientWriteTimeout)); err != nil {
		return err
	}
	_, err := conn.Write(args.Data)
	return err
}

// RPCFrontendPacket.CloseConnection is called by the backend to close a connection
func (r *RPCFrontendPacket) CloseConnection(args RPCFrontendPacket, _ *struct{}) error {
	conn := getConnection(args.Server, args.Index)
	if conn == nil {
		return ErrBadIndex
	}

	return conn.Close()
}

// RPCFrontendPacket.ConsoleLines returns the console output of the whole server for the panel.
func (r *RPCFrontendPacket) ConsoleLines(since uint64, reply *logging.ConsoleSnapshot) error {
	*reply = logging.ConsoleSince(since, 2000)
	return nil
}

// RPCFrontendPacket.ReloadBackend is called by an external program to reload the backend
func (r *RPCFrontendPacket) ReloadBackend(_ struct{}, _ *struct{}) error {
	var stateUid string
	common.ShouldNotError(r.ShutdownBackend(struct{}{}, &stateUid))

	err := rpcClient.Call("RPCPacket.Shutdown", stateUid, nil)
	if err != nil && !isBackendGone(err) {
		logging.Error("FRONTEND", "Failed to reload backend:", err)
	}

	_ = rpcClient.Close()

	// Unlocks the mutex locked by ShutdownBackend
	startBackendProcess(true, true)

	return nil
}

// RPCFrontendPacket.ShutdownBackend is called by the backend to prepare for shutdown
func (r *RPCFrontendPacket) ShutdownBackend(_ struct{}, uuid *string) error {
	logging.Notice("FRONTEND", "Shutting down backend")

	// Lock indefinitely
	rpcMutex.Lock()

	rpcBusyCount.Wait()
	expectBackendExit()

	if !integrated {
		go waitForBackend()

		frontendUuid = common.RandomString(32)
		*uuid = frontendUuid
	} else {
		*uuid = ""
	}

	return nil
}

// RPCFrontendPacket.VerifyState is called by the backend to verify the state UUID
func (r *RPCFrontendPacket) VerifyState(uuid string, reload *bool) error {
	if rpcMutex.TryLock() {
		rpcMutex.Unlock()
		logging.Error("FRONTEND", "Failed to verify UUID, backend is active")
		*reload = false
		return ErrorBusy
	}

	if uuid == "" || uuid != frontendUuid {
		logging.Notice("FRONTEND", "VerifyState: Resetting all connections")

		closeAllConnections()

		*reload = false
		return nil
	}

	*reload = true
	return nil
}

// RPCFrontendPacket.Ready is called by the backend to indicate it is ready to accept connections
func (r *RPCFrontendPacket) Ready(_ struct{}, _ *struct{}) error {
	if process := currentBackend.Load(); process != nil {
		process.ready.Store(true)
	}
	close(backendReady)

	return nil
}
