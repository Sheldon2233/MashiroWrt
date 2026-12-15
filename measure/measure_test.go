package main

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

type localTransport struct{ down, up atomic.Int64 }

type earlyAccept struct{}

func (earlyAccept) RoundTrip(r *http.Request) (*http.Response, error) {
	r.Body.Close()
	return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader("size=1024")), Header: make(http.Header), Request: r}, nil
}
func TestUploadNeedsConsumedPayload(t *testing.T) {
	c := &http.Client{Transport: earlyAccept{}}
	if err := transfer(context.Background(), c, domesticServers[0], false, 1024, patternReader{5}); err == nil {
		t.Fatal("an unread upload was counted")
	}
}

func (r *localTransport) RoundTrip(q *http.Request) (*http.Response, error) {
	// Exercise the real sizing and goodput calculation; this transport never opens a socket.
	var body io.Reader = http.NoBody
	header := make(http.Header)
	var length int64
	if q.Method == "POST" {
		n, e := io.Copy(io.Discard, q.Body)
		q.Body.Close()
		if e != nil || n != q.ContentLength {
			return nil, errors.New("invalid upload")
		}
		r.up.Add(n)
		ack := "size=" + strconv.FormatInt(n, 10)
		body = strings.NewReader(ack)
		length = int64(len(ack))
	} else {
		n, e := strconv.ParseInt(q.URL.Query().Get("size"), 10, 64)
		if e != nil {
			return nil, e
		}
		r.down.Add(n)
		body = io.LimitReader(patternReader(make([]byte, 4096)), n)
		header.Set("Content-Type", "application/octet-stream")
		length = n
	}
	return &http.Response{StatusCode: 200, ContentLength: length, Body: io.NopCloser(body), Header: header, Request: q}, nil
}
func TestBothPlansAndHardPayloadCaps(t *testing.T) {
	for _, mode := range []string{"short", "full"} {
		plan, _ := planFor(mode)
		if plan.down+plan.up >= plan.limit || mode == "short" && plan.limit != 50*mib || mode == "full" && (plan.limit != 1_000_000_000 || plan.target < 10*time.Second) {
			t.Fatal("invalid production budget or sampling duration", mode)
		}
		// Exercise the byte cutoff without generating GiB of dummy data.
		plan.down, plan.up = 24*mib, 8*mib
		rt := &localTransport{}
		clients := make([]*http.Client, plan.streams)
		for i := range clients {
			clients[i] = &http.Client{Transport: rt}
		}
		counter := func() (int64, error) { return rt.down.Load() + rt.up.Load(), nil }
		w := &WANResult{}
		g := wireGuard{limit: plan.limit, counter: counter}
		payload := patternReader(make([]byte, 32768))
		for _, down := range []bool{true, false} {
			if err := phaseRate(context.Background(), domesticServers[0], clients, down, payload, w, func() {}, plan, g); err != nil {
				t.Fatal(err)
			}
		}
		if w.Down == nil || w.Up == nil || *w.Down <= 0 || *w.Up <= 0 || rt.down.Load() != plan.down || rt.up.Load() != plan.up || w.DownBytes != plan.down || w.UpBytes != plan.up {
			t.Fatal(mode, w)
		}
		if !w.DownCapped || !w.UpCapped || w.DownMS < 1 || w.UpMS < 1 {
			t.Fatal("measurement window missing", w)
		}
	}
	if _, ok := planFor("unlimited"); ok {
		t.Fatal("invalid mode accepted")
	}
}

func TestRegionsStaySeparate(t *testing.T) {
	if len(domesticServers) == 0 || !validRegion("cn") || !validRegion("intl") || validRegion("unknown") {
		t.Fatal("invalid region catalog")
	}
	lat, lon := 25.05, 121.52
	rows := []directoryRow{
		{CC: "DE", Name: "Frankfurt", Sponsor: "operator", Host: "fra.example.com:8080", Lat: "50.1", Lon: "8.7"},
		{CC: "TW", Name: "bad coordinates", Sponsor: "operator", Host: "far.example.com:8080", Lat: "50.1", Lon: "8.7"},
		{CC: "TW", Name: "Taipei", Sponsor: "operator", Host: "taipei.example.com:8080", Lat: "25.04", Lon: "121.5"},
	}
	taiwan := locationCandidates(ipLocation{Country: "TW", Lat: &lat, Lon: &lon}, rows)
	if len(taiwan) != 2 {
		t.Fatal("Taiwan must only contain Taipei provider and nearby TW entry", taiwan)
	}
	for _, s := range taiwan {
		if s.host != "taipei.example.com" && s.host != "tp1.chtm.hinet.net" {
			t.Fatal("wrong metro", s)
		}
	}
	if list := locationCandidates(ipLocation{Country: "NZ", Lat: &lat, Lon: &lon}, rows); len(list) != 0 {
		t.Fatal("missing regional server must not fallback across borders", list)
	}
}

// Exercise real TLS connections for the full production measurement window.
// A lane can deliver one MiB/s. Upload receipts deliberately arrive only
// after the delay, even though the loopback socket can buffer the body early.
func TestFullSteadyRateOnLoopback(t *testing.T) {
	if testing.Short() {
		t.Skip("two full sampling windows")
	}
	payload := patternReader(make([]byte, 32<<10))
	srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var n int64
		switch r.URL.Path {
		case "/download":
			n, _ = strconv.ParseInt(r.URL.Query().Get("size"), 10, 64)
		case "/upload":
			n, _ = io.Copy(io.Discard, r.Body)
		default:
			http.NotFound(w, r)
			return
		}
		if n <= 0 || n > 16*mib {
			http.Error(w, "size", 400)
			return
		}
		select {
		case <-time.After(time.Duration(float64(time.Second) * float64(n) / float64(mib))):
		case <-r.Context().Done():
			return
		}
		if r.URL.Path == "/download" {
			w.Header().Set("Content-Type", "application/octet-stream")
			w.Header().Set("Content-Length", strconv.FormatInt(n, 10))
			io.CopyN(w, payload, n)
		} else {
			fmt.Fprintf(w, "size=%d", n)
		}
	}))
	defer srv.Close()
	plan, _ := planFor("full")
	clients := make([]*http.Client, plan.streams)
	for i := range clients {
		tr := srv.Client().Transport.(*http.Transport).Clone()
		tr.DialContext = func(ctx context.Context, _, _ string) (net.Conn, error) {
			var dial net.Dialer
			return dial.DialContext(ctx, "tcp4", srv.Listener.Addr().String())
		}
		clients[i] = &http.Client{Transport: tr}
		defer clients[i].CloseIdleConnections()
	}
	w := &WANResult{}
	guard := wireGuard{limit: plan.limit, counter: func() (int64, error) { return 0, nil }}
	server := speedServer{label: "loopback", host: "127.0.0.1", port: "8080"}
	for _, down := range []bool{true, false} {
		if err := phaseRate(context.Background(), server, clients, down, payload, w, func() {}, plan, guard); err != nil {
			t.Fatal(err)
		}
	}
	expected := float64(plan.streams) * float64(mib) * 8 / 1e6
	if w.Down == nil || w.Up == nil || *w.Down < expected*.85 || *w.Down > expected*1.03 || *w.Up < expected*.85 || *w.Up > expected*1.03 || w.DownMS < plan.target.Milliseconds() || w.UpMS < plan.target.Milliseconds() || w.DownCapped || w.UpCapped {
		t.Fatalf("expected %.2f Mbps for %v, got %+v", expected, plan.target, w)
	}
	t.Logf("expected %.2f Mbps, measured download %.2f Mbps (%d ms) and upload %.2f Mbps (%d ms)", expected, *w.Down, w.DownMS, *w.Up, w.UpMS)
}
func TestWireGuardAndReset(t *testing.T) {
	n := int64(128 * mib)
	g := wireGuard{limit: 50 * mib, initial: n, counter: func() (int64, error) { return n, nil }}
	n += 49 * mib
	if _, err := g.allow(); !errors.Is(err, budgetReached) {
		t.Fatal(err)
	}
	n = 1
	if _, err := g.allow(); !errors.Is(err, countersLost) {
		t.Fatal(err)
	}
}

func TestBudgetCountsOnlyTestConnections(t *testing.T) {
	meter := &speedTraffic{}
	a, b := net.Pipe()
	defer a.Close()
	defer b.Close()
	charged := meter.wrap(a)
	send := func(source, target net.Conn, n int) {
		done := make(chan error, 1)
		go func() { _, e := source.Write(make([]byte, n)); done <- e }()
		if _, e := io.CopyN(io.Discard, target, int64(n)); e != nil {
			t.Fatal(e)
		}
		if e := <-done; e != nil {
			t.Fatal(e)
		}
	}
	send(charged, b, 4000)
	send(b, charged, 6000)
	x, y := net.Pipe()
	defer x.Close()
	defer y.Close()
	send(x, y, 64000)
	if meter.total.Load() != 10000 {
		t.Fatal("unrelated traffic entered the test's quota", meter.total.Load())
	}
}
func TestEchoAndLoadedSampleOnLoopback(t *testing.T) {
	ip := net.ParseIP("127.0.0.1")
	p, e := echoTest(context.Background(), "lo", ip, 3, false)
	if e != nil || p.Sent != 3 || p.Received != 3 || p.Loss != 0 || p.RTT == nil || p.Jitter == nil {
		t.Fatalf("idle: %v %v", p, e)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 650*time.Millisecond)
	defer cancel()
	p, e = echoTest(ctx, "lo", ip, 160, true)
	if e != nil || p == nil || p.RTT == nil || p.Received < 2 || p.Sent >= 160 {
		t.Fatalf("under-load sample: %v %v", p, e)
	}
}
