package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"net/url"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"time"
)

const delayCheck = "https://cp.cloudflare.com/generate_204"

type Link struct {
	Up        bool   `json:"up"`
	Device    string `json:"l3_device"`
	Addresses []struct {
		Address string `json:"address"`
	} `json:"ipv4-address"`
	DNS []string `json:"dns-server"`
}

func link(ctx context.Context, name string) (Link, error) {
	var l Link
	short, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	b, err := exec.CommandContext(short, "/bin/ubus", "call", "network.interface."+name, "status").Output()
	if err != nil || json.Unmarshal(b, &l) != nil || !l.Up {
		return l, errors.New("接口 " + name + " 尚未就绪")
	}
	return l, nil
}
func setting(ctx context.Context, key string) string {
	short, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()
	b, err := exec.CommandContext(short, "/sbin/uci", "-q", "get", "openclash.config."+key).Output()
	if err != nil {
		return ""
	}
	return strings.TrimRight(string(b), "\r\n")
}

type core struct {
	client         *http.Client
	origin, secret string
}

func localCore(ctx context.Context, slots int) (core, error) {
	port, err := strconv.Atoi(setting(ctx, "cn_port"))
	if err != nil {
		port = 9090
	}
	if port < 1 || port > 65535 {
		return core{}, errors.New("本机控制器端口无效")
	}
	host := "127.0.0.1"
	l, _ := link(ctx, "lan")
	addresses, _ := net.InterfaceAddrs()
	for _, a := range l.Addresses {
		ip := net.ParseIP(a.Address)
		if ip == nil || ip.To4() == nil {
			continue
		}
		for _, local := range addresses {
			other, _, err := net.ParseCIDR(local.String())
			if err == nil && ip.Equal(other) {
				host = a.Address
				break
			}
		}
		if host != "127.0.0.1" {
			break
		}
	}
	secret := setting(ctx, "dashboard_password")
	if len(secret) > 512 || strings.ContainsAny(secret, "\r\n") {
		return core{}, errors.New("控制器认证设置无效")
	}
	return coreClient(host, port, secret, slots), nil
}
func coreClient(host string, port int, secret string, slots int) core {
	transport := &http.Transport{Proxy: nil, MaxConnsPerHost: slots, MaxIdleConnsPerHost: slots, IdleConnTimeout: 8 * time.Second}
	return core{&http.Client{Transport: transport, Timeout: 4800 * time.Millisecond, CheckRedirect: rejectRedirect}, "http://" + net.JoinHostPort(host, strconv.Itoa(port)), secret}
}
func rejectRedirect(_ *http.Request, _ []*http.Request) error { return http.ErrUseLastResponse }
func (c core) exchange(ctx context.Context, method, path string, body []byte, limit int64) (int, []byte, error) {
	req, err := http.NewRequestWithContext(ctx, method, c.origin+path, bytes.NewReader(body))
	if err != nil {
		return 0, nil, err
	}
	req.Header.Set("Accept", "application/json")
	if len(body) > 0 {
		req.Header.Set("Content-Type", "application/json")
	}
	if c.secret != "" {
		req.Header.Set("Authorization", "Bearer "+c.secret)
	}
	resp, err := c.client.Do(req)
	if err != nil {
		return 0, nil, err
	}
	defer resp.Body.Close()
	b, err := io.ReadAll(io.LimitReader(resp.Body, limit+1))
	if err != nil || int64(len(b)) > limit {
		return 0, nil, errors.New("控制器响应超出限额")
	}
	return resp.StatusCode, b, nil
}
func (c core) get(ctx context.Context, path string, out any, limit int64) (int, error) {
	code, b, err := c.exchange(ctx, http.MethodGet, path, nil, limit)
	if err != nil {
		return code, err
	}
	if code != http.StatusOK {
		return code, errors.New("核心拒绝请求")
	}
	return code, json.Unmarshal(b, out)
}
func validName(n string) bool {
	return n != "" && len(n) <= 256 && strings.IndexFunc(n, func(r rune) bool { return r < 32 || r == 127 }) < 0
}
func realEndpoint(typ string, all json.RawMessage) bool {
	if typ == "" || len(all) > 0 && string(all) != "null" {
		return false
	}
	switch strings.NewReplacer("-", "", " ", "").Replace(strings.ToLower(typ)) {
	case "direct", "reject", "rejectdrop", "pass", "passrule", "dns", "compatible", "selector", "urltest", "fallback", "loadbalance", "relay", "smart":
		return false
	}
	return true
}

type nodeTarget struct {
	Name     string
	Provider string
}

type proxyEntry struct {
	Name string
	Type string
	All  json.RawMessage
}

func (c core) newTargets(ctx context.Context, group string) ([]nodeTarget, bool, error) {
	var inventory struct {
		Proxies map[string]proxyEntry
	}
	if _, err := c.get(ctx, "/proxies", &inventory, 2<<20); err != nil {
		return nil, false, errors.New("无法读取 Mihomo 节点列表")
	}
	entry, found := inventory.Proxies[group]
	var members []string
	if !found || !strings.EqualFold(entry.Type, "Selector") || json.Unmarshal(entry.All, &members) != nil {
		return nil, false, errors.New("当前策略组已变更，请刷新节点")
	}
	providerFor := map[string]string{}
	for _, name := range members {
		if _, known := inventory.Proxies[name]; known {
			continue
		}
		// Provider members appear in the group's list even when absent from /proxies.
		var response struct {
			Providers map[string]struct {
				VehicleType string
				Proxies     []proxyEntry
			}
		}
		if _, err := c.get(ctx, "/providers/proxies", &response, 2<<20); err != nil {
			return nil, false, errors.New("无法读取 Mihomo 代理集")
		}
		for provider, info := range response.Providers {
			if strings.EqualFold(info.VehicleType, "Compatible") || !validName(provider) {
				continue
			}
			for _, p := range info.Proxies {
				if realEndpoint(p.Type, p.All) {
					providerFor[p.Name] = provider
				}
			}
		}
		break
	}

	queue := make([]nodeTarget, 0, len(members))
	seen := map[string]bool{}
	for _, name := range members {
		if !validName(name) || seen[name] || noticeName.MatchString(name) {
			continue
		}
		if p := inventory.Proxies[name]; realEndpoint(p.Type, p.All) || providerFor[name] != "" {
			queue = append(queue, nodeTarget{Name: name, Provider: providerFor[name]})
			seen[name] = true
		}
	}
	if len(queue) == 0 {
		return nil, false, errors.New("当前策略组没有可测的节点")
	}
	return queue, len(queue) == len(members), nil
}

func delayQuery(target, expected string, timeoutMS int) string {
	return "?url=" + url.QueryEscape(target) + "&timeout=" + strconv.Itoa(timeoutMS) + "&expected=" + expected
}

func (c core) timedDelay(ctx context.Context, node nodeTarget, target, expected string, timeoutMS int) Row {
	var data struct{ Delay int }
	path := "/proxies/" + url.PathEscape(node.Name) + "/delay"
	if node.Provider != "" {
		path = "/providers/proxies/" + url.PathEscape(node.Provider) + "/" + url.PathEscape(node.Name) + "/healthcheck"
	}
	code, err := c.get(ctx, path+delayQuery(target, expected, timeoutMS), &data, 2048)
	row := Row{Name: node.Name, At: time.Now().UnixMilli(), Status: "failed"}
	switch {
	case err == nil && data.Delay > 0:
		row.MS, row.Status = data.Delay, "ok"
	case code == 0 || code == 504 || code == 408:
		row.Status = "timeout"
	case code == 404:
		row.Status = "removed"
	}
	return row
}

func measureNodes(ctx context.Context, s *State, req Request, update func()) error {
	s.Stage = "catalog"
	slots := min(8, runtime.NumCPU()*2)
	if avail := memAvailableMiB(); avail < 128 {
		slots = min(slots, 2)
	} else if avail < 256 {
		slots = min(slots, 4)
	}
	if profile := setting(ctx, "config_path"); profile == "" || filepath.Base(profile) != req.Profile {
		return errors.New("当前配置已改变，请重新测速")
	}
	c, err := localCore(ctx, slots)
	if err != nil {
		return err
	}
	defer c.client.CloseIdleConnections()
	queue, whole, err := c.newTargets(ctx, req.Group)
	if err != nil {
		return err
	}
	s.Total = len(queue)
	s.Slots = min(slots, len(queue))
	// Limit the native group call on large or memory-constrained configurations.
	// Groups with policy entries use native per-node calls to avoid testing subgroups.
	s.NativeGroup = whole && len(queue) <= 24 && memAvailableMiB() >= 192
	return checkNativeDelays(ctx, c, s, queue, update)
}
