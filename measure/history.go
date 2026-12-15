package main

import (
	"bufio"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"os"
	"path/filepath"
	"strconv"
	"syscall"
)

// Each sampler file contains at most five minutes of chronological NDJSON.
const archivePeriod int64 = 300
const archiveMaxBytes = 65536

type historyResult struct {
	Rows  [][]any `json:"rows"`
	Count int     `json:"count"`
	Step  int64   `json:"step"`
}

type historyBin struct {
	epoch int64
	sum   []float64
	count []int
	gap   float64
}

// Older records have no CPU breakdown, and the first archive format also
// predates the three physical-eMMC metrics. Unknown readings are JSON null.
func expandHistoryRow(row []any, width int, capacity float64) []any {
	if len(row) == 20 {
		opt, hasOpt := row[15].(float64)
		overlay, hasOverlay := row[18].(float64)
		var available, occupied any
		if hasOpt && hasOverlay {
			free := opt + overlay
			available = free
			if capacity > 0 {
				pct := max(0, min(100, 100*(capacity-free)/capacity))
				occupied = math.Floor(pct*100+0.5) / 100
			}
		}
		row = append(row, capacity, available, occupied)
	}
	if len(row) == 23 && width > len(row) {
		row = append(row, make([]any, width-len(row))...)
	}
	return row
}

func readHistory(dir string, start, end int64, width int, capacity float64) historyResult {
	step := max(3, (end-start+239)/240)
	bins := make([]historyBin, (end-start)/step+1)
	result := historyResult{Rows: make([][]any, 0, len(bins)), Step: step}
	var last int64
	var row []any
	for shard := start / archivePeriod * archivePeriod; shard <= end; shard += archivePeriod {
		file := filepath.Join(dir, fmt.Sprintf("s%d.ndjson", shard))
		f, err := os.OpenFile(file, os.O_RDONLY|syscall.O_NOFOLLOW|syscall.O_NONBLOCK, 0)
		if err != nil {
			continue
		}
		st, err := f.Stat()
		if err != nil || !st.Mode().IsRegular() || st.Size() > archiveMaxBytes {
			f.Close()
			continue
		}
		scanner := bufio.NewScanner(io.LimitReader(f, archiveMaxBytes))
		for scanner.Scan() {
			if json.Unmarshal(scanner.Bytes(), &row) != nil {
				continue
			}
			row = expandHistoryRow(row, width, capacity)
			if len(row) != width {
				continue
			}
			seconds, ok := row[0].(float64)
			epoch := int64(seconds)
			if !ok || float64(epoch) != seconds || epoch < start || epoch > end || epoch <= last || epoch/archivePeriod*archivePeriod != shard {
				continue
			}
			last = epoch
			result.Count++
			b := &bins[(epoch-start)/step]
			if b.sum == nil {
				b.epoch, b.sum, b.count = epoch, make([]float64, width), make([]int, width)
			}
			for i := 1; i < width; i++ {
				if v, ok := row[i].(float64); ok {
					if i == 17 { // Any discontinuity marks the whole bin.
						b.gap = max(b.gap, v)
					} else {
						b.sum[i] += v
						b.count[i]++
					}
				}
			}
		}
		f.Close()
	}
	for _, b := range bins {
		if b.sum == nil {
			continue
		}
		values := make([]any, width)
		values[0], values[17] = b.epoch, b.gap
		for i, count := range b.count {
			if count > 0 {
				values[i] = b.sum[i] / float64(count)
			}
		}
		result.Rows = append(result.Rows, values)
	}
	return result
}

func historyCommand(args []string, out io.Writer) error {
	bad := errors.New("invalid archive interval or dimensions")
	if len(args) != 4 {
		return bad
	}
	var values [4]int64
	for i, a := range args {
		n, err := strconv.ParseInt(a, 10, 64)
		if err != nil {
			return bad
		}
		values[i] = n
	}
	start, end, width, capacity := values[0], values[1], values[2], values[3]
	if start < 1 || end < start || end > 253402300799 || end-start > 86400 || width < 23 || width > 100 || capacity < 0 {
		return bad
	}
	r := readHistory("/opt/mashiro-metrics-v1", start, end, int(width), float64(capacity))
	return json.NewEncoder(out).Encode(r)
}
