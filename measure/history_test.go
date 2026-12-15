package main

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

func TestArchiveBinsPreserveOlderRecordsAndDiscontinuities(t *testing.T) {
	dir := t.TempDir()
	var data bytes.Buffer
	w := json.NewEncoder(&data)
	row := make([]any, 20)
	row[0], row[1], row[15], row[17], row[18] = 300, 10, 500, 0, 200
	w.Encode(row)
	data.WriteString("incomplete\n")
	row = append(row, 1000, 700, 30)
	row[0], row[1], row[17] = 301, 20, 1
	w.Encode(row)
	row = append(row, make([]any, 6)...)
	row[0], row[1], row[17], row[23] = 302, nil, 0, 40
	w.Encode(row)
	row[1] = 999 // Duplicate timestamp cannot change the result.
	w.Encode(row)
	row[0] = 304
	w.Encode(row)
	row[0] = 603 // Wrong shard even though it falls inside the query interval.
	w.Encode(row)
	if err := os.WriteFile(filepath.Join(dir, "s300.ndjson"), data.Bytes(), 0600); err != nil {
		t.Fatal(err)
	}
	result := readHistory(dir, 300, 609, 29, 1000)
	if result.Step != 3 || result.Count != 4 || len(result.Rows) != 2 {
		t.Fatalf("unexpected bins: %#v", result)
	}
	a := result.Rows[0]
	if a[0] != int64(300) || a[1] != 15.0 || a[2] != nil || a[17] != 1.0 ||
		a[20] != 1000.0 || a[21] != 700.0 || a[22] != 30.0 || a[23] != 40.0 ||
		result.Rows[1][0] != int64(304) {
		t.Fatalf("incorrect aggregation: %v", result.Rows)
	}
}
