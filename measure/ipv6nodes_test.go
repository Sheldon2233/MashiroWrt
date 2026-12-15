package main

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestGroupCatalogUsesOnlyDirectRealMembers(t *testing.T) {
	const payload = `{"proxies":{
		"A/B":{"type":"Selector","all":["main","main","sub","DIRECT","剩余流量：50 GB"]},
		"sub":{"type":"Selector","all":["other"]},
		"main":{"type":"Trojan"},"other":{"type":"VLESS"},
		"DIRECT":{"type":"Direct"},"剩余流量：50 GB":{"type":"Trojan"}
	}}`
	c := core{origin: "http://127.0.0.1:9090", client: &http.Client{Transport: scanTransport(func(r *http.Request) (*http.Response, error) {
		if r.URL.Path != "/proxies" {
			t.Fatalf("unexpected catalog endpoint: %s", r.URL.Path)
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(payload))}, nil
	})}}
	names, whole, err := c.newTargets(context.Background(), "A/B")
	if err != nil || whole || len(names) != 1 || names[0].Name != "main" {
		t.Fatalf("group nodes = %v, error = %v", names, err)
	}
	if _, _, err = c.newTargets(context.Background(), "missing"); err == nil {
		t.Fatal("missing selector must not fall back to the full catalog")
	}
}

func TestGroupIPv6SnapshotKeepsOtherGroupsOfSameRevision(t *testing.T) {
	state := State{Kind: "ipv6", Status: "done", ID: "0123456789abcdef01234567", Profile: "test.yaml", Revision: "rev"}
	file := filepath.Join(t.TempDir(), "ipv6.ndjson")
	var source bytes.Buffer
	enc := json.NewEncoder(&source)
	for _, item := range []any{state, Row{Name: "updated", Status: "offline"}, Row{Name: "other group", Status: "ok"}} {
		if err := enc.Encode(item); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.WriteFile(file, source.Bytes(), 0600); err != nil {
		t.Fatal(err)
	}
	var retained bytes.Buffer
	if err := retainOtherCapabilities(file, state, map[string]bool{"updated": true}, json.NewEncoder(&retained)); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(retained.String(), "other group") || strings.Contains(retained.String(), "updated") {
		t.Fatal(retained.String())
	}
	retained.Reset()
	state.Revision = "new revision"
	if err := retainOtherCapabilities(file, state, nil, json.NewEncoder(&retained)); err != nil || retained.Len() != 0 {
		t.Fatalf("stale rows: %q, err: %v", retained.String(), err)
	}
}

type scanTransport func(*http.Request) (*http.Response, error)

func (f scanTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestIPv6CapabilityRequiresRealDestination(t *testing.T) {
	for _, tc := range []struct {
		v6, normal bool
		want       string
	}{{true, true, "ok"}, {false, true, "v6_failed"}, {false, false, "offline"}} {
		c := core{origin: "http://127.0.0.1:9090", client: &http.Client{Transport: scanTransport(func(r *http.Request) (*http.Response, error) {
			if r.Method != "GET" || !strings.HasSuffix(r.URL.Path, "/delay") {
				t.Fatal("scan changed a selector")
			}
			dest, e := url.Parse(r.URL.Query().Get("url"))
			if e != nil {
				t.Fatal(e)
			}
			code := 504
			body := "{}"
			if dest.String() == delayCheck {
				if tc.normal {
					code = 200
				}
			} else {
				ip := net.ParseIP(dest.Hostname())
				if ip == nil || ip.To4() != nil || dest.Scheme != "https" {
					t.Fatal("non-IPv6 capability check", dest)
				}
				if tc.v6 {
					code = 200
				}
			}
			if code == 200 {
				body = `{"delay":27}`
			}
			return &http.Response{StatusCode: code, Body: io.NopCloser(strings.NewReader(body)), Header: make(http.Header), Request: r}, nil
		})}}
		target := nodeTarget{Name: "sample / node"}
		base := c.timedDelay(context.Background(), target, delayCheck, "204", 3000)
		r := c.nodeIPv6(context.Background(), target, base, 0)
		if r.TCP6 != tc.want || (r.TCP6 == "ok") != (r.Evidence != "") {
			t.Fatal(r, tc)
		}
	}
	for _, s := range []string{"剩余流量：42G", "超过12小时请更新", "流量重置剩余3天", "官网连接 https://example.org"} {
		if !noticeName.MatchString(s) {
			t.Fatal("non-node queued", s)
		}
	}
	if noticeName.MatchString("ExampleNode A") {
		t.Fatal("real node was skipped")
	}
}

func TestQuickCheckKeepsOrdinaryRTTAndReusesControl(t *testing.T) {
	seen := map[string]int{}
	c := core{origin: "http://127.0.0.1:9090", client: &http.Client{Transport: scanTransport(func(r *http.Request) (*http.Response, error) {
		query := r.URL.Query()
		target := query.Get("url")
		seen[target]++
		code, body := 200, `{"delay":47}`
		switch target {
		case delayCheck:
			if query.Get("expected") != "204" {
				t.Fatal("wrong latency control")
			}
		case ipv6Checks[0].target:
			code, body = 504, "{}"
		case ipv6Checks[1].target:
			body = `{"delay":137}`
			if query.Get("expected") != "200" {
				t.Fatal("wrong IPv6 check")
			}
		default:
			t.Fatal("unexpected target")
		}
		return &http.Response{StatusCode: code, Body: io.NopCloser(strings.NewReader(body)), Header: make(http.Header), Request: r}, nil
	})}}
	target := nodeTarget{Name: "demo"}
	base := c.timedDelay(context.Background(), target, delayCheck, "204", 3000)
	row := c.nodeIPv6(context.Background(), target, base, 0)
	if row.MS != 47 || row.TCP6 != "ok" || row.Evidence != ipv6Checks[1].witness || seen[delayCheck] != 1 {
		t.Fatalf("%+v", row)
	}
}

func TestNativeProviderCanUseGroupEndpoint(t *testing.T) {
	c := core{origin: "http://127.0.0.1:9090", client: &http.Client{Transport: scanTransport(func(r *http.Request) (*http.Response, error) {
		var data string
		switch r.URL.Path {
		case "/proxies":
			data = `{"proxies":{"ExampleGroup":{"type":"Selector","all":["ExampleNode"]}}}`
		case "/providers/proxies":
			data = `{"providers":{"ExampleGroup":{"vehicleType":"File","proxies":[{"name":"ExampleNode","type":"Trojan"}]}}}`
		case "/group/ExampleGroup/delay":
			if r.URL.Query().Get("expected") != "204" {
				t.Fatal("missing native expected status")
			}
			data = `{"ExampleNode":38}`
		default:
			t.Fatalf("unexpected route %s", r.URL.Path)
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(data))}, nil
	})}}
	targets, whole, err := c.newTargets(context.Background(), "ExampleGroup")
	if err != nil || !whole || len(targets) != 1 || targets[0].Provider != "ExampleGroup" {
		t.Fatalf("group membership: %+v %v %v", targets, whole, err)
	}
	delays, err := c.groupDelay(context.Background(), "ExampleGroup", delayCheck, "204")
	if err != nil || delays["ExampleNode"] != 38 {
		t.Fatalf("native results: %v %v", delays, err)
	}
}
