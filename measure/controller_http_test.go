package main

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strconv"
	"testing"
)

func TestControllerTransportKeepsStatusAndBody(t *testing.T) {
	const choice = `{"name":"demo"}`
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer temporary" {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		switch r.Method {
		case http.MethodGet:
			_, _ = io.WriteString(w, `{"name":"preview"}`)
		case http.MethodPut:
			body, _ := io.ReadAll(r.Body)
			if string(body) != choice || r.URL.Path != "/proxies/example" {
				t.Errorf("unexpected proxied selection")
			}
			w.WriteHeader(http.StatusNoContent)
		}
	}))
	defer server.Close()
	endpoint, _ := url.Parse(server.URL)
	port, _ := strconv.Atoi(endpoint.Port())
	for _, tc := range []struct {
		method, path, token, want string
		body                      json.RawMessage
	}{
		{"GET", "/configs", "temporary", "{\"name\":\"preview\"}\n200", nil},
		{"PUT", "/proxies/example", "temporary", "\n204", json.RawMessage(choice)},
		{"GET", "/configs", "invalid", "\n401", nil},
	} {
		query, _ := json.Marshal(map[string]any{"host": endpoint.Hostname(), "port": port, "secret": tc.token, "method": tc.method, "path": tc.path, "body": tc.body})
		var result bytes.Buffer
		if !controllerHTTP(bytes.NewReader(query), &result) || result.String() != tc.want {
			t.Fatalf("response for %s %s was %q", tc.method, tc.path, result.String())
		}
	}
}
