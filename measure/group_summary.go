package main

import (
	"context"
	"encoding/json"
	"io"
	"os"
	"path/filepath"
	"sort"
	"time"
)

func groupSummaryPath() string {
	return filepath.Join(filepath.Dir(capabilityPath()), "node-group-summaries.json")
}

func currentGroupSummary(s State, profile, rev string, now int64) bool {
	const retention = int64(24 * time.Hour / time.Millisecond)
	return s.Kind == "nodes" && s.Status == "done" && validName(s.Group) && validID(s.ID) &&
		s.Profile == profile && s.Revision == rev && s.Started > 0 &&
		now-s.Started >= -60000 && now-s.Started < retention
}

func readGroupSummaries(name string) map[string]State {
	f, err := os.Open(name)
	if err != nil {
		return nil
	}
	defer f.Close()
	var saved map[string]State
	if json.NewDecoder(io.LimitReader(f, 256<<10)).Decode(&saved) != nil {
		return nil
	}
	return saved
}

// The measurement lock already serializes writers. Store only the latest
// completed summary of each group, with no per-node rows in this file.
func recordGroupSummary(name string, s State, now int64) error {
	saved := readGroupSummaries(name)
	if saved == nil {
		saved = make(map[string]State)
	}
	for group, previous := range saved {
		if group != previous.Group || !currentGroupSummary(previous, s.Profile, s.Revision, now) {
			delete(saved, group)
		}
	}
	s.Active = nil
	saved[s.Group] = s
	const maxGroups = 64
	if len(saved) > maxGroups {
		groups := make([]string, 0, len(saved))
		for group := range saved {
			groups = append(groups, group)
		}
		sort.Slice(groups, func(a, b int) bool { return saved[groups[a]].Started > saved[groups[b]].Started })
		for _, group := range groups[maxGroups:] {
			delete(saved, group)
		}
	}
	data, err := json.Marshal(saved)
	if err != nil {
		return err
	}
	return atomicFile(name, data)
}

func groupSummary(group string) Reply {
	if !validName(group) {
		return fail("策略组标识无效")
	}
	profile, rev, err := profileIdentity(context.Background())
	if err != nil {
		return Reply{OK: true}
	}
	now := time.Now().UnixMilli()
	latest := loadState("nodes")
	if latest.Group == group && currentGroupSummary(latest, profile, rev, now) {
		return Reply{OK: true, State: &latest}
	}
	saved := readGroupSummaries(groupSummaryPath())[group]
	if saved.Group == group && currentGroupSummary(saved, profile, rev, now) {
		return Reply{OK: true, State: &saved}
	}
	return Reply{OK: true}
}
