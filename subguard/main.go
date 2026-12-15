package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"strconv"
	"strings"
	"time"
	"unicode"
)

const stateDir = "/etc/mashiro-subguard"

func validProfile(p string) bool {
	return p != "" && len(p) <= 255 && p != "." && p != ".." && !strings.ContainsAny(p, "/\\") && strings.IndexFunc(p, unicode.IsControl) < 0
}

type quotaView struct {
	Header  string          `json:"userinfo,omitempty"`
	Note    json.RawMessage `json:"quota_note,omitempty"`
	Checked int64           `json:"checked_at,omitempty"`
	Stale   bool            `json:"stale,omitempty"`
	Reason  string          `json:"reason,omitempty"`
	Until   int64           `json:"retry_at,omitempty"`
}

func (s store) quotaView(profile, key string, previous error) (quotaView, error) {
	var v quotaView
	err := s.access(false, false, func(l *ledger, now int64) error {
		q, a := l.Samples[key], l.Accounts[profile]
		v.Header, v.Checked, v.Stale = q.Header, q.Checked, q.Failed
		v.Note = q.Note
		if previous != nil {
			var d deferred
			if errors.As(previous, &d) {
				v.Reason, v.Until = d.reason, d.until
				if d.reason != "quota_cache" && d.reason != "in_progress" {
					v.Stale = true
				}
			} else {
				v.Stale, v.Reason = true, "query_failed"
			}
		}
		if a.Hold > now {
			v.Stale, v.Reason, v.Until = true, a.Reason, a.Hold
		}
		if q.Checked > 0 && now-q.Checked >= 2*window {
			v.Stale = true
		}
		return nil
	})
	return v, err
}

func invoke(s store, args []string, input io.Reader, output io.Writer) error {
	if len(args) > 0 {
		switch {
		case args[0] == "init" && len(args) == 1:
			if err := os.MkdirAll(s.dir, 0700); err != nil {
				return err
			}
			return s.access(true, true, func(*ledger, int64) error { return nil })
		case args[0] == "status":
			return s.access(false, false, func(l *ledger, now int64) error {
				type usage struct {
					account
					Reserved  int `json:"reserved"`
					Remaining int `json:"remaining"`
				}
				counts := map[string]int{}
				for _, p := range args[1:] {
					if !validProfile(p) {
						return errors.New("invalid subscription name")
					}
					counts[p] = 0
				}
				for p := range l.Accounts {
					counts[p] = 0
				}
				for _, e := range l.Requests {
					counts[e.Profile]++
				}
				profiles := map[string]usage{}
				for p, used := range counts {
					profiles[p] = usage{l.Accounts[p], used, limit - used}
				}
				type status struct {
					At       int64            `json:"as_of"`
					Limit    int              `json:"limit"`
					Window   int64            `json:"window_seconds"`
					Reserved int              `json:"reserved"`
					Events   []event          `json:"requests"`
					Accounts map[string]usage `json:"profiles"`
					Scope    string           `json:"limit_scope"`
				}
				return json.NewEncoder(output).Encode(status{now, limit, window, len(l.Requests), l.Requests, profiles, "per_subscription"})
			})
		}
	}
	if len(args) < 2 || !validProfile(args[1]) {
		return errors.New("invalid subscription command")
	}
	op, p := args[0], args[1]
	if op == "clear-notice" && len(args) == 2 {
		return s.access(false, true, func(l *ledger, now int64) error {
			a := l.Accounts[p]
			if a.Reason == "provider_notice" {
				a.Hold, a.Reason = 0, ""
				l.Accounts[p] = a
			}
			return nil
		})
	}
	q, err := readRequest(input)
	if err != nil {
		return err
	}
	switch op {
	case "read", "quota":
		if len(args) != 2 {
			return errors.New("invalid quota arguments")
		}
		var fetchErr error
		var reply response
		if op == "quota" {
			h, e := os.CreateTemp("/tmp", "openclash-quota-header-")
			if e != nil {
				return e
			}
			h.Close()
			defer os.Remove(h.Name())
			body, e := os.CreateTemp("/tmp", "openclash-quota-body-")
			if e != nil {
				return e
			}
			body.Close()
			defer os.Remove(body.Name())
			reply, fetchErr = s.transfer(p, op, q, body.Name(), h.Name(), curlHop)
		}
		v, e := s.quotaView(p, sampleID(p, q.endpoint), fetchErr)
		if e != nil {
			return e
		}
		if op == "quota" && fetchErr == nil && reply.userinfo == "" && len(reply.note) == 0 && v.Reason == "" {
			v.Reason = "no_usage_header"
		} else if op == "quota" && v.Reason == "query_failed" && reply.code >= 400 {
			v.Reason = "http_" + strconv.Itoa(reply.code)
		}
		return json.NewEncoder(output).Encode(v)
	case "scheduled", "manual":
		if len(args) != 4 {
			return errors.New("missing OpenClash download paths")
		}
		res, e := s.transfer(p, op, q, args[2], args[3], curlHop)
		if e != nil {
			var d deferred
			if errors.As(e, &d) {
				fmt.Fprintf(output, "000 %d %s\n", d.until, d.reason)
			} else {
				fmt.Fprintf(output, "%03d 0 failed\n", res.code)
			}
			return e
		}
		fmt.Fprintf(output, "%03d 0 ok\n", res.code)
		return nil
	}
	return errors.New("unknown subscription command")
}

func main() {
	s := store{stateDir, func() int64 { return time.Now().Unix() }}
	err := invoke(s, os.Args[1:], os.Stdin, os.Stdout)
	if err != nil {
		// Never print a provider URL, raw redirect, credentials or curl stderr.
		var d deferred
		if errors.As(err, &d) {
			os.Exit(3)
		}
		fmt.Fprintln(os.Stderr, "OpenClash subscription request unavailable")
		os.Exit(1)
	}
}
