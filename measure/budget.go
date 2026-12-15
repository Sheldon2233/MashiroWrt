package main

import (
	"context"
	"errors"
	"net"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync/atomic"
	"time"
)

const mib int64 = 1 << 20

type speedPlan struct {
	limit, down, up                    int64
	streams                            int
	target, phaseTimeout, totalTimeout time.Duration
}

func planFor(mode string) (speedPlan, bool) {
	switch mode {
	case "", "short":
		return speedPlan{50 * mib, 32 * mib, 12 * mib, 2, 5 * time.Second, 18 * time.Second, 60 * time.Second}, true
	case "full":
		return speedPlan{1_000_000_000, 448 * mib, 448 * mib, 4, 12 * time.Second, 30 * time.Second, 120 * time.Second}, true
	}
	return speedPlan{}, false
}

var budgetReached = errors.New("本次测速收发量已接近预算，已提前结束")
var countersLost = errors.New("WAN 流量计数器不可读或已重置，已提前结束")

type wireGuard struct {
	limit, initial int64
	counter        func() (int64, error)
}

func linkCounter(dev string) func() (int64, error) {
	return func() (int64, error) {
		var total int64
		for _, direction := range []string{"rx_bytes", "tx_bytes"} {
			b, err := os.ReadFile(filepath.Join("/sys/class/net", dev, "statistics", direction))
			if err != nil {
				return 0, err
			}
			v, err := strconv.ParseInt(strings.TrimSpace(string(b)), 10, 64)
			if err != nil || v < 0 {
				return 0, countersLost
			}
			total += v
		}
		return total, nil
	}
}
func (g wireGuard) used() (int64, error) {
	n, err := g.counter()
	if err != nil || n < g.initial {
		return 0, countersLost
	}
	return n - g.initial, nil
}

// Reserve space for protocol overhead and data already in flight. Other
// devices on the WAN do not consume this job's transfer allowance.
func (g wireGuard) allow() (int64, error) {
	n, err := g.used()
	if err != nil {
		return 0, err
	}
	left := g.limit - n - max(mib, g.limit/25)
	if left < 16<<10 {
		return 0, budgetReached
	}
	return left * 4 / 5, nil
}

type speedTraffic struct{ total atomic.Int64 }
type countedConn struct {
	net.Conn
	meter *speedTraffic
}

func (m *speedTraffic) wrap(conn net.Conn) net.Conn {
	if m == nil {
		return conn
	}
	return &countedConn{conn, m}
}
func (c *countedConn) Read(b []byte) (int, error) {
	n, e := c.Conn.Read(b)
	c.meter.total.Add(int64(n))
	return n, e
}
func (c *countedConn) Write(b []byte) (int, error) {
	n, e := c.Conn.Write(b)
	c.meter.total.Add(int64(n))
	return n, e
}
func (g wireGuard) watch(ctx context.Context, stop context.CancelCauseFunc) {
	tick := time.NewTicker(50 * time.Millisecond)
	defer tick.Stop()
	var last int64
	for {
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
			n, e := g.used()
			if e != nil {
				stop(e)
				return
			}
			margin := max(mib, g.limit/25, 2*(n-last))
			if n+margin >= g.limit {
				stop(budgetReached)
				return
			}
			last = n
		}
	}
}
