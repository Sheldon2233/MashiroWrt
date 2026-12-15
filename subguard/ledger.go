package main

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"syscall"
	"time"
)

const (
	window = int64(86400)
	// Only unfinished or legacy reservations need the extra transport timeout.
	retention    = window + 180
	limit        = 50
	quotaSpacing = int64(60)
	fileSpacing  = int64(15 * 60)
)

type event struct {
	At      int64  `json:"at"`
	Profile string `json:"profile"`
	Source  string `json:"source"`
	Hop     int    `json:"hop,omitempty"`
	ID      uint64 `json:"id,omitempty"`
	Ended   int64  `json:"ended,omitempty"`
}

func (e event) expires() int64 {
	if e.Ended != 0 {
		return e.Ended + window
	}
	return e.At + retention
}

type account struct {
	LastFile int64  `json:"last_download,omitempty"`
	Hold     int64  `json:"hold_until,omitempty"`
	Reason   string `json:"reason,omitempty"`
}

type sample struct {
	Profile   string          `json:"profile,omitempty"`
	BusyUntil int64           `json:"busy_until,omitempty"`
	LastQuery int64           `json:"last_query,omitempty"`
	Checked   int64           `json:"checked_at,omitempty"`
	Header    string          `json:"userinfo,omitempty"`
	Note      json.RawMessage `json:"quota_note,omitempty"`
	Failed    bool            `json:"stale,omitempty"`
}

type ledger struct {
	Version  int                `json:"version"`
	NextID   uint64             `json:"sequence,omitempty"`
	HighTime int64              `json:"high_time"`
	Requests []event            `json:"requests"`
	Accounts map[string]account `json:"accounts"`
	Samples  map[string]sample  `json:"samples"`
}

type store struct {
	dir string
	now func() int64
}

func sampleID(profile, endpoint string) string {
	sum := sha256.Sum256([]byte(profile + "\x00" + endpoint))
	return hex.EncodeToString(sum[:])
}

// The lock has a stable inode. Replacing the ledger never replaces the lock.
// Only the explicit installer may create an empty ledger. A missing or damaged
// production ledger must never silently grant a second set of 50 reservations.
func (s store) access(create, write bool, fn func(*ledger, int64) error) error {
	lock, err := os.OpenFile(filepath.Join(s.dir, "lock"), os.O_RDWR|os.O_CREATE, 0600)
	if err != nil {
		return err
	}
	defer lock.Close()
	flag := syscall.LOCK_SH
	if write || create {
		flag = syscall.LOCK_EX
	}
	if err = syscall.Flock(int(lock.Fd()), flag); err != nil {
		return err
	}
	path := filepath.Join(s.dir, "ledger.json")
	raw, err := os.ReadFile(path)
	var l ledger
	switch {
	case errors.Is(err, os.ErrNotExist) && create:
		l = ledger{Version: 1, Accounts: map[string]account{}, Samples: map[string]sample{}}
	case err != nil:
		return err
	default:
		if err = json.Unmarshal(raw, &l); err != nil {
			return err
		}
		if l.Version != 1 || l.Accounts == nil || l.Samples == nil {
			return errors.New("invalid request ledger")
		}
		if create {
			return nil
		}
	}
	now := s.now()
	if now < 1704067200 {
		return errors.New("router clock has not synchronized")
	}
	// A backwards clock must not discard or prematurely expire a reservation.
	if write && now < l.HighTime {
		return errors.New("router clock moved backwards")
	}
	counts := make(map[string]int)
	for _, e := range l.Requests {
		counts[e.Profile]++
		if !validProfile(e.Profile) || counts[e.Profile] > limit || e.At <= 0 || e.At > l.HighTime ||
			e.ID > l.NextID || (e.Ended != 0 && (e.Ended < e.At || e.Ended > l.HighTime)) {
			return errors.New("invalid subscription reservation")
		}
	}
	l.Requests = slices.DeleteFunc(l.Requests, func(e event) bool { return e.expires() <= now })
	if err = fn(&l, now); err != nil {
		return err
	}
	if !write && !create {
		return nil
	}
	l.HighTime = now
	tmp, err := os.CreateTemp(s.dir, ".ledger-")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	err = json.NewEncoder(tmp).Encode(&l)
	if err == nil {
		err = tmp.Sync()
	}
	if closeErr := tmp.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		return err
	}
	if err = os.Rename(tmp.Name(), path); err != nil {
		return err
	}
	dir, err := os.Open(s.dir)
	if err != nil {
		return err
	}
	defer dir.Close()
	return dir.Sync()
}

type deferred struct {
	until  int64
	reason string
}

func (d deferred) Error() string { return d.reason }

func (s store) reserve(profile, source, key string, hop int) (uint64, error) {
	var id uint64
	err := s.access(false, true, func(l *ledger, now int64) error {
		a, q := l.Accounts[profile], l.Samples[key]
		if a.Hold > now {
			return deferred{a.Hold, a.Reason}
		}
		if hop == 0 {
			if q.BusyUntil > now {
				return deferred{q.BusyUntil, "in_progress"}
			}
			if source == "quota" {
				until := q.LastQuery + quotaSpacing
				if until > now {
					return deferred{until, "quota_cache"}
				}
			} else if a.LastFile+fileSpacing > now {
				return deferred{a.LastFile + fileSpacing, "duplicate_download"}
			}
		}
		used, firstRelease := 0, int64(0)
		for _, e := range l.Requests {
			if e.Profile == profile {
				used++
				if expiry := e.expires(); firstRelease == 0 || expiry < firstRelease {
					firstRelease = expiry
				}
			}
		}
		if used >= limit {
			return deferred{firstRelease, "daily_budget"}
		}
		if hop == 0 {
			q.Profile = profile
			q.BusyUntil = now + 4*60
			if source == "quota" {
				q.LastQuery = now
			} else {
				a.LastFile = now
				l.Accounts[profile] = a
			}
			l.Samples[key] = q
		}
		l.NextID++
		id = l.NextID
		l.Requests = append(l.Requests, event{At: now, Profile: profile, Source: source, Hop: hop, ID: id})
		return nil
	})
	return id, err
}

func retryUntil(value string, now int64) int64 {
	if seconds, err := strconv.ParseInt(value, 10, 64); err == nil && seconds > 0 && seconds < (1<<62)-now {
		return now + seconds
	}
	for _, layout := range []string{time.RFC1123, time.RFC850, time.ANSIC} {
		if t, err := time.Parse(layout, value); err == nil {
			return t.Unix()
		}
	}
	return 0
}
