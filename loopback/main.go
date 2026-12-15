// Windows launcher for a browser-trusted loopback origin. It only serves the
// owner's router, forwards WebSocket upgrades, and stores no login credentials.
package main

import (
	"context"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httputil"
	"net/url"
	"os"
	"os/exec"
	"strings"
	"sync/atomic"
	"time"
)

const address = "127.0.0.1:18765"
const origin = "http://" + address
const home = origin + "/cgi-bin/luci/admin/status/glass#overview"
const statusPath = "/__mashiro_loopback"
const signature = "MashiroWrt local display v1"

func openPanel() {
	_ = exec.Command("rundll32.exe", "url.dll,FileProtocolHandler", home).Start()
}

func main() {
	silent := len(os.Args) > 1 && os.Args[1] == "--serve"
	listener, err := net.Listen("tcp4", address)
	if err != nil {
		c := http.Client{Timeout: time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
		if r, e := c.Get(origin + statusPath); e == nil {
			b, _ := io.ReadAll(io.LimitReader(r.Body, 64))
			r.Body.Close()
			if string(b) == signature && !silent {
				openPanel()
			}
		}
		return
	}
	router := os.Getenv("MASHIRO_ROUTER")
	ip := net.ParseIP(router)
	if ip == nil || !ip.IsPrivate() || ip.To4() == nil {
		fmt.Fprintln(os.Stderr, "Set MASHIRO_ROUTER to the router's private IPv4 address.")
		os.Exit(2)
	}
	target := &url.URL{Scheme: "http", Host: ip.String()}
	upstream := &http.Transport{Proxy: nil, DialContext: (&net.Dialer{Timeout: 4 * time.Second, KeepAlive: 30 * time.Second}).DialContext,
		MaxIdleConnsPerHost: 8, IdleConnTimeout: 45 * time.Second, ResponseHeaderTimeout: 150 * time.Second}
	proxy := &httputil.ReverseProxy{Transport: upstream, Rewrite: func(p *httputil.ProxyRequest) {
		p.SetURL(target)
		p.Out.Host = p.In.Host
	}, ModifyResponse: func(r *http.Response) error {
		if s := r.Header.Get("Location"); s != "" {
			if u, e := url.Parse(s); e == nil && u.Host == target.Host {
				u.Host = address
				u.Scheme = "http"
				r.Header.Set("Location", u.String())
			}
		}
		return nil
	}}
	var used atomic.Int64
	var open atomic.Int64
	used.Store(time.Now().Unix())
	serve := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		safe := r.Method == "GET" || r.Method == "HEAD"
		if r.Host != address || r.URL.IsAbs() || r.Method == "CONNECT" {
			http.Error(w, "Unknown local origin", 403)
			return
		}
		if o := r.Header.Get("Origin"); o != "" && o != origin {
			http.Error(w, "Cross-origin request", 403)
			return
		}
		if site := r.Header.Get("Sec-Fetch-Site"); site == "cross-site" || site == "same-site" {
			landing := r.URL.Path == "/" || r.URL.Path == "/cgi-bin/luci/" || r.URL.Path == "/cgi-bin/luci/admin/status/glass"
			if !safe || !landing || r.URL.RawQuery != "" || r.Header.Get("Sec-Fetch-Mode") != "navigate" {
				http.Error(w, "Local navigation required", 403)
				return
			}
		}
		if !safe && r.Header.Get("Origin") != origin && !strings.HasPrefix(r.Referer(), origin+"/") {
			http.Error(w, "Local session required", 403)
			return
		}
		if r.URL.Path == statusPath {
			w.Header().Set("Content-Type", "text/plain")
			fmt.Fprint(w, signature)
			return
		}
		open.Add(1)
		defer open.Add(-1)
		defer func() { used.Store(time.Now().Unix()) }()
		proxy.ServeHTTP(w, r)
	})
	server := &http.Server{Handler: serve, ReadHeaderTimeout: 8 * time.Second, IdleTimeout: 65 * time.Second, MaxHeaderBytes: 64 << 10}
	go func() {
		ticker := time.NewTicker(time.Minute)
		defer ticker.Stop()
		for now := range ticker.C {
			if open.Load() == 0 && now.Unix()-used.Load() > 1800 {
				ctx, cancel := context.WithTimeout(context.Background(), time.Second)
				_ = server.Shutdown(ctx)
				cancel()
				return
			}
		}
	}()
	if !silent {
		openPanel()
	}
	_ = server.Serve(listener)
}
