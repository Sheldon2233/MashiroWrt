package main

import (
	"path/filepath"
	"testing"
	"time"
)

func TestGroupSummaryRetainsPreviousGroup(t *testing.T) {
	path := filepath.Join(t.TempDir(), "summaries.json")
	now := time.Now().UnixMilli()
	a := State{Kind: "nodes", ID: "0123456789abcdef01234567", Profile: "test.yaml", Revision: "rev",
		Group: "ExampleGroupA", Status: "done", Started: now - 1000, Total: 60, Done: 60, Success: 59}
	b := State{Kind: "nodes", ID: "0123456789abcdef01234568", Profile: a.Profile, Revision: a.Revision,
		Group: "ExampleGroupB", Status: "done", Started: now, Total: 13, Done: 13, Success: 13}
	for _, result := range []State{a, b} {
		if err := recordGroupSummary(path, result, now); err != nil {
			t.Fatal(err)
		}
	}
	saved := readGroupSummaries(path)
	if len(saved) != 2 || saved[a.Group].Total != 60 || saved[b.Group].Total != 13 {
		t.Fatalf("wrong group totals: %v", saved)
	}
	b.Revision = "updated subscription"
	if err := recordGroupSummary(path, b, now); err != nil {
		t.Fatal(err)
	}
	if saved := readGroupSummaries(path); len(saved) != 1 || saved[b.Group].Revision != b.Revision {
		t.Fatalf("previous subscription summary was retained: %v", saved)
	}
}
