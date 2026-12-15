package main

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/binary"
	"errors"
	"math"
	"net"
	"net/http"
	"strings"
	"syscall"
	"time"
)

type PingResult struct {
	Sent     int      `json:"sent"`
	Received int      `json:"received"`
	Loss     float64  `json:"loss"`
	RTT      *float64 `json:"rtt,omitempty"`
	Jitter   *float64 `json:"jitter,omitempty"`
}
type WANResult struct {
	TestBytes     int64       `json:"test_bytes,omitempty"`
	DownRTT       *float64    `json:"down_rtt,omitempty"`
	UpRTT         *float64    `json:"up_rtt,omitempty"`
	WireBytes     int64       `json:"wire_bytes,omitempty"`
	LimitMiB      int64       `json:"limit_mib"`
	LimitBytes    int64       `json:"limit_bytes,omitempty"`
	Device        string      `json:"device,omitempty"`
	Colo          string      `json:"colo,omitempty"`
	Server        string      `json:"server,omitempty"`
	ServerCountry string      `json:"server_country,omitempty"`
	ExitCountry   string      `json:"exit_country,omitempty"`
	ExitCity      string      `json:"exit_city,omitempty"`
	ExitIP        string      `json:"exit_ip,omitempty"`
	Node          string      `json:"node,omitempty"`
	ProbeMethod   string      `json:"probe_method,omitempty"`
	DownMS        int64       `json:"down_ms,omitempty"`
	UpMS          int64       `json:"up_ms,omitempty"`
	DownCapped    bool        `json:"down_capped,omitempty"`
	UpCapped      bool        `json:"up_capped,omitempty"`
	Ping          *PingResult `json:"ping,omitempty"`
	AppPing       *PingResult `json:"app_ping,omitempty"`
	Down          *float64    `json:"down,omitempty"`
	Up            *float64    `json:"up,omitempty"`
	DownBytes     int64       `json:"down_bytes"`
	UpBytes       int64       `json:"up_bytes"`
	Issues        []string    `json:"issues,omitempty"`
}

type wanSockets struct {
	*net.Dialer
	traffic *speedTraffic
}

func wanDial(device string) *wanSockets {
	return &wanSockets{Dialer: &net.Dialer{Timeout: 4 * time.Second, KeepAlive: 15 * time.Second,
		Control: func(_, _ string, c syscall.RawConn) error {
			var setErr error
			if err := c.Control(func(fd uintptr) {
				setErr = syscall.SetsockoptString(int(fd), syscall.SOL_SOCKET, syscall.SO_BINDTODEVICE, device)
			}); err != nil {
				return err
			}
			return setErr
		}}}
}
func usableEdge(ip net.IP) bool {
	v := ip.To4()
	return v != nil && ip.IsGlobalUnicast() && !ip.IsPrivate() && v[0] != 0 && v[0] < 224 &&
		!(v[0] == 198 && (v[1] == 18 || v[1] == 19)) && !(v[0] == 100 && v[1] >= 64 && v[1] <= 127)
}
func edgeIPs(ctx context.Context, l Link, dial *wanSockets, host string) ([]net.IP, error) {
	for _, server := range l.DNS {
		ns := net.ParseIP(server)
		if ns == nil || ns.To4() == nil || ns.IsUnspecified() || ns.IsLoopback() {
			continue
		}
		resolver := &net.Resolver{PreferGo: true, Dial: func(ctx context.Context, network, _ string) (net.Conn, error) {
			return dial.DialContext(ctx, network, net.JoinHostPort(ns.String(), "53"))
		}}
		q, cancel := context.WithTimeout(ctx, 2400*time.Millisecond)
		ips, _ := resolver.LookupIP(q, "ip4", host)
		cancel()
		public := []net.IP{}
		for _, ip := range ips {
			if usableEdge(ip) {
				public = append(public, ip)
			}
		}
		if len(public) > 0 {
			return public, nil
		}
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
	}
	return nil, errors.New("WAN 上游 DNS 未返回测速服务的公网 IPv4 地址")
}

// Packet size is even and checksum fields are zeroed before transmission.
func checksum(b []byte) uint16 {
	var sum uint32
	for i := 0; i+1 < len(b); i += 2 {
		sum += uint32(binary.BigEndian.Uint16(b[i:]))
	}
	if len(b)%2 != 0 {
		sum += uint32(b[len(b)-1]) << 8
	}
	for sum>>16 != 0 {
		sum = (sum & 0xffff) + (sum >> 16)
	}
	return ^uint16(sum)
}
func echoTest(ctx context.Context, device string, ip net.IP, count int, partial bool) (*PingResult, error) {
	const spacing = 225 * time.Millisecond
	lc := net.ListenConfig{Control: wanDial(device).Control}
	conn, err := lc.ListenPacket(ctx, "ip4:icmp", "0.0.0.0")
	if err != nil {
		return nil, errors.New("无法打开 WAN ICMP 回显套接字")
	}
	defer conn.Close()
	packet := make([]byte, 40)
	packet[0] = 8
	if _, err = rand.Read(packet[8:]); err != nil {
		return nil, errors.New("无法生成回显标识")
	}
	copy(packet[4:6], packet[8:10])
	sent := make([]time.Time, count)
	rtts := make([]time.Duration, count)
	peer := &net.IPAddr{IP: ip}
	buffer := make([]byte, 1500)
	next := time.Now()
	sentCount, received := 0, 0
	for ctx.Err() == nil {
		now := time.Now()
		if sentCount < count && !now.Before(next) {
			binary.BigEndian.PutUint16(packet[6:8], uint16(sentCount))
			packet[2], packet[3] = 0, 0
			binary.BigEndian.PutUint16(packet[2:4], checksum(packet))
			if _, err = conn.WriteTo(packet, peer); err != nil {
				return nil, errors.New("向测速节点发送回显请求失败")
			}
			sent[sentCount] = now
			sentCount++
			next = now.Add(spacing)
		}
		wake := next
		if sentCount == count {
			deadline := sent[count-1].Add(1500 * time.Millisecond)
			if received == count || !now.Before(deadline) {
				break
			}
			wake = now.Add(spacing)
			if wake.After(deadline) {
				wake = deadline
			}
		}
		if err = conn.SetReadDeadline(wake); err != nil {
			return nil, errors.New("设置回显读超时失败")
		}
		n, from, e := conn.ReadFrom(buffer)
		if e != nil {
			if timeout, ok := e.(net.Error); ok && timeout.Timeout() {
				continue
			}
			return nil, errors.New("读取 ICMP 回显失败")
		}
		addr, ok := from.(*net.IPAddr)
		if !ok || !addr.IP.Equal(ip) {
			continue
		}
		msg := buffer[:n]
		if len(msg) >= 20 && msg[0]>>4 == 4 {
			h := int(msg[0]&15) * 4
			if h < 20 || h > len(msg) {
				continue
			}
			msg = msg[h:]
		}
		if len(msg) != len(packet) || msg[0] != 0 || msg[1] != 0 || !bytes.Equal(msg[4:6], packet[4:6]) || !bytes.Equal(msg[8:], packet[8:]) || checksum(msg) != 0 {
			continue
		}
		seq := int(binary.BigEndian.Uint16(msg[6:8]))
		if seq < sentCount && rtts[seq] == 0 {
			rtts[seq] = time.Since(sent[seq])
			received++
		}
	}
	if ctx.Err() != nil && (!partial || sentCount == 0) {
		return nil, ctx.Err()
	}
	return pingSummary(rtts, sentCount, received, "测速节点未返回 ICMP 回显")
}

func pingSummary(rtts []time.Duration, sentCount, received int, noReply string) (*PingResult, error) {
	if sentCount == 0 {
		return nil, errors.New(noReply)
	}
	p := &PingResult{Sent: sentCount, Received: received, Loss: 100 * float64(sentCount-received) / float64(sentCount)}
	if received == 0 {
		return p, errors.New(noReply)
	}
	var sum, differences, previous float64
	havePrevious := false
	for _, rtt := range rtts {
		if rtt == 0 {
			continue
		}
		ms := float64(rtt) / float64(time.Millisecond)
		sum += ms
		if havePrevious {
			differences += math.Abs(ms - previous)
		}
		previous = ms
		havePrevious = true
	}
	avg := sum / float64(received)
	p.RTT = &avg
	if received > 1 {
		j := differences / float64(received-1)
		p.Jitter = &j
	}
	return p, nil
}
func measureWAN(ctx context.Context, s *State, update func()) (result error) {
	plan, ok := planFor(s.Mode)
	if !ok {
		return errors.New("未知测速档位")
	}
	timeout, finish := context.WithTimeout(ctx, plan.totalTimeout)
	defer finish()
	bounded, stopBudget := context.WithCancelCause(timeout)
	defer stopBudget(nil)
	l, err := link(bounded, "wan")
	if err != nil {
		return err
	}
	iface, err := net.InterfaceByName(l.Device)
	if err != nil || iface.Flags&net.FlagUp == 0 {
		return errors.New("WAN 出口未连接")
	}
	counter := linkCounter(iface.Name)
	initial, counterErr := counter()
	meter := &speedTraffic{}
	guard := wireGuard{limit: plan.limit, counter: func() (int64, error) { return meter.total.Load(), nil }}
	go guard.watch(bounded, stopBudget)
	w := &WANResult{Device: iface.Name, LimitMiB: plan.limit / mib, LimitBytes: plan.limit}
	s.WAN = w
	account := func() {
		w.TestBytes = meter.total.Load()
		if n, e := counter(); counterErr == nil && e == nil && n >= initial {
			w.WireBytes = n - initial
		}
	}
	publish := func() {
		account()
		update()
	}
	defer func() {
		account()
		cause := context.Cause(bounded)
		if errors.Is(cause, budgetReached) || errors.Is(cause, countersLost) || errors.Is(result, budgetReached) || errors.Is(result, countersLost) {
			if result == nil || (!errors.Is(result, budgetReached) && !errors.Is(result, countersLost)) {
				result = cause
			}
			s.Status = "partial"
			s.Error = result.Error()
			result = nil
		}
	}()
	s.Stage = "connect"
	publish()
	dial := wanDial(iface.Name)
	dial.traffic = meter
	var proxy *proxyPath
	var exit ipLocation
	servers := domesticServers
	w.ServerCountry, w.ProbeMethod = "CN", "icmp"
	if s.Region == "intl" {
		w.ServerCountry, w.ProbeMethod = "", "https"
		s.Stage = "locate"
		publish()
		proxy, err = openProxyPath(bounded)
		if err != nil {
			return err
		}
		defer proxy.core.client.CloseIdleConnections()
		proxy.traffic = meter
		w.Node = proxy.node
		exit, err = locateExit(bounded, proxy)
		if err != nil {
			return err
		}
		proxy.exit = exit
		w.ExitCountry, w.ExitCity = exit.Country, exit.City
		if ip := net.ParseIP(exit.IP); ip.To4() != nil {
			w.ExitIP = ip.Mask(net.CIDRMask(24, 32)).String() + "/24"
		} else {
			w.ExitIP = ip.Mask(net.CIDRMask(48, 128)).String() + "/48"
		}
		s.Stage = "connect"
		publish()
		servers, err = nearbyServers(bounded, proxy, exit)
		if err != nil {
			return err
		}
	}
	endpoint, err := selectEndpoint(bounded, l, dial, servers, proxy)
	if err != nil {
		return err
	}
	w.Server = endpoint.server.label
	if proxy != nil {
		w.ServerCountry = exit.Country
	}
	peer := endpoint.ip
	clients := []*http.Client{endpoint.client}
	defer func() {
		for _, c := range clients {
			c.CloseIdleConnections()
		}
	}()
	streams := plan.streams
	if memAvailableMiB() < 256 {
		streams = min(streams, 2)
	}
	for len(clients) < streams {
		c := speedClient(dial, peer, endpoint.server, proxy)
		clients = append(clients, c)
	}
	s.Slots = len(clients)
	s.Stage = "latency"
	publish()
	ping := func(c context.Context, n int, partial bool) (*PingResult, error) {
		return echoTest(c, l.Device, peer, n, partial)
	}
	pingCount := 20
	if proxy != nil {
		pingClient := speedClient(dial, peer, endpoint.server, proxy)
		defer pingClient.CloseIdleConnections()
		ping = func(c context.Context, n int, partial bool) (*PingResult, error) {
			return httpEchoTest(c, pingClient, endpoint.server, n, partial)
		}
		pingCount = 10
	}
	w.Ping, err = ping(bounded, pingCount, false)
	if err != nil && proxy == nil && bounded.Err() == nil && (w.Ping == nil || w.Ping.Received == 0) {
		// Some public carrier sites accept the test but do not reply to ICMP.
		// Preserve the echo counts; do not invent a packet-loss percentage.
		application := speedClient(dial, peer, endpoint.server, nil)
		defer application.CloseIdleConnections()
		ping = func(c context.Context, n int, partial bool) (*PingResult, error) {
			return httpEchoTest(c, application, endpoint.server, n, partial)
		}
		w.AppPing, err = ping(bounded, 5, false)
		w.ProbeMethod = "https"
		if endpoint.server.publicHTTP {
			w.ProbeMethod = "http"
		}
	}
	if err != nil {
		w.Issues = append(w.Issues, err.Error())
	}
	payload := make(patternReader, 32<<10)
	if _, err = rand.Read(payload); err != nil {
		return errors.New("无法初始化测试载荷")
	}
	for _, direction := range []string{"download", "upload"} {
		if bounded.Err() != nil {
			break
		}
		if proxy != nil && !proxy.stillSelected(bounded) {
			w.Down, w.Up = nil, nil
			return errors.New("当前代理节点已变更，测速已停止，请按新出口重测")
		}
		s.Stage = direction
		publish()
		busy, stop := context.WithCancel(bounded)
		var loaded chan *PingResult
		if s.Mode == "full" {
			loaded = make(chan *PingResult, 1)
			go func() { p, _ := ping(busy, 160, true); loaded <- p }()
		}
		err = phaseRate(bounded, endpoint.server, clients, direction == "download", payload, w, publish, plan, guard)
		stop()
		if loaded != nil {
			if p := <-loaded; p != nil && p.Received > 0 {
				if direction == "download" {
					w.DownRTT = p.RTT
				} else {
					w.UpRTT = p.RTT
				}
			}
		}
		if errors.Is(err, budgetReached) || errors.Is(err, countersLost) {
			return err
		}
		if err != nil {
			w.Issues = append(w.Issues, err.Error())
		}
	}
	if ctx.Err() != nil {
		return ctx.Err()
	}
	if proxy != nil && bounded.Err() == nil {
		last, e := locateExit(bounded, proxy)
		if e != nil || !net.ParseIP(last.IP).Equal(net.ParseIP(exit.IP)) || last.Country != exit.Country || !proxy.stillSelected(bounded) {
			w.Down, w.Up, w.Ping, w.DownRTT, w.UpRTT = nil, nil, nil, nil, nil
			return errors.New("未能复核同一代理出口，测速结果未采用")
		}
	}
	if bounded.Err() != nil {
		w.Issues = append(w.Issues, "达到本次测速时限")
	}
	if len(w.Issues) > 0 {
		s.Status = "partial"
		s.Error = strings.Join(w.Issues, "；")
	}
	if w.Up == nil && w.Down == nil && w.Ping == nil {
		return errors.New("测速未取得有效样本")
	}
	return nil
}
