package main

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"strings"
)

// The authenticated RPC adapter supplies its local controller settings on a
// private pipe. Credentials never enter process arguments or diagnostic logs.
func controllerHTTP(in io.Reader, out io.Writer) bool {
	var request struct {
		Host, Method, Path, Secret string
		Port                       int
		Body                       json.RawMessage
	}
	input, err := io.ReadAll(io.LimitReader(in, 65537))
	if err != nil || len(input) > 65536 || json.Unmarshal(input, &request) != nil {
		return false
	}
	ip := net.ParseIP(request.Host)
	if ip == nil || ip.To4() == nil || request.Port < 1 || request.Port > 65535 || len(request.Secret) > 512 || strings.ContainsAny(request.Secret, "\r\n") {
		return false
	}
	if !ip.IsLoopback() {
		addresses, err := net.InterfaceAddrs()
		if err != nil {
			return false
		}
		local := false
		for _, a := range addresses {
			addr, _, err := net.ParseCIDR(a.String())
			if err == nil && ip.Equal(addr) {
				local = true
				break
			}
		}
		if !local {
			return false
		}
	}
	uri, err := url.ParseRequestURI(request.Path)
	if err != nil || uri.IsAbs() {
		return false
	}
	path := uri.EscapedPath()
	switch request.Method {
	case http.MethodGet:
		if path != "/configs" && path != "/rules" && path != "/group" && path != "/proxies" && path != "/providers/proxies" &&
			!strings.HasPrefix(path, "/proxies/") && !strings.HasPrefix(path, "/group/") && !strings.HasPrefix(path, "/providers/proxies/") {
			return false
		}
	case http.MethodPut:
		if path != "/configs" && !strings.HasPrefix(path, "/proxies/") && !strings.HasPrefix(path, "/providers/proxies/") {
			return false
		}
	case http.MethodPatch:
		if path != "/configs" {
			return false
		}
	default:
		return false
	}
	c := coreClient(ip.String(), request.Port, request.Secret, 1)
	defer c.client.CloseIdleConnections()
	code, payload, err := c.exchange(context.Background(), request.Method, request.Path, request.Body, 2<<20)
	if err != nil {
		return false
	}
	if _, err = out.Write(payload); err != nil {
		return false
	}
	_, err = fmt.Fprintf(out, "\n%03d", code)
	return err == nil
}
