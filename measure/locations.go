package main

import (
	"context"
	"errors"
	"math"
	"net"
	"net/url"
	"sort"
	"strconv"
	"strings"
)

type ipLocation struct {
	IP      string   `json:"ip"`
	Country string   `json:"country_code"`
	City    string   `json:"city"`
	Lat     *float64 `json:"latitude"`
	Lon     *float64 `json:"longitude"`
}

func coordinates(lat, lon float64) bool { return lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180 }

func lookupLocation(ctx context.Context, p *proxyPath, requested net.IP) (ipLocation, error) {
	for _, provider := range []struct{ host, path string }{{"api.ip.sb", "/geoip"}, {"ipwho.is", "/"}} {
		var loc ipLocation
		if requested != nil {
			provider.path = strings.TrimSuffix(provider.path, "/") + "/" + requested.String()
		}
		if proxyJSON(ctx, p, provider.host, provider.path, 8192, &loc) != nil {
			continue
		}
		ip := net.ParseIP(loc.IP)
		loc.Country = strings.ToUpper(loc.Country)
		if ip == nil || (requested != nil && !ip.Equal(requested)) || !ip.IsGlobalUnicast() || ip.IsPrivate() || len(loc.Country) != 2 || strings.Trim(loc.Country, "ABCDEFGHIJKLMNOPQRSTUVWXYZ") != "" ||
			loc.Lat == nil || loc.Lon == nil || !coordinates(*loc.Lat, *loc.Lon) {
			continue
		}
		if !validName(loc.City) {
			loc.City = ""
		}
		return loc, nil
	}
	return ipLocation{}, errors.New("未能通过当前代理核实 IP 所在地")
}

func locateExit(ctx context.Context, p *proxyPath) (ipLocation, error) {
	loc, err := lookupLocation(ctx, p, nil)
	if err == nil && loc.Country == "CN" {
		return loc, errors.New("当前出口 IP 位于中国大陆，请选择境外节点后再测国外线路")
	}
	return loc, err
}

func (p *proxyPath) localServerIP(ctx context.Context, ip net.IP) bool {
	loc, err := lookupLocation(ctx, p, ip)
	return err == nil && loc.Country == p.exit.Country && distanceKM(*loc.Lat, *loc.Lon, *p.exit.Lat, *p.exit.Lon) <= 250
}

type directoryRow struct{ CC, Name, Sponsor, Host, Lat, Lon string }
type localSite struct {
	iso      string
	lat, lon float64
	server   speedServer
}

// Operator-published metro sites also work when the directory is unavailable.
// These entries pass the same country, distance and live transfer checks as
// directory entries. They do not select a proxy node or modify a proxy rule.
var metroSites = []localSite{
	{"TW", 25.033, 121.565, speedServer{label: "台北 · 中华电信", host: "tp1.chtm.hinet.net", port: "8080"}},
	{"JP", 35.68, 139.76, speedServer{label: "东京 · Contabo", host: "tyo.speedtest.contabo.net", port: "8080"}},
	{"JP", 35.68, 139.76, speedServer{label: "东京 · Rakuten Mobile", host: "ookla.mbspeed.net", port: "8080"}},
	{"SG", 1.35, 103.82, speedServer{label: "新加坡 · ViewQwest", host: "speedtest10.vqbn.com.prod.hosts.ooklaserver.net", port: "8080"}},
}

func distanceKM(a, b, c, d float64) float64 {
	const rad = math.Pi / 180
	x := math.Pow(math.Sin((a-c)*rad/2), 2) + math.Cos(a*rad)*math.Cos(c*rad)*math.Pow(math.Sin((b-d)*rad/2), 2)
	return 12742 * math.Asin(math.Sqrt(min(1, max(0, x))))
}

func locationCandidates(loc ipLocation, rows []directoryRow) []speedServer {
	type option struct {
		s     speedServer
		km    float64
		known bool
	}
	var pool []option
	add := func(iso string, lat, lon float64, s speedServer, known bool) {
		if !strings.EqualFold(iso, loc.Country) || !coordinates(lat, lon) {
			return
		}
		km := distanceKM(*loc.Lat, *loc.Lon, lat, lon)
		if km <= 250 {
			pool = append(pool, option{s, km, known})
		}
	}
	for _, s := range metroSites {
		add(s.iso, s.lat, s.lon, s.server, true)
	}
	for _, v := range rows {
		host, port, err := net.SplitHostPort(v.Host)
		host = strings.ToLower(host)
		if err != nil || (port != "443" && port != "8080") || net.ParseIP(host) != nil || !strings.Contains(host, ".") ||
			len(host) > 253 || strings.Trim(host, "abcdefghijklmnopqrstuvwxyz0123456789.-") != "" || !validName(v.Name) || !validName(v.Sponsor) {
			continue
		}
		lat, e1 := strconv.ParseFloat(v.Lat, 64)
		lon, e2 := strconv.ParseFloat(v.Lon, 64)
		if e1 == nil && e2 == nil {
			add(v.CC, lat, lon, speedServer{label: v.Name + " · " + v.Sponsor, host: host, port: port}, false)
		}
	}
	sort.SliceStable(pool, func(i, j int) bool { return pool[i].km < pool[j].km })
	var result []speedServer
	seen := map[string]bool{}
	if len(pool) == 0 {
		return nil
	}
	// Prefer the nearest metro. Reserve room for a proven local site among
	// possibly unavailable directory entries for that same metro.
	for _, known := range []bool{true, false} {
		for _, o := range pool {
			if o.km > pool[0].km+60 || o.known != known || seen[o.s.host] {
				continue
			}
			result = append(result, o.s)
			seen[o.s.host] = true
			if len(result) == 4 {
				return result
			}
		}
	}
	return result
}

func nearbyServers(ctx context.Context, p *proxyPath, loc ipLocation) ([]speedServer, error) {
	q := url.Values{"engine": {"js"}, "https_functional": {"true"}, "limit": {"32"},
		"lat": {strconv.FormatFloat(*loc.Lat, 'f', 3, 64)}, "lon": {strconv.FormatFloat(*loc.Lon, 'f', 3, 64)}}
	var rows []directoryRow
	_ = proxyJSON(ctx, p, "www.speedtest.net", "/api/js/servers?"+q.Encode(), 192<<10, &rows)
	if servers := locationCandidates(loc, rows); len(servers) > 0 {
		return servers, nil
	}
	return nil, errors.New("出口所在地附近没有可核实的同地区测速站，未改测其他地区")
}
