package main

import (
	"bufio"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"syscall"
)

// Literal IPv6 destinations prevent a dual-stack name or a local fake AAAA
// record from being mistaken for working IPv6 at the far end of the node.
var ipv6Checks = []struct{ target, witness string }{
	{"https://[2606:4700:4700::1111]/dns-query?dns=NlEBAAABAAAAAAAAA3d3dwViYWlkdQNjb20AAAEAAQ", "Cloudflare"},
	{"https://[2001:4860:4860::8888]/resolve?name=example.org&type=A", "Google"},
}

var noticeName = regexp.MustCompile(`(?i)剩[余餘](可用)?流量|流量(剩[余餘]|[余餘][额額])|(下次|流量|套餐|周期).{0,6}重[置設设]|(套餐|[订訂][阅閱]|[账帳]号).{0,3}(到期|[过過]期|剩[余餘]天[数數])|到期(日[期]?|[时時][间間])?\s*[:：]?\s*\d|(超[过過]?|逾)\s*\d+\s*(个|個)?\s*[小時时].{0,12}(不通|更新)|(官[网網]|官方[网網]站|官方[连連][接結结]|[网網]址).*(https?:|www\.|[a-z0-9-]+\.[a-z]{2,})|(邀请|邀請).{0,12}(返利|返佣|折扣)|traffic (left|remaining)|(plan |subscription )?expir(es|y)\s*[:\d]|reset (in|on)\s*\d|^(https?://|www\.)|^官方?[网網]站?$`)

func profileIdentity(ctx context.Context) (string, string, error) {
	file := setting(ctx, "config_path")
	if filepath.Dir(file) != "/etc/openclash/config" || !validName(filepath.Base(file)) {
		return "", "", errors.New("找不到当前订阅文件")
	}
	f, err := os.Open(file)
	if err != nil {
		return "", "", errors.New("无法读取当前订阅")
	}
	defer f.Close()
	st, err := f.Stat()
	if err != nil || !st.Mode().IsRegular() {
		return "", "", errors.New("当前订阅文件无效")
	}
	hash := sha256.New()
	if _, err = io.Copy(hash, f); err != nil {
		return "", "", errors.New("无法核对订阅内容")
	}
	for _, dir := range []string{"/etc/openclash/proxy_provider", "/tmp/etc/openclash/proxy_provider"} {
		list, _ := os.ReadDir(dir)
		for _, entry := range list {
			info, err := entry.Info()
			if err == nil && info.Mode()&os.ModeSymlink != 0 {
				target, e := filepath.EvalSymlinks(filepath.Join(dir, entry.Name()))
				if e == nil && filepath.Dir(target) == "/etc/openclash/config" {
					info, err = os.Stat(target)
				}
			}
			if err == nil && info.Mode().IsRegular() {
				fmt.Fprintf(hash, "\x00%s/%s:%d:%d", dir, entry.Name(), info.Size(), info.ModTime().UnixNano())
			}
		}
	}
	return filepath.Base(file), hex.EncodeToString(hash.Sum(nil))[:24], nil
}

func capabilityPath() string {
	mounts, _ := os.ReadFile("/proc/mounts")
	const dir = "/opt/mashiro-metrics-v1"
	st, err := os.Lstat(dir)
	if regexp.MustCompile(`(?m)^/dev/[^ ]+ /opt (ext[234]|btrfs|f2fs|xfs) rw[, ]`).Match(mounts) && err == nil && st.IsDir() && st.Sys().(*syscall.Stat_t).Uid == 0 && st.Mode().Perm()&0077 == 0 {
		return filepath.Join(dir, "ipv6-nodes.ndjson")
	}
	return path("ipv6-nodes.ndjson")
}

func capabilityHeader(f *os.File, profile, revision string) (State, int64, error) {
	line, err := bufio.NewReader(io.LimitReader(f, 65537)).ReadBytes('\n')
	var prior State
	if err != nil || len(line) > 65536 || json.Unmarshal(line, &prior) != nil ||
		prior.Kind != "ipv6" || prior.Status != "done" || prior.Profile != profile || prior.Revision != revision || !validID(prior.ID) {
		return State{}, 0, errors.New("历史 IPv6 结果已失效")
	}
	return prior, int64(len(line)), nil
}

// Keep completed measurements from other groups of this revision. The header
// describes the latest scan, while the rows contain the latest result per node.
func retainOtherCapabilities(file string, s State, measured map[string]bool, out *json.Encoder) error {
	f, err := os.Open(file)
	if err != nil {
		return nil
	}
	defer f.Close()
	_, base, err := capabilityHeader(f, s.Profile, s.Revision)
	if err != nil {
		return nil
	}
	if _, err = f.Seek(base, io.SeekStart); err != nil {
		return err
	}
	dec := json.NewDecoder(io.LimitReader(f, 4<<20))
	for len(measured) < 10000 {
		var row Row
		if dec.Decode(&row) != nil {
			break
		}
		if validName(row.Name) && !measured[row.Name] {
			if err = out.Encode(row); err != nil {
				return err
			}
			measured[row.Name] = true
		}
	}
	return nil
}

// A single atomic file stores the profile identity, progress totals and rows.
// Incomplete checks never replace the most recent complete disk snapshot.
func persistCapabilities(s State) error {
	dest := capabilityPath()
	out, e := os.CreateTemp(filepath.Dir(dest), ".ipv6-scan-")
	if e != nil {
		return e
	}
	defer os.Remove(out.Name())
	defer out.Close()
	in, e := os.Open(rowsPath(s.ID))
	if e != nil {
		return e
	}
	defer in.Close()
	quick := s.Kind == "nodes"
	if quick {
		s.Kind, s.Success = "ipv6", s.TCPSuccess
	}
	enc := json.NewEncoder(out)
	if e = enc.Encode(s); e != nil {
		return e
	}
	if quick {
		dec := json.NewDecoder(in)
		measured := make(map[string]bool, s.Total)
		for i := 0; i < s.Total; i++ {
			var row Row
			if e = dec.Decode(&row); e != nil || row.TCP6 == "" {
				return errors.New("IPv6 结果不完整")
			}
			row.Status, row.TCP6, row.MS = row.TCP6, "", 0
			if e = enc.Encode(row); e != nil {
				return e
			}
			measured[row.Name] = true
		}
		if s.Group != "" {
			if e = retainOtherCapabilities(dest, s, measured, enc); e != nil {
				return e
			}
		}
	} else if _, e = io.Copy(out, in); e != nil {
		return e
	}
	if e = out.Close(); e != nil {
		return e
	}
	return os.Rename(out.Name(), dest)
}

func capabilityRows(ctx context.Context, s State) (State, string, int64) {
	profile, rev, e := profileIdentity(ctx)
	idle := State{Kind: "ipv6", Status: "idle", Profile: profile, Revision: rev}
	if e != nil {
		return idle, "", 0
	}
	current := s.Profile == profile && s.Revision == rev && validID(s.ID)
	if current && s.Status == "running" {
		return s, rowsPath(s.ID), 0
	}
	fallback := idle
	if current {
		fallback = s
	}
	file := capabilityPath()
	f, err := os.Open(file)
	if err != nil {
		return fallback, rowsPath(fallback.ID), 0
	}
	defer f.Close()
	saved, base, err := capabilityHeader(f, profile, rev)
	if err != nil {
		return fallback, rowsPath(fallback.ID), 0
	}
	if current && s.Status == "done" && s.Started > saved.Started {
		if _, e := os.Stat(rowsPath(s.ID)); e == nil {
			return s, rowsPath(s.ID), 0
		}
	}
	return saved, file, base
}

func isCurrentScan(ctx context.Context, s *State) bool {
	p, rev, e := profileIdentity(ctx)
	return e == nil && p == s.Profile && rev == s.Revision
}
