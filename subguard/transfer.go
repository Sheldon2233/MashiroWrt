package main

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/url"
	"os"
	"os/exec"
	"strconv"
	"strings"
	"time"
	"unicode"
)

type request struct {
	endpoint string
	headers  []string
}
type response struct {
	code                           int
	redirect, userinfo, retryAfter string
	note                           json.RawMessage
}
type wire func(context.Context, request, string, string, bool) (response, error)

func validURL(raw string) (*url.URL, error) {
	u, err := url.Parse(raw)
	if err != nil || u.Hostname() == "" || (u.Scheme != "http" && u.Scheme != "https") || strings.IndexFunc(raw, unicode.IsControl) >= 0 {
		return nil, errors.New("invalid subscription URL")
	}
	u.Fragment, u.RawFragment = "", ""
	return u, nil
}

// OpenClash supplies the URL, UA and optional headers over stdin. The ledger
// stores only a digest of the URL, never the address, token or authentication.
func readRequest(r io.Reader) (request, error) {
	b := bufio.NewScanner(r)
	b.Buffer(make([]byte, 4096), 1024*1024)
	if !b.Scan() {
		return request{}, errors.New("missing subscription URL")
	}
	u, err := validURL(b.Text())
	if err != nil {
		return request{}, err
	}
	q := request{endpoint: u.String()}
	for b.Scan() {
		h := b.Text()
		if h == "" {
			continue
		}
		k, _, ok := strings.Cut(h, ":")
		if !ok || strings.TrimSpace(k) == "" || strings.IndexFunc(h, func(r rune) bool { return r != '\t' && unicode.IsControl(r) }) >= 0 {
			return request{}, errors.New("invalid subscription header")
		}
		q.headers = append(q.headers, h)
	}
	return q, b.Err()
}

func curlQuote(v string) string {
	return "\"" + strings.NewReplacer("\\", "\\\\", "\"", "\\\"", "\t", "\\t").Replace(v) + "\""
}

func safeUserinfo(value string) string {
	fields := map[string]string{}
	for _, part := range strings.Split(value, ";") {
		k, v, ok := strings.Cut(part, "=")
		if !ok {
			continue
		}
		k, v = strings.ToLower(strings.TrimSpace(k)), strings.TrimSpace(v)
		switch k {
		case "upload", "download", "total", "expire":
		default:
			continue
		}
		n, err := strconv.ParseUint(v, 10, 64)
		if err == nil {
			fields[k] = strconv.FormatUint(n, 10)
		}
	}
	var out []string
	for _, k := range []string{"upload", "download", "total", "expire"} {
		if v, ok := fields[k]; ok {
			out = append(out, k+"="+v)
		}
	}
	return strings.Join(out, "; ")
}

func curlHop(ctx context.Context, q request, body, header string, quota bool) (response, error) {
	// One new curl process per HTTP hop: no automatic redirects, libcurl
	// retries, URL glob expansion, reused HTTP sessions, or user curlrc.
	args := []string{"-q", "--globoff", "--proto", "=http,https", "--http1.1", "--no-location", "--retry", "0", "--silent",
		"--connect-timeout", "15", "--max-time", "170", "--speed-time", "30", "--speed-limit", "1",
		"--dump-header", header, "--output", body, "--write-out", "%{http_code}\n%{redirect_url}"}
	if quota {
		args = append(args, "--max-time", "10", "--max-filesize", "4194304")
	}
	args = append(args, "--config", "-")
	var config strings.Builder
	fmt.Fprintln(&config, "url = "+curlQuote(q.endpoint))
	for _, h := range q.headers {
		fmt.Fprintln(&config, "header = "+curlQuote(h))
	}
	cmd := exec.CommandContext(ctx, "/usr/bin/curl", args...)
	cmd.Stdin = strings.NewReader(config.String())
	raw, runErr := cmd.Output()
	status, redirect, _ := strings.Cut(string(raw), "\n")
	code, _ := strconv.Atoi(strings.TrimSpace(status))
	res := response{code: code, redirect: strings.TrimSpace(redirect)}
	f, err := os.Open(header)
	if err != nil {
		return res, errors.New("missing HTTP response headers")
	}
	defer f.Close()
	scan := bufio.NewScanner(io.LimitReader(f, 1024*1024))
	scan.Buffer(make([]byte, 4096), 1024*1024)
	for scan.Scan() {
		line := scan.Text()
		if strings.HasPrefix(line, "HTTP/") {
			res.userinfo, res.retryAfter = "", ""
			continue
		}
		k, v, ok := strings.Cut(line, ":")
		if !ok {
			continue
		}
		switch strings.ToLower(k) {
		case "subscription-userinfo":
			res.userinfo = safeUserinfo(v)
		case "retry-after":
			res.retryAfter = strings.TrimSpace(v)
		}
	}
	if runErr != nil || scan.Err() != nil {
		return res, errors.New("subscription transport failed")
	}
	if res.code == 200 && res.userinfo == "" {
		// Reuse the same note reader as the dashboard's stored YAML. Read only
		// the response already received by this single guarded GET.
		parser := exec.CommandContext(ctx, "/usr/bin/lua", "-e", `
local note = require("luci.model.mashiro_quota_notes").read(os.getenv("MASHIRO_QUOTA_NOTE_FILE"))
if note and note.ok then print(require("luci.jsonc").stringify(note)) end
`)
		parser.Env = append(os.Environ(), "MASHIRO_QUOTA_NOTE_FILE="+body)
		if data, e := parser.Output(); e == nil && len(data) <= 1024 && json.Valid(data) {
			res.note = json.RawMessage(strings.TrimSpace(string(data)))
		}
	}
	return res, nil
}

func (s store) finish(profile, key string, res response, success bool, ended map[uint64]int64) error {
	return s.access(false, true, func(l *ledger, now int64) error {
		for i := range l.Requests {
			e := &l.Requests[i]
			if stamp, ok := ended[e.ID]; ok && stamp >= e.At && stamp <= now {
				e.Ended = stamp
			}
		}
		q := l.Samples[key]
		q.BusyUntil = 0
		q.Failed = true
		if success {
			if res.userinfo != "" || len(res.note) != 0 {
				q.Header, q.Note, q.Checked, q.Failed = res.userinfo, res.note, now, false
			}
		}
		l.Samples[key] = q
		if res.code == 429 || res.code == 401 || res.code == 403 || (res.code == 503 && res.retryAfter != "") {
			until := retryUntil(res.retryAfter, now)
			if res.code != 503 {
				until = max(until, now+window)
			}
			a := l.Accounts[profile]
			if until > a.Hold {
				a.Hold, a.Reason = until, fmt.Sprintf("http_%d", res.code)
				l.Accounts[profile] = a
			}
		}
		return nil
	})
}

func (s store) transfer(profile, source string, q request, body, header string, send wire) (res response, err error) {
	key := sampleID(profile, q.endpoint)
	timeout := 175 * time.Second
	if source == "quota" {
		timeout = 15 * time.Second
	}
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()
	id, err := s.reserve(profile, source, key, 0)
	if err != nil {
		return
	}
	ended := make(map[uint64]int64, 1)
	defer func() {
		success := err == nil && (res.code == 200 || res.code == 304)
		if e := s.finish(profile, key, res, success, ended); e != nil {
			err = e
		}
	}()
	for hop := 0; ; hop++ {
		if ctx.Err() != nil {
			return res, errors.New("subscription timeout")
		}
		if hop > 0 {
			if id, err = s.reserve(profile, source, key, hop); err != nil {
				return
			}
		}
		res, err = send(ctx, q, body, header, source == "quota")
		ended[id] = s.now()
		if err != nil {
			return
		}
		switch res.code {
		case 200, 304:
			return
		case 301, 302, 303, 307, 308:
			if hop >= 5 {
				return res, errors.New("too many subscription redirects")
			}
			next, e := validURL(res.redirect)
			if e != nil {
				return res, errors.New("invalid subscription redirect")
			}
			old, _ := url.Parse(q.endpoint)
			if old.Scheme == "https" && next.Scheme != "https" {
				return res, errors.New("insecure subscription redirect")
			}
			if !strings.EqualFold(old.Host, next.Host) || old.Scheme != next.Scheme {
				allowed := make([]string, 0, len(q.headers))
				for _, h := range q.headers {
					k, _, _ := strings.Cut(h, ":")
					if strings.EqualFold(k, "User-Agent") || strings.EqualFold(k, "Accept") {
						allowed = append(allowed, h)
					}
				}
				q.headers = allowed
				next.User = nil
			}
			q.endpoint = next.String()
		default:
			return res, fmt.Errorf("HTTP %d", res.code)
		}
	}
}
