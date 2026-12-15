package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

// In the shell integration test the production helper is replaced with this
// executable bound to a private temporary ledger. No production profile or
// subscription address is passed to the test process.
func TestMain(m *testing.M) {
	if dir := os.Getenv("SUBGUARD_FIXTURE_LEDGER"); dir != "" {
		err := invoke(store{dir, func() int64 { return time.Now().Unix() }}, os.Args[1:], os.Stdin, os.Stdout)
		var d deferred
		switch {
		case err == nil:
			os.Exit(0)
		case errors.As(err, &d):
			os.Exit(3)
		default:
			os.Exit(1)
		}
	}
	os.Exit(m.Run())
}

func TestInstalledOpenClashDownloadFunction(t *testing.T) {
	s := store{t.TempDir(), func() int64 { return time.Now().Unix() }}
	if err := invoke(s, []string{"init"}, nil, io.Discard); err != nil {
		t.Fatal(err)
	}
	executable, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	src, err := os.ReadFile("/usr/share/openclash/openclash_curl.sh")
	if err != nil {
		t.Skip("native OpenClash source unavailable")
	}
	if !bytes.Contains(src, []byte("/usr/libexec/mashiro-subguard")) {
		t.Fatal("native download hook missing")
	}
	dir := t.TempDir()
	native := filepath.Join(dir, "native.sh")
	if err = os.WriteFile(native, bytes.ReplaceAll(src, []byte("/usr/libexec/mashiro-subguard"), []byte(executable)), 0600); err != nil {
		t.Fatal(err)
	}
	var hits atomic.Int64
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits.Add(1)
		if r.Header.Get("X-Example") != "test" || r.UserAgent() != "native-fixture" {
			t.Error("native headers lost")
		}
		w.Header().Set("Subscription-Userinfo", "total=900; download=40; upload=2")
		fmt.Fprint(w, "proxies: []\n")
	}))
	defer srv.Close()
	script := `. "$1"
LOG_WARN() { :; }
LOG_OUT() { :; }
GET_ETAG_BY_PATH() { :; }
name=mock
OC_SUB_SOURCE=scheduled
DEFER_ETAG_SAVE=1
DOWNLOAD_FILE_CURL "$2" "$3" "$4" native-fixture "" "X-Example: test"
rc=$?
printf '%s %s' "$rc" "${SUB_DEFER_UNTIL:-0}"
exit "$rc"
`
	sh := func(endpoint string) (string, error) {
		cmd := exec.Command("/bin/sh", "-c", script, "fixture", native, endpoint, filepath.Join(dir, "download"), filepath.Join(dir, "config"))
		cmd.Env = append(os.Environ(), "SUBGUARD_FIXTURE_LEDGER="+s.dir, "no_proxy=127.0.0.1", "NO_PROXY=127.0.0.1")
		out, e := cmd.CombinedOutput()
		return string(out), e
	}
	if out, err := sh(srv.URL); err != nil || out != "0 0" {
		t.Fatalf("native download: %q %v", out, err)
	}
	q := request{endpoint: srv.URL, headers: []string{"User-Agent: native-fixture", "X-Example: test"}}
	v, err := s.quotaView("mock", sampleID("mock", q.endpoint), nil)
	if err != nil || v.Header != "upload=2; download=40; total=900" {
		t.Fatalf("download header not reusable: %#v %v", v, err)
	}
	if out, err := sh(srv.URL); err == nil || !strings.HasPrefix(out, "3 ") {
		t.Fatalf("duplicate not deferred: %q %v", out, err)
	}
	if out, err := sh(srv.URL + "\nhttps://never.invalid"); err == nil || !strings.HasPrefix(out, "1 ") {
		t.Fatalf("malformed URL accepted: %q %v", out, err)
	}
	if hits.Load() != 1 {
		t.Fatalf("duplicate reached server: %d", hits.Load())
	}
	// A genuinely new explicit usage query must still send one GET via curl.
	var out bytes.Buffer
	err = invoke(s, []string{"quota", "other"}, strings.NewReader(srv.URL+"\nUser-Agent: native-fixture\nX-Example: test\n"), &out)
	v = quotaView{}
	if err != nil || json.Unmarshal(out.Bytes(), &v) != nil || v.Checked == 0 || hits.Load() != 2 {
		t.Fatalf("manual usage query: %#v %v", v, err)
	}
	checked(t, s, 2)
	t.Log("native OpenClash shell preserved the download and headers, suppressed duplicates, and served the cached quota")
}

func fresh(t *testing.T) (store, *atomic.Int64) {
	t.Helper()
	clock := new(atomic.Int64)
	clock.Store(1800000000)
	s := store{t.TempDir(), clock.Load}
	if err := invoke(s, []string{"init"}, nil, io.Discard); err != nil {
		t.Fatal(err)
	}
	return s, clock
}

func checked(t *testing.T, s store, want int) {
	t.Helper()
	if err := s.access(false, false, func(l *ledger, _ int64) error {
		if len(l.Requests) != want {
			return fmt.Errorf("ledger has %d reservations, want %d", len(l.Requests), want)
		}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
}

func TestParallelLimitAndRestart(t *testing.T) {
	s, clock := fresh(t)
	var calls [2]atomic.Int64
	profiles := []string{"sample-a", "sample-b"}
	var wg sync.WaitGroup
	for i := 0; i < 160; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			q := request{endpoint: fmt.Sprintf("http://127.0.0.1/mock/%d", i)}
			_, err := s.transfer(profiles[i%2], "quota", q, "", "", func(context.Context, request, string, string, bool) (response, error) {
				calls[i%2].Add(1)
				return response{code: 200}, nil
			})
			var denied deferred
			if err != nil && (!errors.As(err, &denied) || denied.reason != "daily_budget") {
				t.Errorf("unexpected error: %v", err)
			}
		}(i)
	}
	wg.Wait()
	if calls[0].Load() != 50 || calls[1].Load() != 50 {
		t.Fatalf("sent %d and %d of 80 per subscription", calls[0].Load(), calls[1].Load())
	}
	checked(t, s, 100)
	reopened := store{s.dir, clock.Load}
	clock.Add(window - 1)
	if _, err := reopened.reserve("sample-a", "quota", "fresh", 0); err == nil {
		t.Fatal("reset at midnight or restart")
	}
	clock.Add(1)
	if _, err := reopened.reserve("sample-a", "quota", "fresh", 0); err != nil {
		t.Fatal(err)
	}
	checked(t, reopened, 1)
	t.Log("80 concurrent requests per subscription: each admitted 50 and refused 30, with reservations preserved after restart")
}

func TestLegacyReservationsKeepTheirProfile(t *testing.T) {
	s, clock := fresh(t)
	now := clock.Load()
	old := fmt.Sprintf(`{"version":1,"high_time":%d,"requests":[{"at":%d,"profile":"sample-a","source":"quota"},{"at":%d,"profile":"sample-b","source":"manual"}],"accounts":{"sample-a":{"hold_until":%d,"reason":"provider_notice"}},"samples":{}}`, now, now-20, now, now+600)
	if err := os.WriteFile(filepath.Join(s.dir, "ledger.json"), []byte(old), 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := s.reserve("sample-a", "manual", "new", 0); err == nil {
		t.Fatal("lost provider hold")
	}
	if _, err := s.reserve("sample-b", "quota", "another", 0); err != nil {
		t.Fatal(err)
	}
	var out bytes.Buffer
	if err := invoke(s, []string{"status", "sample-a", "sample-b"}, nil, &out); err != nil {
		t.Fatal(err)
	}
	var result struct {
		Profiles map[string]struct {
			Reserved  int
			Remaining int
		}
	}
	if err := json.Unmarshal(out.Bytes(), &result); err != nil {
		t.Fatal(err)
	}
	n, m := result.Profiles["sample-a"], result.Profiles["sample-b"]
	if n.Reserved != 1 || n.Remaining != 49 || m.Reserved != 2 || m.Remaining != 48 {
		t.Fatal("legacy counts were not attributed to the original profiles")
	}
}

func TestNativeCurlRedirectCacheAndBackoff(t *testing.T) {
	s, clock := fresh(t)
	t.Setenv("NO_PROXY", "127.0.0.1")
	t.Setenv("no_proxy", "127.0.0.1")
	var hits atomic.Int64
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits.Add(1)
		if r.Method != "GET" || r.UserAgent() != "OpenClash/subguard-test" {
			t.Errorf("unexpected request")
		}
		switch r.URL.Path {
		case "/go":
			http.Redirect(w, r, "/file", 302)
		case "/file":
			w.Header().Set("Subscription-Userinfo", "total=1000; download=200; upload=5; expire=2000000000; secret=canary")
			w.Header().Set("ETag", `"test-V1"`)
			if r.Header.Get("If-None-Match") == `"test-V1"` {
				w.WriteHeader(304)
				return
			}
			fmt.Fprint(w, "proxies: []\n")
		case "/limited":
			w.Header().Set("Retry-After", "172800")
			w.WriteHeader(429)
		}
	}))
	defer srv.Close()
	body, hdr := filepath.Join(t.TempDir(), "body"), filepath.Join(t.TempDir(), "hdr")
	url := srv.URL + "/go?token=private-canary"
	requestFor := func(url string) io.Reader { return strings.NewReader(url + "\nUser-Agent: OpenClash/subguard-test\n") }
	var out bytes.Buffer
	if err := invoke(s, []string{"scheduled", "sample", body, hdr}, requestFor(url), &out); err != nil || !strings.HasPrefix(out.String(), "200") {
		t.Fatalf("download: %v %s", err, &out)
	}
	raw, _ := os.ReadFile(body)
	if string(raw) != "proxies: []\n" {
		t.Fatalf("body %q", raw)
	}
	for i := 0; i < 300; i++ {
		out.Reset()
		if err := invoke(s, []string{"read", "sample"}, requestFor(url), &out); err != nil {
			t.Fatal(err)
		}
	}
	var v quotaView
	if err := json.Unmarshal(out.Bytes(), &v); err != nil || v.Checked != clock.Load() || !strings.Contains(v.Header, "total=1000") {
		t.Fatalf("cached metadata: %v %#v", err, v)
	}
	out.Reset()
	if err := invoke(s, []string{"quota", "sample"}, requestFor(url), &out); err != nil {
		t.Fatal(err)
	}
	if hits.Load() != 4 {
		t.Fatalf("manual query after download: got %d total requests, want 4", hits.Load())
	}
	out.Reset()
	if err := invoke(s, []string{"quota", "sample"}, requestFor(url), &out); err != nil {
		t.Fatal(err)
	}
	if hits.Load() != 4 || !strings.Contains(out.String(), "quota_cache") {
		t.Fatal("repeat quota lookup was not coalesced")
	}
	clock.Add(fileSpacing + 1)
	req := strings.NewReader(srv.URL + "/file\nUser-Agent: OpenClash/subguard-test\nIf-None-Match: \"test-V1\"\n")
	out.Reset()
	if err := invoke(s, []string{"manual", "sample", body, hdr}, req, &out); err != nil || !strings.HasPrefix(out.String(), "304") {
		t.Fatalf("etag: %s %v", &out, err)
	}
	out.Reset()
	err := invoke(s, []string{"manual", "limited", body, hdr}, requestFor(srv.URL+"/limited"), &out)
	if err == nil || !strings.HasPrefix(out.String(), "429") {
		t.Fatal("429 was not reported")
	}
	if err := invoke(s, []string{"clear-notice", "limited"}, nil, io.Discard); err != nil {
		t.Fatal(err)
	}
	if err := invoke(s, []string{"quota", "limited"}, requestFor(srv.URL+"/limited"), &out); err != nil {
		t.Fatal(err)
	}
	clock.Add(window + 1)
	var d deferred
	if _, err := s.transfer("limited", "manual", request{endpoint: srv.URL + "/limited"}, "", "", curlHop); !errors.As(err, &d) || d.reason != "http_429" {
		t.Fatalf("Retry-After not honored: %v", err)
	}
	if hits.Load() != 6 {
		t.Fatalf("unexpected retries: %d", hits.Load())
	}
	state, _ := os.ReadFile(filepath.Join(s.dir, "ledger.json"))
	for _, secret := range []string{"canary", "127.0.0.1", "/file"} {
		if bytes.Contains(state, []byte(secret)) {
			t.Fatalf("stored private URL/header data")
		}
	}
	t.Log("300 passive reads sent 0 requests; redirect charged twice; conditional 304 and 429 Retry-After verified with native curl on loopback")
}

func TestConcurrentSameSubscriptionAndFailClosed(t *testing.T) {
	s, clock := fresh(t)
	entered, release := make(chan bool), make(chan bool)
	var calls atomic.Int64
	q := request{endpoint: "http://127.0.0.1/fake"}
	wire := func(context.Context, request, string, string, bool) (response, error) {
		calls.Add(1)
		entered <- true
		<-release
		return response{code: 200, userinfo: "total=400"}, nil
	}
	done := make(chan error)
	go func() { _, err := s.transfer("one", "scheduled", q, "", "", wire); done <- err }()
	<-entered
	never := func(context.Context, request, string, string, bool) (response, error) {
		t.Fatal("duplicate transfer")
		return response{}, nil
	}
	for _, op := range []string{"quota", "scheduled", "manual"} {
		for i := 0; i < 4; i++ {
			if _, err := s.transfer("one", op, q, "", "", never); err == nil {
				t.Fatal("duplicate admitted")
			}
		}
	}
	close(release)
	if err := <-done; err != nil {
		t.Fatal(err)
	}
	if calls.Load() != 1 {
		t.Fatal("expected a single transfer")
	}
	clock.Add(-60)
	if _, err := s.transfer("clock", "manual", q, "", "", never); err == nil {
		t.Fatal("backward clock accepted")
	}
	if err := os.WriteFile(filepath.Join(s.dir, "ledger.json"), []byte("{"), 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := s.transfer("x", "manual", q, "", "", never); err == nil {
		t.Fatal("damaged ledger admitted request")
	}
	if err := os.Remove(filepath.Join(s.dir, "ledger.json")); err != nil {
		t.Fatal(err)
	}
	if _, err := s.transfer("x", "manual", q, "", "", never); err == nil {
		t.Fatal("missing ledger admitted request")
	}
}

func TestRedirectAtLastSlotAndHeaderPrivacy(t *testing.T) {
	s, _ := fresh(t)
	key := "test"
	for i := 0; i < 49; i++ {
		if _, err := s.reserve("new", "manual", key, 1); err != nil {
			t.Fatal(err)
		}
	}
	n := 0
	send := func(context.Context, request, string, string, bool) (response, error) {
		n++
		return response{code: 302, redirect: "https://different.invalid/next"}, nil
	}
	q := request{"https://source.invalid/start", []string{"Authorization: Bearer test", "User-Agent: test"}}
	var d deferred
	if _, err := s.transfer("new", "manual", q, "", "", send); !errors.As(err, &d) || n != 1 {
		t.Fatal("redirect overflow", n, err)
	}
	checked(t, s, 50)
	if _, err := s.reserve("other", "manual", "another", 0); err != nil {
		t.Fatal("one full account blocked another", err)
	}
	s, _ = fresh(t)
	n = 0
	send = func(_ context.Context, r request, _, _ string, _ bool) (response, error) {
		n++
		if n == 1 {
			return response{code: 302, redirect: "https://different.invalid/end"}, nil
		}
		if len(r.headers) != 1 || r.headers[0] != "User-Agent: test" {
			t.Fatal("credentials forwarded to new origin")
		}
		return response{code: 200}, nil
	}
	if _, err := s.transfer("new", "manual", q, "", "", send); err != nil {
		t.Fatal(err)
	}
	if retryUntil(time.Unix(1800003600, 0).UTC().Format(http.TimeFormat), 1800000000) != 1800003600 {
		t.Fatal("HTTP-date Retry-After")
	}
}
