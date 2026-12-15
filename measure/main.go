package main

import (
	"bufio"
	"bytes"
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"runtime/debug"
	"strings"
	"syscall"
	"time"
)

const stateDir = "/tmp/mashiro-measure"

type Request struct {
	Mode    string `json:"mode"`
	Region  string `json:"region"`
	Kind    string `json:"kind"`
	ID      string `json:"id"`
	Cursor  int64  `json:"cursor"`
	Profile string `json:"profile"`
	Group   string `json:"group"`
}
type State struct {
	Mode        string     `json:"mode,omitempty"`
	Region      string     `json:"region,omitempty"`
	Peak        int        `json:"peak,omitempty"`
	Kind        string     `json:"kind"`
	ID          string     `json:"id,omitempty"`
	Status      string     `json:"status"`
	Stage       string     `json:"stage,omitempty"`
	Started     int64      `json:"started,omitempty"`
	Elapsed     int64      `json:"elapsed,omitempty"`
	Error       string     `json:"error,omitempty"`
	Profile     string     `json:"profile,omitempty"`
	Group       string     `json:"group,omitempty"`
	Revision    string     `json:"revision,omitempty"`
	Offline     int        `json:"offline,omitempty"`
	QuickIPv6   bool       `json:"quick_ipv6,omitempty"`
	NativeGroup bool       `json:"native_group,omitempty"`
	TCPDone     int        `json:"tcp_done,omitempty"`
	TCPSuccess  int        `json:"tcp_success,omitempty"`
	UDPDone     int        `json:"udp_done,omitempty"`
	UDPChecked  int        `json:"udp_checked,omitempty"`
	UDPSuccess  int        `json:"udp_success,omitempty"`
	UDPNote     string     `json:"udp_note,omitempty"`
	Slots       int        `json:"slots,omitempty"`
	Total       int        `json:"total,omitempty"`
	Done        int        `json:"done"`
	Success     int        `json:"success"`
	Active      []string   `json:"active,omitempty"`
	WAN         *WANResult `json:"wan,omitempty"`
}
type Row struct {
	Name       string `json:"name"`
	MS         int    `json:"ms,omitempty"`
	Status     string `json:"status"`
	At         int64  `json:"at"`
	TCP6       string `json:"tcp6,omitempty"`
	Evidence   string `json:"evidence,omitempty"`
	UDP6       string `json:"udp6,omitempty"`
	Entry      string `json:"entry,omitempty"`
	Preference string `json:"preference,omitempty"`
}
type Reply struct {
	OK    bool   `json:"ok"`
	Error string `json:"error,omitempty"`
	State *State `json:"state,omitempty"`
	Rows  []Row  `json:"rows,omitempty"`
	Next  int64  `json:"next"`
	More  bool   `json:"more,omitempty"`
}

func validKind(k string) bool { return k == "wan" || k == "nodes" || k == "ipv6" }
func validID(s string) bool {
	_, err := hex.DecodeString(s)
	return len(s) == 24 && err == nil
}
func path(name string) string   { return filepath.Join(stateDir, name) }
func rowsPath(id string) string { return path("rows-" + id) }
func ensureDir() error {
	if err := os.Mkdir(stateDir, 0700); err != nil && !os.IsExist(err) {
		return err
	}
	st, err := os.Lstat(stateDir)
	if err != nil || !st.IsDir() || st.Mode().Perm() != 0700 || st.Sys().(*syscall.Stat_t).Uid != 0 {
		return errors.New("测速临时目录不可用")
	}
	return nil
}
func atomicFile(name string, data []byte) error {
	f, err := os.CreateTemp(filepath.Dir(name), ".state-")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	_, writeErr := f.Write(data)
	closeErr := f.Close()
	if writeErr != nil {
		return writeErr
	}
	if closeErr != nil {
		return closeErr
	}
	return os.Rename(f.Name(), name)
}
func save(s *State) error {
	b, err := json.Marshal(s)
	if err != nil {
		return err
	}
	return atomicFile(path(s.Kind+".json"), b)
}
func loadState(k string) State {
	state := State{Kind: k, Status: "idle"}
	if b, err := os.ReadFile(path(k + ".json")); err == nil {
		var saved State
		if json.Unmarshal(b, &saved) == nil && saved.Kind == k && validID(saved.ID) {
			state = saved
		}
	}
	return state
}
func lockFile() (*os.File, error) {
	return os.OpenFile(path("active.lock"), os.O_CREATE|os.O_RDWR, 0600)
}
func tryLock(f *os.File) bool {
	return syscall.Flock(int(f.Fd()), syscall.LOCK_EX|syscall.LOCK_NB) == nil
}
func fail(message string) Reply { return Reply{Error: message} }
func start(kind string, req Request) Reply {
	if kind == "nodes" && req.Group == "" {
		return fail("页面未发送当前策略组，请刷新 LuCI 页面后重试")
	}
	if kind == "nodes" && !validName(req.Group) {
		return fail("当前策略组标识无效，请刷新节点")
	}
	var revision string
	if kind == "nodes" {
		profile, rev, err := profileIdentity(context.Background())
		if err != nil {
			return fail(err.Error())
		}
		if req.Profile != "" && req.Profile != profile {
			return fail("活动订阅已更新，请刷新后重试")
		}
		req.Profile, revision = profile, rev
	}
	if kind == "wan" {
		if _, ok := planFor(req.Mode); !ok {
			return fail("未知测速档位")
		}
		if req.Mode == "" {
			req.Mode = "short"
		}
		if req.Region == "" {
			req.Region = "cn"
		}
		if !validRegion(req.Region) {
			return fail("未知测速地区")
		}
	}
	lock, err := lockFile()
	if err != nil {
		return fail("测速锁不可用")
	}
	defer lock.Close()
	if !tryLock(lock) {
		return fail("另一项测速正在运行，可以在相应卡片查看进度")
	}
	var token [12]byte
	if _, err = rand.Read(token[:]); err != nil {
		return fail("无法创建测速任务")
	}
	id := hex.EncodeToString(token[:])
	previous := loadState(kind)
	req.Kind = kind
	req.ID = id
	// Pass the request in an unlinked, root-private descriptor. Only the lock
	// and input descriptors are inherited by the finite-lived worker.
	input, err := os.CreateTemp(stateDir, ".request-")
	if err != nil {
		return fail("无法创建测速任务")
	}
	defer input.Close()
	os.Remove(input.Name())
	if err = json.NewEncoder(input).Encode(req); err != nil {
		return fail("无法保存测速请求")
	}
	if _, err = input.Seek(0, io.SeekStart); err != nil {
		return fail("无法读取测速请求")
	}
	if err = lock.Truncate(0); err != nil {
		return fail("测速锁不可用")
	}
	if _, err = lock.WriteAt([]byte(id), 0); err != nil {
		return fail("测速锁不可用")
	}
	s := State{Kind: kind, ID: id, Status: "running", Stage: "prepare", Started: time.Now().UnixMilli(), Profile: req.Profile, Group: req.Group, Mode: req.Mode, Region: req.Region, Revision: revision}
	if err = save(&s); err != nil {
		return fail("无法保存测速状态")
	}
	if validID(previous.ID) && (kind == "nodes" || kind == "ipv6") {
		os.Remove(rowsPath(previous.ID))
	}
	binary, err := os.Executable()
	if err != nil {
		s.Status = "error"
		s.Error = "测速程序路径不可用"
		_ = save(&s)
		return fail(s.Error)
	}
	cmd := exec.Command(binary, "work", kind, id)
	cmd.ExtraFiles = []*os.File{lock, input}
	cmd.SysProcAttr = &syscall.SysProcAttr{Setsid: true}
	if kind == "wan" {
		cmd.SysProcAttr.Credential = &syscall.Credential{Uid: 0, Gid: 65534, NoSetGroups: true}
	}
	if err = cmd.Start(); err != nil {
		s.Status = "error"
		s.Error = "无法启动测速程序"
		_ = save(&s)
		return fail(s.Error)
	}
	_ = cmd.Process.Release()
	return Reply{OK: true, State: &s}
}
func status(req Request) Reply {
	if req.Kind == "nodes" && req.Group != "" {
		return groupSummary(req.Group)
	}
	if !validKind(req.Kind) {
		return fail("未知测速类型")
	}
	s := loadState(req.Kind)
	if s.Status == "running" {
		// A process exit (including OOM) automatically releases flock. Re-read
		// after taking the lock so a just-finished worker cannot be overwritten.
		f, err := lockFile()
		if err != nil {
			return fail("测速状态暂不可读")
		}
		defer f.Close()
		if tryLock(f) {
			s = loadState(req.Kind)
			if s.Status == "running" {
				s.Status = "error"
				s.Active = nil
				s.Error = "上次测速进程已退出，可重新开始"
				_ = save(&s)
			}
		} else if owner, err := os.ReadFile(path("active.lock")); err == nil && len(owner) == 24 && string(owner) != s.ID {
			s = loadState(req.Kind)
			if s.Status == "running" && s.ID != string(owner) {
				s.Status = "error"
				s.Active = nil
				s.Error = "上次测速已中断，可重新开始"
			}
		}
	}
	rowFile, base := rowsPath(s.ID), int64(0)
	if req.Kind == "ipv6" {
		s, rowFile, base = capabilityRows(context.Background(), s)
	} else if req.Kind == "nodes" && s.Revision != "" && !isCurrentScan(context.Background(), &s) {
		s = State{Kind: "nodes", Status: "idle"}
	}
	rep := Reply{OK: true, State: &s}
	if (req.Kind != "nodes" && req.Kind != "ipv6") || !validID(s.ID) {
		return rep
	}
	f, err := os.Open(rowFile)
	if err != nil {
		return rep
	}
	defer f.Close()
	pos := req.Cursor
	st, err := f.Stat()
	if err != nil {
		return fail("测速结果暂不可读")
	}
	if req.ID != s.ID || pos < 0 || pos > st.Size()-base {
		pos = 0
	}
	_, err = f.Seek(base+pos, io.SeekStart)
	if err != nil {
		return fail("测速游标无效")
	}
	reader := bufio.NewReader(f)
	rep.Next = pos
	for len(rep.Rows) < 100 && rep.Next-pos < 20000 {
		line, err := reader.ReadBytes('\n')
		if err != nil {
			break
		}
		rep.Next += int64(len(line))
		var row Row
		if json.Unmarshal(line, &row) == nil {
			rep.Rows = append(rep.Rows, row)
		}
	}
	rep.More = rep.Next < st.Size()-base
	return rep
}
func stop(kind, id string) Reply {
	s := loadState(kind)
	if !validID(id) || s.ID != id {
		return fail("任务已更新，请刷新状态")
	}
	if s.Status == "running" {
		if err := atomicFile(path("stop-"+kind), []byte(id)); err != nil {
			return fail("停止请求未保存")
		}
	}
	return Reply{OK: true, State: &s}
}
func memAvailableMiB() int {
	b, _ := os.ReadFile("/proc/meminfo")
	for _, line := range strings.Split(string(b), "\n") {
		var kb int
		if _, err := fmt.Sscanf(line, "MemAvailable: %d kB", &kb); err == nil {
			return kb / 1024
		}
	}
	return 0
}
func runWorker(kind, id string) {
	lock := os.NewFile(3, "measurement-lock")
	input := os.NewFile(4, "measurement-request")
	if lock == nil || input == nil {
		return
	}
	defer lock.Close()
	defer input.Close()
	s := loadState(kind)
	var req Request
	if s.ID != id || json.NewDecoder(io.LimitReader(input, 1<<20)).Decode(&req) != nil || req.ID != id || req.Kind != kind {
		return
	}
	begin := time.Now()
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	go func() {
		tick := time.NewTicker(200 * time.Millisecond)
		defer tick.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-tick.C:
				if b, _ := os.ReadFile(path("stop-" + kind)); string(b) == id {
					cancel()
					return
				}
			}
		}
	}()
	update := func() { s.Elapsed = time.Since(begin).Milliseconds(); _ = save(&s) }
	var err error
	switch {
	case memAvailableMiB() < 64:
		err = errors.New("可用内存不足 64 MiB，稍后再试")
	case kind == "nodes":
		err = measureNodes(ctx, &s, req, update)
	default:
		err = measureWAN(ctx, &s, update)
	}
	s.Active = nil
	s.Elapsed = time.Since(begin).Milliseconds()
	if ctx.Err() != nil {
		s.Status = "stopped"
	} else if err != nil {
		s.Status = "error"
		s.Error = err.Error()
	} else if s.Status == "running" {
		s.Status = "done"
	}
	s.Stage = "finished"
	if kind == "nodes" && s.QuickIPv6 && s.Status == "done" {
		if !isCurrentScan(ctx, &s) {
			s.Status = "error"
			s.Error = "检测期间订阅已变化，结果已失效"
		} else if e := persistCapabilities(s); e != nil {
			s.Error = "检测完成，结果暂时只保存在内存"
		}
	}
	if kind == "nodes" && s.Status == "done" {
		_ = recordGroupSummary(groupSummaryPath(), s, time.Now().UnixMilli())
	}
	_ = save(&s)
}
func main() {
	syscall.Umask(0077)
	runtime.GOMAXPROCS(min(4, runtime.NumCPU()))
	debug.SetMemoryLimit(48 << 20)
	if len(os.Args) > 1 && os.Args[1] == "history" {
		// This is a sequential disk scan alongside a live packet-forwarding core.
		runtime.GOMAXPROCS(1)
		debug.SetMemoryLimit(16 << 20)
		if err := historyCommand(os.Args[2:], os.Stdout); err != nil {
			os.Exit(1)
		}
		return
	}
	if len(os.Args) == 2 && os.Args[1] == "core-http" {
		if !controllerHTTP(os.Stdin, os.Stdout) {
			os.Exit(1)
		}
		return
	}
	if len(os.Args) == 2 && os.Args[1] == "uninstall" {
		if ensureDir() != nil {
			return
		}
		for _, kind := range []string{"nodes", "wan", "ipv6"} {
			s := loadState(kind)
			if s.Status == "running" {
				stop(kind, s.ID)
			}
		}
		f, err := lockFile()
		if err != nil {
			return
		}
		defer f.Close()
		for i := 0; i < 40; i++ {
			if tryLock(f) {
				os.Remove(capabilityPath())
				os.Remove(groupSummaryPath())
				for _, kind := range []string{"nodes", "wan", "ipv6"} {
					s := loadState(kind)
					if validID(s.ID) {
						os.Remove(rowsPath(s.ID))
					}
					os.Remove(path(kind + ".json"))
					os.Remove(path("stop-" + kind))
				}
				os.Remove(path("active.lock"))
				os.Remove(stateDir)
				return
			}
			time.Sleep(200 * time.Millisecond)
		}
		return
	}
	if len(os.Args) == 4 && os.Args[1] == "work" && (os.Args[2] == "nodes" || os.Args[2] == "wan") && validID(os.Args[3]) {
		runWorker(os.Args[2], os.Args[3])
		return
	}
	rep := fail("无效测速方法")
	if len(os.Args) == 3 && os.Args[1] == "rpc" {
		if err := ensureDir(); err != nil {
			rep = fail("测速临时目录不可用")
		} else {
			data, err := io.ReadAll(io.LimitReader(os.Stdin, (1<<20)+1))
			var r Request
			if len(bytes.TrimSpace(data)) == 0 {
				data = []byte("{}")
			}
			if err == nil && len(data) <= 1<<20 && json.Unmarshal(data, &r) == nil {
				switch os.Args[2] {
				case "status":
					rep = status(r)
				case "start_nodes":
					rep = start("nodes", r)
				case "start_wan":
					rep = start("wan", r)
				case "stop_nodes":
					rep = stop("nodes", r.ID)
				case "stop_wan":
					rep = stop("wan", r.ID)
				}
			}
		}
	}
	_ = json.NewEncoder(os.Stdout).Encode(rep)
}
