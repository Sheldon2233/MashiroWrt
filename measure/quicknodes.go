package main

import (
	"context"
	"encoding/json"
	"errors"
	"net/url"
	"os"
	"strconv"
	"sync"
	"time"
)

func (c core) groupDelay(ctx context.Context, name, target, expected string) (map[string]int, error) {
	var data map[string]int
	path := "/group/" + url.PathEscape(name) + "/delay" + delayQuery(target, expected, 3500)
	code, err := c.get(ctx, path, &data, 128<<10)
	if err != nil && code != 504 && code != 408 {
		return nil, errors.New("Mihomo 原生组测速暂不可用（HTTP " + strconv.Itoa(code) + "）")
	}
	return data, nil
}

func delayRow(name string, ms int) Row {
	row := Row{Name: name, At: time.Now().UnixMilli(), Status: "timeout"}
	if ms > 0 {
		row.MS, row.Status = ms, "ok"
	}
	return row
}

func (c core) nodeIPv6(ctx context.Context, target nodeTarget, result Row, first int) Row {
	result.TCP6 = "offline"
	if result.Status == "ok" {
		result.TCP6 = "v6_failed"
	}
	if first > 0 {
		result.TCP6, result.Evidence = "ok", ipv6Checks[0].witness
		return result
	}
	start := 0
	if first == -1 {
		// The group API already used the first IPv6 destination.
		start = 1
	}
	for _, site := range ipv6Checks[start:] {
		check := c.timedDelay(ctx, target, site.target, "200", 2400)
		if check.Status == "ok" {
			result.TCP6, result.Evidence = "ok", site.witness
			return result
		}
		if check.Status == "removed" || ctx.Err() != nil {
			result.TCP6 = "removed"
			return result
		}
	}
	return result
}

func checkNativeDelays(ctx context.Context, c core, s *State, nodes []nodeTarget, update func()) error {
	var conf struct{ IPv6 bool }
	_, confErr := c.get(ctx, "/configs", &conf, 65536)
	s.QuickIPv6 = confErr == nil && conf.IPv6
	if !s.QuickIPv6 {
		s.UDPNote = "核心 IPv6 未就绪，本次只测延迟"
	}
	s.Stage = "probing"
	update()

	var base, ipv6 map[string]int
	if s.NativeGroup {
		s.Slots = 0
		latencies, err := c.groupDelay(ctx, s.Group, delayCheck, "204")
		if err != nil {
			return err
		}
		base = latencies
		if s.QuickIPv6 {
			s.Stage = "ipv6"
			update()
			ipv6, err = c.groupDelay(ctx, s.Group, ipv6Checks[0].target, "200")
			if err != nil && ctx.Err() == nil {
				return err
			}
		}
	}

	out, err := os.OpenFile(rowsPath(s.ID), os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
	if err != nil {
		return errors.New("无法记录节点结果")
	}
	defer out.Close()

	work, cancel := context.WithCancel(ctx)
	defer cancel()
	ipv6Enabled, nativeGroup := s.QuickIPv6, s.NativeGroup
	jobs := make(chan nodeTarget, len(nodes))
	for _, n := range nodes {
		jobs <- n
	}
	close(jobs)
	workers := s.Slots
	if nativeGroup {
		workers = min(4, len(nodes))
	}
	results := make(chan Row, workers)
	var wg sync.WaitGroup
	for i := 0; i < workers; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for target := range jobs {
				if work.Err() != nil {
					return
				}
				var row Row
				first := 0
				if nativeGroup {
					row = delayRow(target.Name, base[target.Name])
					first = ipv6[target.Name]
					if first == 0 {
						first = -1
					}
				} else {
					row = c.timedDelay(work, target, delayCheck, "204", 3000)
				}
				if ipv6Enabled && work.Err() == nil {
					row = c.nodeIPv6(work, target, row, first)
				}
				select {
				case results <- row:
				case <-work.Done():
					return
				}
			}
		}()
	}
	go func() { wg.Wait(); close(results) }()

	enc := json.NewEncoder(out)
	last := time.Time{}
	for row := range results {
		if work.Err() != nil {
			continue
		}
		if err = enc.Encode(row); err != nil {
			cancel()
			continue
		}
		s.Done++
		if row.Status == "ok" {
			s.Success++
		}
		if ipv6Enabled {
			s.TCPDone++
			if row.TCP6 == "ok" {
				s.TCPSuccess++
			}
		}
		if time.Since(last) >= 150*time.Millisecond {
			update()
			last = time.Now()
		}
	}
	if err != nil {
		return errors.New("写入节点测试结果失败")
	}
	if ctx.Err() == nil && (!isCurrentScan(ctx, s) || s.Done != len(nodes)) {
		return errors.New("检测期间订阅已变化，请重新测速")
	}
	return nil
}
