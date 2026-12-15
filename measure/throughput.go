package main

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"
)

type speedLane struct {
	client *http.Client
	next   int64
}

type speedWindow struct {
	booked, confirmed int64
	elapsed           time.Duration
}

type blockResult struct {
	lane    int
	bytes   int64
	elapsed time.Duration
	err     error
}

// Each TCP connection requests its next block as soon as the previous one
// finishes. The coordinator alone reserves bytes, including failed attempts.
func runSpeedWindow(ctx context.Context, server speedServer, lanes []speedLane, down bool, payload patternReader,
	budget, ceiling int64, target time.Duration, guard wireGuard, report func(speedWindow)) (speedWindow, error) {
	begin := time.Now()
	replies := make(chan blockResult, len(lanes))
	var window speedWindow
	var inFlight int64
	var active int
	var firstErr, guardErr error
	schedule := func(i int) {
		if guardErr != nil || ctx.Err() != nil || time.Since(begin) >= target || window.booked >= budget {
			return
		}
		available, err := guard.allow()
		if err != nil {
			guardErr = err
			return
		}
		n := min(lanes[i].next, budget-window.booked, available-inFlight)
		if n <= 0 {
			return
		}
		window.booked += n
		inFlight += n
		active++
		go func(client *http.Client) {
			t := time.Now()
			err := transfer(ctx, client, server, down, n, payload)
			replies <- blockResult{i, n, time.Since(t), err}
		}(lanes[i].client)
	}
	for i := range lanes {
		schedule(i)
	}
	lastReport := begin
	for active > 0 {
		block := <-replies
		inFlight -= block.bytes
		active--
		if block.err != nil {
			if firstErr == nil {
				firstErr = block.err
			}
			continue
		}
		window.confirmed += block.bytes
		window.elapsed = time.Since(begin)
		// Aim for about one second per transfer on an established connection.
		estimate := int64(float64(block.bytes) / max(.001, block.elapsed.Seconds()))
		lanes[block.lane].next = min(ceiling, max(int64(32<<10), min(block.bytes*6, estimate)))
		if time.Since(lastReport) >= 300*time.Millisecond {
			report(window)
			lastReport = time.Now()
		}
		schedule(block.lane)
	}
	report(window)
	if cause := context.Cause(ctx); cause != nil {
		return window, cause
	}
	if guardErr != nil {
		return window, guardErr
	}
	return window, firstErr
}

func phaseRate(ctx context.Context, server speedServer, clients []*http.Client, down bool, payload patternReader, w *WANResult,
	update func(), plan speedPlan, guard wireGuard) error {
	limit, ceiling := plan.up, int64(4*mib)
	first := int64(64 << 10)
	label := "上传"
	if down {
		limit, ceiling, first, label = plan.down, 16*mib, 128<<10, "下载"
	}
	lanes := make([]speedLane, len(clients))
	for i, client := range clients {
		lanes[i] = speedLane{client, first}
	}
	phase, cancel := context.WithTimeout(ctx, plan.phaseTimeout)
	defer cancel()
	total, rate, millis, capped := &w.UpBytes, &w.Up, &w.UpMS, &w.UpCapped
	if down {
		total, rate, millis, capped = &w.DownBytes, &w.Down, &w.DownMS, &w.DownCapped
	}
	warmLimit := min(limit/8, 64*mib)
	warmTime := min(1200*time.Millisecond, plan.target/8)
	warm, err := runSpeedWindow(phase, server, lanes, down, payload, warmLimit, ceiling, warmTime, guard, func(v speedWindow) {
		*total = v.confirmed
		update()
	})
	if err == nil {
		var measured speedWindow
		measured, err = runSpeedWindow(phase, server, lanes, down, payload, limit-warm.booked, ceiling, plan.target, guard, func(v speedWindow) {
			*total = warm.confirmed + v.confirmed
			if v.confirmed > 0 && v.elapsed > 0 {
				mbps := float64(v.confirmed) * 8 / v.elapsed.Seconds() / 1e6
				*rate = &mbps
				*millis = max(int64(1), v.elapsed.Milliseconds())
			}
			update()
		})
		*capped = warm.booked+measured.booked >= limit
		if err == nil && measured.confirmed == 0 {
			err = errors.New("有效采样不足")
		}
	}
	if err == nil || errors.Is(err, budgetReached) || errors.Is(err, countersLost) || ctx.Err() != nil {
		return err
	}
	reason := "测速节点连接或响应中断"
	if errors.Is(err, context.DeadlineExceeded) {
		reason = "达到采样时限"
	} else if strings.HasPrefix(err.Error(), "HTTP ") || err.Error() == "有效采样不足" {
		reason = err.Error()
	}
	return fmt.Errorf("%s%s", label, reason)
}
