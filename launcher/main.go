// كراساتي — Windows launcher.
//
// One self-contained .exe: it serves the built web app (embedded below) on
// http://localhost:47173 and opens it in its own window using Edge's app
// mode (Edge ships with Windows), so it looks and behaves like a normal
// program. The port is fixed on purpose: the browser keeps the notebooks per
// address, and Google sign-in is registered for that exact address.
//
// Starting it again while it's running just opens another window.
// The tiny server stops by itself after a while with no requests; the app
// keeps working offline from its own cache.
package main

import (
	"embed"
	"io/fs"
	"net"
	"net/http"
	"os"
	"strings"
	"sync/atomic"
	"time"
)

//go:embed all:dist
var distFS embed.FS

const (
	port        = "47173"
	appURL      = "http://localhost:" + port + "/"
	marker      = "/__karasaty"
	idleTimeout = 20 * time.Minute
)

var lastHit atomic.Int64

func main() {
	// Already running? Just open a window.
	if alreadyRunning() {
		openWindow(appURL)
		return
	}

	listeners := listen()
	if len(listeners) == 0 {
		showError("كراساتي", "البورت "+port+" مستخدم من برنامج تاني.\nاقفل البرنامج ده وجرّب تاني.")
		os.Exit(1)
	}

	site, _ := fs.Sub(distFS, "dist")
	handler := withHeaders(http.FileServer(http.FS(site)))
	mux := http.NewServeMux()
	mux.HandleFunc(marker, func(w http.ResponseWriter, _ *http.Request) { w.Write([]byte("ok")) })
	mux.Handle("/", handler)

	srv := &http.Server{Handler: touch(mux), ReadHeaderTimeout: 10 * time.Second}
	for _, l := range listeners {
		go srv.Serve(l)
	}

	lastHit.Store(time.Now().UnixNano())
	openWindow(appURL)

	for {
		time.Sleep(time.Minute)
		if time.Since(time.Unix(0, lastHit.Load())) > idleTimeout {
			os.Exit(0)
		}
	}
}

// Listen on both IPv4 and IPv6 loopback ("localhost" can resolve to either).
func listen() []net.Listener {
	var out []net.Listener
	for _, addr := range []string{"127.0.0.1:" + port, "[::1]:" + port} {
		if l, err := net.Listen("tcp", addr); err == nil {
			out = append(out, l)
		}
	}
	return out
}

func alreadyRunning() bool {
	c := http.Client{Timeout: 800 * time.Millisecond}
	res, err := c.Get("http://127.0.0.1:" + port + marker)
	if err != nil {
		return false
	}
	defer res.Body.Close()
	return res.StatusCode == 200
}

func touch(h http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		lastHit.Store(time.Now().UnixNano())
		h.ServeHTTP(w, r)
	})
}

// Correct types for the PWA files, and no stale caching of the entry points.
func withHeaders(h http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		p := r.URL.Path
		switch {
		case strings.HasSuffix(p, ".webmanifest"):
			w.Header().Set("Content-Type", "application/manifest+json")
		case strings.HasSuffix(p, ".woff2"):
			w.Header().Set("Content-Type", "font/woff2")
		}
		if p == "/" || p == "/index.html" || p == "/sw.js" || strings.HasPrefix(p, "/workbox-") {
			w.Header().Set("Cache-Control", "no-cache")
		} else if strings.HasPrefix(p, "/assets/") {
			w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		}
		h.ServeHTTP(w, r)
	})
}
