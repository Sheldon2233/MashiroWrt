package main

import (
	"bufio"
	"context"
	"crypto/tls"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

type proxyState struct {
	Online bool
	Policy string
	Leaf   string
}

func currentProxy(ctx context.Context) (proxyState, error) {
	var s proxyState
	short, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	b, err := exec.CommandContext(short, "/bin/ubus", "call", "mashiro.proxy", "state").Output()
	if err != nil || json.Unmarshal(b, &s) != nil || !s.Online || !validName(s.Leaf) ||
		strings.EqualFold(s.Policy, "direct") || s.Leaf == "DIRECT" || s.Leaf == "REJECT" {
		return s, errors.New("国外测速需要运行中的 OpenClash 和有效代理节点")
	}
	return s, nil
}

type proxyPath struct {
	core       core
	address    string
	auth, node string
	exit       ipLocation
	traffic    *speedTraffic
}

func openProxyPath(ctx context.Context) (*proxyPath, error) {
	state, err := currentProxy(ctx)
	if err != nil {
		return nil, err
	}
	c, err := localCore(ctx, 2)
	if err != nil {
		return nil, err
	}
	// Use the active profile's inbound credentials only for the local CONNECT.
	// No subscription, controller secret or proxy password is sent to a test site.
	profile := filepath.Base(setting(ctx, "config_path"))
	if profile == "." || profile == ".." || len(profile) > 255 {
		return nil, errors.New("无法识别当前 OpenClash 配置")
	}
	short, cancel := context.WithTimeout(ctx, 4*time.Second)
	defer cancel()
	data, err := exec.CommandContext(short, "/usr/bin/ruby", "-ryaml", "-e",
		`c=YAML.safe_load_file(ARGV[0],aliases:true);print c["mixed-port"],"\n",Array(c["authentication"]).first.to_s`,
		filepath.Join("/etc/openclash", profile)).Output()
	pt, auth, _ := strings.Cut(string(data), "\n")
	port, e := strconv.Atoi(pt)
	if err != nil || e != nil || port < 1 || port > 65535 || len(auth) > 1024 || strings.ContainsAny(auth, "\r\n") {
		return nil, errors.New("无法读取本机 OpenClash 混合代理端口")
	}
	u, _ := url.Parse(c.origin)
	return &proxyPath{core: c, address: net.JoinHostPort(u.Hostname(), pt), auth: auth, node: state.Leaf}, nil
}

func (p *proxyPath) stillSelected(ctx context.Context) bool {
	s, err := currentProxy(ctx)
	return err == nil && s.Leaf == p.node
}

// Identify the actual Mihomo connection by its local TCP tuple before sending
// measurement data. Rules that select DIRECT or another node cannot silently
// produce a result attributed to the user's currently selected exit.
func (p *proxyPath) checkChain(ctx context.Context, local *net.TCPAddr, port string) error {
	for attempt := 0; attempt < 3; attempt++ {
		var list struct {
			Connections []struct {
				Metadata struct {
					SourceIP                    string
					SourcePort, DestinationPort json.RawMessage
				}
				Chains []string
			}
		}
		_, err := p.core.get(ctx, "/connections", &list, 4<<20)
		if err != nil {
			return errors.New("无法核对 OpenClash 实际连接")
		}
		for _, conn := range list.Connections {
			m := conn.Metadata
			if strings.Trim(string(m.SourcePort), "\"") != strconv.Itoa(local.Port) || strings.Trim(string(m.DestinationPort), "\"") != port || !net.ParseIP(m.SourceIP).Equal(local.IP) {
				continue
			}
			if len(conn.Chains) > 0 && conn.Chains[0] == p.node {
				return nil
			}
			return errors.New("测速连接未经过当前代理节点")
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(70 * time.Millisecond):
		}
	}
	return errors.New("无法确认测速连接经过当前节点")
}

func (p *proxyPath) client(host, port, target string) *http.Client {
	authority := net.JoinHostPort(host, port)
	tr := &http.Transport{Proxy: nil, DisableCompression: true, MaxConnsPerHost: 1, MaxIdleConnsPerHost: 1, IdleConnTimeout: 35 * time.Second, MaxResponseHeaderBytes: 32 << 10}
	tr.DialTLSContext = func(parent context.Context, _, addr string) (net.Conn, error) {
		if addr != authority {
			return nil, errors.New("目标与选定测速站不一致")
		}
		ctx, cancel := context.WithTimeout(parent, 7*time.Second)
		defer cancel()
		var dial net.Dialer
		conn, err := dial.DialContext(ctx, "tcp4", p.address)
		if err != nil {
			return nil, errors.New("无法连接本机混合代理")
		}
		ready := false
		defer func() {
			if !ready {
				conn.Close()
			}
		}()
		deadline, _ := ctx.Deadline()
		conn.SetDeadline(deadline)
		dest := net.JoinHostPort(target, port)
		req := &http.Request{Method: http.MethodConnect, URL: &url.URL{Opaque: dest}, Host: dest, Header: make(http.Header)}
		if p.auth != "" {
			req.Header.Set("Proxy-Authorization", "Basic "+base64.StdEncoding.EncodeToString([]byte(p.auth)))
		}
		if err = req.Write(conn); err != nil {
			return nil, err
		}
		resp, err := http.ReadResponse(bufio.NewReader(conn), req)
		if err != nil {
			return nil, err
		}
		if resp.StatusCode != http.StatusOK {
			return nil, fmt.Errorf("本机代理返回 HTTP %d", resp.StatusCode)
		}
		secured := tls.Client(p.traffic.wrap(conn), &tls.Config{ServerName: host, MinVersion: tls.VersionTLS12, NextProtos: []string{"http/1.1"}})
		if err = secured.HandshakeContext(ctx); err != nil {
			return nil, err
		}
		if err = p.checkChain(ctx, conn.LocalAddr().(*net.TCPAddr), port); err != nil {
			return nil, err
		}
		if err = conn.SetDeadline(time.Time{}); err != nil {
			return nil, err
		}
		ready = true
		return secured, nil
	}
	return &http.Client{Transport: tr, CheckRedirect: rejectRedirect}
}

func proxyJSON(ctx context.Context, p *proxyPath, host, path string, limit int64, v any) error {
	client := p.client(host, "443", host)
	defer client.CloseIdleConnections()
	sub, cancel := context.WithTimeout(ctx, 6*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(sub, http.MethodGet, "https://"+host+path, nil)
	if err != nil {
		return err
	}
	req.Header.Set("Accept", "application/json")
	if host == "cloudflare-dns.com" {
		req.Header.Set("Accept", "application/dns-json")
	}
	r, err := client.Do(req)
	if err != nil {
		return err
	}
	defer r.Body.Close()
	if r.StatusCode != 200 {
		return fmt.Errorf("HTTP %d", r.StatusCode)
	}
	b, err := io.ReadAll(io.LimitReader(r.Body, limit+1))
	if err != nil || int64(len(b)) > limit {
		return errors.New("无效的测速目录或定位响应")
	}
	return json.Unmarshal(b, v)
}

func (p *proxyPath) resolve(ctx context.Context, host string) []net.IP {
	// Resolve from the same verified exit, then CONNECT to a public address
	// while checking TLS against the registered hostname.
	for _, ns := range []struct{ host, path string }{{"dns.google", "/resolve"}, {"cloudflare-dns.com", "/dns-query"}} {
		var reply struct {
			Status int
			Answer []struct {
				Type int
				Data string
			}
		}
		if ctx.Err() != nil {
			return nil
		}
		if proxyJSON(ctx, p, ns.host, ns.path+"?type=A&name="+url.QueryEscape(host), 32768, &reply) != nil || reply.Status != 0 {
			continue
		}
		var out []net.IP
		for _, a := range reply.Answer {
			if ip := net.ParseIP(a.Data); a.Type == 1 && usableEdge(ip) {
				out = append(out, ip.To4())
			}
		}
		if len(out) > 0 {
			return out
		}
	}
	return nil
}
