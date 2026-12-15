package main

import (
	"context"
	"crypto/tls"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"strconv"
	"strings"
	"sync/atomic"
	"time"
)

type speedServer struct {
	label, host, port string
	publicHTTP        bool
}

var domesticServers = []speedServer{
	{label: "上海 · 中国电信", host: "speedtest1.online.sh.cn", port: "8080", publicHTTP: true},
	{label: "江苏昆山 · 昆山杜克大学", host: "speedtest.dukekunshan.edu.cn", port: "8080"},
}

func validRegion(region string) bool { return region == "cn" || region == "intl" }

func (s speedServer) url(path string) string {
	scheme := "https"
	if s.publicHTTP {
		scheme = "http"
	}
	return scheme + "://" + net.JoinHostPort(s.host, s.port) + path
}

func speedClient(dial *wanSockets, ip net.IP, server speedServer, proxy *proxyPath) *http.Client {
	if proxy != nil {
		return proxy.client(server.host, server.port, ip.String())
	}
	target := net.JoinHostPort(server.host, server.port)
	tr := &http.Transport{
		Proxy: nil, ForceAttemptHTTP2: true, DisableCompression: true,
		MaxConnsPerHost: 1, MaxIdleConnsPerHost: 1,
		IdleConnTimeout: 30 * time.Second, TLSHandshakeTimeout: 4 * time.Second,
		MaxResponseHeaderBytes: 32 << 10, TLSClientConfig: &tls.Config{MinVersion: tls.VersionTLS12},
		DialContext: func(ctx context.Context, _, addr string) (net.Conn, error) {
			if addr != target {
				return nil, errors.New("测速目标与选定节点不一致")
			}
			conn, err := dial.DialContext(ctx, "tcp4", net.JoinHostPort(ip.String(), server.port))
			if err != nil {
				return nil, err
			}
			return dial.traffic.wrap(conn), nil
		},
	}
	return &http.Client{Transport: tr, CheckRedirect: rejectRedirect}
}

type patternReader []byte

func (p patternReader) Read(b []byte) (int, error) {
	if len(p) == 0 {
		return 0, io.EOF
	}
	for i := 0; i < len(b); {
		i += copy(b[i:], p)
	}
	return len(b), nil
}

type byteCounter struct{ read atomic.Int64 }

func (c *byteCounter) Write(p []byte) (int, error) { c.read.Add(int64(len(p))); return len(p), nil }

func transfer(ctx context.Context, c *http.Client, server speedServer, down bool, n int64, payload patternReader) error {
	nonce := strconv.FormatInt(time.Now().UnixNano(), 36)
	method, path := http.MethodGet, "/download?size="+strconv.FormatInt(n, 10)+"&nocache="+nonce
	var body io.Reader
	var consumed byteCounter
	if !down {
		method, path = http.MethodPost, "/upload?nocache="+nonce
		body = io.TeeReader(io.LimitReader(payload, n), &consumed)
	}
	req, err := http.NewRequestWithContext(ctx, method, server.url(path), body)
	if err != nil {
		return err
	}
	req.Header.Set("Cache-Control", "no-store")
	req.Header.Set("Accept-Encoding", "identity")
	if !down {
		req.ContentLength = n
		req.Header.Set("Content-Type", "application/octet-stream")
	}
	res, err := c.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return fmt.Errorf("HTTP %d", res.StatusCode)
	}
	if down {
		typ, _, _ := strings.Cut(res.Header.Get("Content-Type"), ";")
		if !strings.EqualFold(strings.TrimSpace(typ), "application/octet-stream") || res.ContentLength >= 0 && res.ContentLength != n {
			return errors.New("测速站返回了无效的下载内容")
		}
		size, err := io.Copy(io.Discard, io.LimitReader(res.Body, n+1))
		if err != nil {
			return err
		}
		if size != n {
			return errors.New("下载载荷不完整")
		}
		return nil
	}
	ack, err := io.ReadAll(io.LimitReader(res.Body, 128))
	if err != nil || consumed.read.Load() != n || strings.TrimSpace(string(ack)) != "size="+strconv.FormatInt(n, 10) {
		return errors.New("测速站没有确认完整的上传字节数")
	}
	return nil
}

// ICMP cannot be forwarded by an HTTP CONNECT proxy. Use real application
// probes to the same selected server and keep their failure rate labeled HTTPS.
func httpEchoTest(ctx context.Context, c *http.Client, s speedServer, count int, partial bool) (*PingResult, error) {
	probe := func(timeout time.Duration) bool {
		q, done := context.WithTimeout(ctx, timeout)
		defer done()
		req, e := http.NewRequestWithContext(q, "GET", s.url("/hello?nocache="+strconv.FormatInt(time.Now().UnixNano(), 36)), nil)
		if e != nil {
			return false
		}
		r, e := c.Do(req)
		if e != nil {
			return false
		}
		defer r.Body.Close()
		body, e := io.ReadAll(io.LimitReader(r.Body, 256))
		return e == nil && r.StatusCode == 200 && strings.HasPrefix(strings.ToLower(string(body)), "hello ")
	}
	if !partial {
		probe(4 * time.Second)
	}
	samples := make([]time.Duration, 0, count)
	good := 0
	for len(samples) < count && ctx.Err() == nil {
		begin := time.Now()
		ok := probe(1500 * time.Millisecond)
		if ctx.Err() != nil {
			break
		}
		var duration time.Duration
		if ok {
			duration = time.Since(begin)
			good++
		}
		samples = append(samples, duration)
		if len(samples) < count {
			select {
			case <-ctx.Done():
			case <-time.After(160 * time.Millisecond):
			}
		}
	}
	if ctx.Err() != nil && !partial {
		return nil, ctx.Err()
	}
	return pingSummary(samples, len(samples), good, "测速站未回应应用层探测")
}

type speedEndpoint struct {
	server speedServer
	ip     net.IP
	client *http.Client
	probe  time.Duration
}

func probeEndpoint(ctx context.Context, link Link, dial *wanSockets, server speedServer, proxy *proxyPath) speedEndpoint {
	var ips []net.IP
	if proxy == nil {
		ips, _ = edgeIPs(ctx, link, dial, server.host)
	} else {
		ips = proxy.resolve(ctx, server.host)
	}
	for _, ip := range ips[:min(2, len(ips))] {
		if proxy != nil && !proxy.localServerIP(ctx, ip) {
			continue
		}
		client := speedClient(dial, ip, server, proxy)
		// Establish TLS, then time a small *verified* exchange in both directions
		// on the warm connection. A captive portal or download-only mirror cannot qualify.
		if err := transfer(ctx, client, server, true, 1024, nil); err == nil {
			begin := time.Now()
			downSize, upSize := int64(128<<10), int64(32<<10)
			if proxy != nil {
				downSize, upSize = 32<<10, 8<<10
			}
			if transfer(ctx, client, server, true, downSize, nil) == nil &&
				transfer(ctx, client, server, false, upSize, patternReader{0x53, 0xa7}) == nil {
				return speedEndpoint{server: server, ip: ip, client: client, probe: time.Since(begin)}
			}
		}
		client.CloseIdleConnections()
	}
	return speedEndpoint{}
}

func selectEndpoint(ctx context.Context, link Link, dial *wanSockets, servers []speedServer, proxy *proxyPath) (speedEndpoint, error) {
	probing, cancel := context.WithTimeout(ctx, 12*time.Second)
	defer cancel()
	results := make(chan speedEndpoint, len(servers))
	for _, s := range servers {
		go func() { results <- probeEndpoint(probing, link, dial, s, proxy) }()
	}
	var best speedEndpoint
	for range servers {
		candidate := <-results
		if candidate.client == nil {
			continue
		}
		if best.client == nil || candidate.probe < best.probe {
			best, candidate = candidate, best
		}
		if candidate.client != nil {
			candidate.client.CloseIdleConnections()
		}
	}
	if ctx.Err() != nil {
		if best.client != nil {
			best.client.CloseIdleConnections()
		}
		return speedEndpoint{}, ctx.Err()
	}
	if best.client == nil {
		return best, errors.New("当地测速站未通过地区或上下行连通检查，未切换地区")
	}
	return best, nil
}
