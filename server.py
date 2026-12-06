#!/usr/bin/env python3
"""
Pickleball 1986 — High-Concurrency Real-Time Sync Server (300+ Concurrent Viewers Ready)
Zero external dependencies (Python 3 stdlib only).
Optimizations for 300+ simultaneous spectators:
- Socket backlog 512 (prevents SYN drops when hundreds of users open Zalo link at once)
- Pre-serialized + Gzipped in-memory state & static asset caches with ETag / 304 Not Modified
- SSE Delta Push (`event: patch`) for atomic match updates (~450B push -> zero GET /api/state thundering herd!)
- Debounced async background disk persistence (zero disk I/O blocking on referee score taps)
- Automatic stripping of client-only undo `history` stacks
"""

import argparse
import atexit
import gzip
import hashlib
import json
import mimetypes
import os
import queue
import re
import socket
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.path.join(BASE_DIR, "data")
TOURNAMENTS_DIR = os.path.join(DATA_DIR, "tournaments")
DIRECTORY_FILE = os.path.join(DATA_DIR, "directory.json")

os.makedirs(TOURNAMENTS_DIR, exist_ok=True)

state_lock = threading.RLock()
tournaments_cache = {}       # slug -> dict
tournaments_ver = {}         # slug -> int
public_payload_cache = {}    # slug -> (ver, etag, raw_bytes, gzip_bytes)
directory_cache = {}         # slug -> summary dict
directory_payload_cache = None  # (etag, raw_bytes, gzip_bytes)

sse_clients = {}             # slug -> set(Queue)
sse_lock = threading.Lock()

viewer_heartbeats = {}       # slug -> {ip_or_token: last_seen_ts}
viewer_lock = threading.Lock()

dirty_slugs = set()
dirty_directory = False
flush_event = threading.Event()

static_cache = {}            # safe_path -> (mtime, etag, mime, raw_bytes, gzip_bytes)
static_lock = threading.Lock()

COMPRESSIBLE_EXTS = (".html", ".css", ".js", ".json", ".svg", ".txt", ".xml", ".webmanifest")

DEFAULT_PINS = {
    "adminPin": "8888",
    "refereePin": "1111",
}
SUPER_ADMIN_PIN = os.environ.get("SUPER_ADMIN_PIN", "999999")


def safe_slug(raw):
    s = re.sub(r"[^a-z0-9_-]+", "-", str(raw or "binh-dan-2026").strip().lower()).strip("-")
    return s[:48] or "binh-dan-2026"


def tournament_path(slug):
    return os.path.join(TOURNAMENTS_DIR, f"{safe_slug(slug)}.json")


def strip_match_bloat(m):
    if not isinstance(m, dict):
        return m
    cleaned = dict(m)
    cleaned.pop("history", None)
    events = cleaned.get("events")
    if isinstance(events, list) and len(events) > 25:
        cleaned["events"] = events[:25]
    return cleaned


def clean_tournament_bloat(data):
    if not isinstance(data, dict):
        return data
    ties = data.get("ties")
    if isinstance(ties, list):
        for tie in ties:
            if isinstance(tie, dict) and isinstance(tie.get("matches"), list):
                tie["matches"] = [strip_match_bloat(m) for m in tie["matches"]]
    return data


def gzip_bytes(raw_bytes):
    return gzip.compress(raw_bytes, compresslevel=5)


def make_etag(raw_bytes):
    return '"' + hashlib.md5(raw_bytes).hexdigest()[:16] + '"'


def record_viewer(slug, client_key):
    now = time.time()
    with viewer_lock:
        bucket = viewer_heartbeats.setdefault(slug, {})
        bucket[client_key] = now
        if len(bucket) > 600:
            cutoff = now - 35
            for k in [k for k, ts in bucket.items() if ts < cutoff]:
                bucket.pop(k, None)


def count_online_viewers(slug):
    now = time.time()
    with sse_lock:
        sse_count = len(sse_clients.get(slug, ()))
    with viewer_lock:
        bucket = viewer_heartbeats.get(slug, {})
        cutoff = now - 35
        recent_http = sum(1 for ts in bucket.values() if ts >= cutoff)
    return max(sse_count, recent_http)


def build_summary(slug, data):
    branding = data.get("branding") or {}
    teams = data.get("teams") or []
    ties = data.get("ties") or []
    live_count = 0
    for tie in ties:
        for m in tie.get("matches") or []:
            if isinstance(m, dict) and m.get("status") == "live":
                live_count += 1
    return {
        "slug": slug,
        "tournamentName": data.get("tournamentName") or slug.upper(),
        "tagline": branding.get("tagline") or "",
        "logoUrl": branding.get("logoUrl") or "./assets/logo.jpg",
        "themeId": branding.get("themeId") or "tiger-amber",
        "plan": branding.get("plan") or "pro",
        "locked": bool(data.get("locked", False)),
        "teamCount": len(teams),
        "tieCount": len(ties),
        "liveCount": live_count,
        "ownerEmail": data.get("ownerEmail") or "",
        "updatedAt": data.get("_updatedAt") or time.strftime("%Y-%m-%dT%H:%M:%S"),
    }


def load_directory():
    global directory_cache, directory_payload_cache
    with state_lock:
        if directory_cache:
            return directory_cache
        if os.path.exists(DIRECTORY_FILE):
            try:
                with open(DIRECTORY_FILE, "r", encoding="utf-8") as f:
                    data = json.load(f)
                    if isinstance(data, dict) and data:
                        directory_cache = data
                        directory_payload_cache = None
                        return directory_cache
            except Exception:
                pass
        directory_cache = {}
        for fname in os.listdir(TOURNAMENTS_DIR):
            if fname.endswith(".json"):
                slug = fname[:-5]
                st = load_tournament(slug)
                if st:
                    directory_cache[slug] = build_summary(slug, st)
        directory_payload_cache = None
        return directory_cache


def get_directory_payload():
    global directory_payload_cache
    with state_lock:
        load_directory()
        if directory_payload_cache is not None:
            return directory_payload_cache
        items = sorted(directory_cache.values(), key=lambda x: x.get("updatedAt", ""), reverse=True)
        raw = json.dumps({"ok": True, "tournaments": items}, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        gz = gzip_bytes(raw)
        etag = make_etag(raw)
        directory_payload_cache = (etag, raw, gz)
        return directory_payload_cache


def load_tournament(slug):
    slug = safe_slug(slug)
    with state_lock:
        if slug in tournaments_cache:
            return tournaments_cache[slug]
        path = tournament_path(slug)
        if os.path.exists(path):
            try:
                with open(path, "r", encoding="utf-8") as f:
                    data = clean_tournament_bloat(json.load(f))
                    tournaments_cache[slug] = data
                    tournaments_ver.setdefault(slug, int(data.get("_version", 1)))
                    return data
            except Exception as exc:
                print(f"[WARN] Could not read {path}: {exc}")
        return None


def invalidate_caches(slug):
    global directory_payload_cache
    public_payload_cache.pop(slug, None)
    directory_payload_cache = None


def flush_dirty_to_disk():
    global dirty_directory
    with state_lock:
        slugs_to_write = list(dirty_slugs)
        dirty_slugs.clear()
        write_dir = dirty_directory
        dirty_directory = False
        snapshots = {s: json.dumps(tournaments_cache[s], ensure_ascii=False, separators=(",", ":"))
                     for s in slugs_to_write if s in tournaments_cache}
        dir_snapshot = json.dumps(directory_cache, ensure_ascii=False, indent=2) if write_dir else None

    for s, content in snapshots.items():
        try:
            path = tournament_path(s)
            tmp = path + ".tmp"
            with open(tmp, "w", encoding="utf-8") as f:
                f.write(content)
            os.replace(tmp, path)
        except Exception as exc:
            print(f"[WARN] Disk flush failed for {s}: {exc}")

    if dir_snapshot is not None:
        try:
            tmp = DIRECTORY_FILE + ".tmp"
            with open(tmp, "w", encoding="utf-8") as f:
                f.write(dir_snapshot)
            os.replace(tmp, DIRECTORY_FILE)
        except Exception as exc:
            print(f"[WARN] Directory flush failed: {exc}")


def background_flusher():
    while True:
        flush_event.wait(timeout=2.0)
        flush_event.clear()
        time.sleep(0.35)  # Coalesce bursts of referee score taps
        flush_dirty_to_disk()


flusher_thread = threading.Thread(target=background_flusher, daemon=True)
flusher_thread.start()
atexit.register(flush_dirty_to_disk)


def save_tournament(slug, data, event_type="update", patch_info=None):
    global dirty_directory
    slug = safe_slug(slug)
    with state_lock:
        clean_tournament_bloat(data)
        if "pins" not in data or not isinstance(data["pins"], dict):
            data["pins"] = dict(DEFAULT_PINS)
        else:
            data["pins"].setdefault("adminPin", DEFAULT_PINS["adminPin"])
            data["pins"].setdefault("refereePin", DEFAULT_PINS["refereePin"])
        data["slug"] = slug
        ver = tournaments_ver.get(slug, 0) + 1
        tournaments_ver[slug] = ver
        data["_version"] = ver
        data["_updatedAt"] = time.strftime("%Y-%m-%dT%H:%M:%S")
        tournaments_cache[slug] = data
        directory_cache[slug] = build_summary(slug, data)
        invalidate_caches(slug)
        dirty_slugs.add(slug)
        dirty_directory = True
        flush_event.set()

    broadcast_sse(slug, ver, event_type=event_type, patch_info=patch_info)


def delete_tournament(slug):
    global dirty_directory
    slug = safe_slug(slug)
    with state_lock:
        tournaments_cache.pop(slug, None)
        tournaments_ver.pop(slug, None)
        directory_cache.pop(slug, None)
        dirty_slugs.discard(slug)
        invalidate_caches(slug)
        path = tournament_path(slug)
        if os.path.exists(path):
            os.remove(path)
        dirty_directory = True
        flush_event.set()


def get_public_state_payload(slug):
    """Return cached (ver, etag, raw_bytes, gzip_bytes) for public viewer requests in O(1)."""
    slug = safe_slug(slug)
    with state_lock:
        ver = tournaments_ver.get(slug, 0)
        cached = public_payload_cache.get(slug)
        if cached and cached[0] == ver:
            return cached

        st = load_tournament(slug)
        if st is None:
            public_obj = None
        else:
            public_obj = {k: v for k, v in st.items() if k != "pins"}
            if isinstance(public_obj.get("referees"), list):
                public_obj["referees"] = [
                    {rk: rv for rk, rv in r.items() if rk != "pin"} if isinstance(r, dict) else r
                    for r in public_obj["referees"]
                ]

        ver = tournaments_ver.get(slug, 0)
        envelope = {
            "ok": True,
            "slug": slug,
            "initialized": public_obj is not None,
            "version": ver,
            "state": public_obj,
        }
        raw = json.dumps(envelope, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        gz = gzip_bytes(raw)
        etag = f'"v{ver}-{slug}"'
        entry = (ver, etag, raw, gz)
        public_payload_cache[slug] = entry
        return entry


def get_pins(slug):
    st = load_tournament(slug)
    if st and isinstance(st.get("pins"), dict):
        return {
            "adminPin": str(st["pins"].get("adminPin", DEFAULT_PINS["adminPin"])),
            "refereePin": str(st["pins"].get("refereePin", DEFAULT_PINS["refereePin"])),
        }
    return dict(DEFAULT_PINS)


def verify_role_pin(slug, role, pin):
    pin_str = str(pin or "").strip()
    if not pin_str:
        return False
    if role == "superadmin":
        return pin_str == SUPER_ADMIN_PIN
    if pin_str == SUPER_ADMIN_PIN:
        return True
    pins = get_pins(slug)
    if role == "admin":
        return pin_str == pins["adminPin"]
    if role == "referee":
        if pin_str == pins["refereePin"] or pin_str == pins["adminPin"]:
            return True
        st = load_tournament(slug)
        for r in (st.get("referees") or []) if st else []:
            if r.get("active", True) is not False and str(r.get("pin", "")).strip() == pin_str:
                return True
    return False


def find_referee_by_pin(slug, pin):
    pin_str = str(pin or "").strip()
    st = load_tournament(slug)
    for r in (st.get("referees") or []) if st else []:
        if r.get("active", True) is not False and str(r.get("pin", "")).strip() == pin_str:
            return r
    return None


def broadcast_sse(slug, ver, event_type="update", patch_info=None):
    msg_obj = {
        "slug": slug,
        "version": ver,
        "ts": time.time(),
        "viewers": count_online_viewers(slug),
    }
    if patch_info:
        msg_obj.update(patch_info)
    formatted = f"event: {event_type}\ndata: {json.dumps(msg_obj, ensure_ascii=False, separators=(',', ':'))}\n\n".encode("utf-8")

    dead = []
    with sse_lock:
        clients = sse_clients.get(slug, set())
        for q in list(clients):
            try:
                q.put_nowait(formatted)
            except queue.Full:
                dead.append(q)
        for q in dead:
            clients.discard(q)


def detect_lan_ip():
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.settimeout(0.3)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except Exception:
        return "127.0.0.1"


LAN_IP_CACHED = detect_lan_ip()


class HighConcurrencyHTTPServer(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True
    request_queue_size = 512


class MultiTenantHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):
        pass

    def _accepts_gzip(self):
        return "gzip" in (self.headers.get("Accept-Encoding", "") or "").lower()

    def _client_key(self):
        fwd = self.headers.get("X-Forwarded-For")
        if fwd:
            return fwd.split(",")[0].strip()
        return f"{self.client_address[0]}"

    def _send_bytes(self, code, raw_bytes, gz_bytes=None, content_type="application/json; charset=utf-8",
                    cache_control="no-cache", etag=None):
        if etag and self.headers.get("If-None-Match") == etag:
            self.send_response(304)
            self.send_header("ETag", etag)
            self.send_header("Cache-Control", cache_control)
            self.send_header("Content-Length", "0")
            self.end_headers()
            return

        use_gz = gz_bytes is not None and self._accepts_gzip() and len(raw_bytes) > 256
        body = gz_bytes if use_gz else raw_bytes

        self.send_response(code)
        self.send_header("Content-Type", content_type)
        if use_gz:
            self.send_header("Content-Encoding", "gzip")
            self.send_header("Vary", "Accept-Encoding")
        if etag:
            self.send_header("ETag", etag)
        self.send_header("Cache-Control", cache_control)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _send_json(self, code, obj, compress=False):
        raw = json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        gz = gzip_bytes(raw) if compress and len(raw) > 512 else None
        self._send_bytes(code, raw, gz_bytes=gz, cache_control="no-store")

    def _read_json_body(self):
        length = int(self.headers.get("Content-Length", "0") or "0")
        if length <= 0:
            return {}
        if length > 6 * 1024 * 1024:
            raise ValueError("Payload too large")
        raw = self.rfile.read(length)
        return json.loads(raw.decode("utf-8"))

    def do_GET(self):
        parsed = urlparse(self.path)
        path = parsed.path
        qs = parse_qs(parsed.query)
        slug = safe_slug(qs.get("slug", ["binh-dan-2026"])[0])

        if path == "/health":
            return self._send_json(200, {
                "ok": True,
                "status": "healthy",
                "tournaments": len(directory_cache),
            })

        if path == "/api/info":
            port = self.server.server_port
            host_header = self.headers.get("Host")
            proto = self.headers.get("X-Forwarded-Proto", "http")
            public_url = (
                f"{proto}://{host_header}/"
                if host_header and not host_header.startswith("127.0.0.1") and not host_header.startswith("localhost")
                else f"http://{LAN_IP_CACHED}:{port}/"
            )
            return self._send_json(200, {
                "ok": True,
                "liveSync": True,
                "multiTenant": True,
                "deltaSse": True,
                "lanIp": LAN_IP_CACHED,
                "port": port,
                "lanUrl": public_url,
            })

        if path == "/api/tournaments":
            etag, raw, gz = get_directory_payload()
            return self._send_bytes(200, raw, gz_bytes=gz, cache_control="no-cache", etag=etag)

        if path == "/api/state":
            record_viewer(slug, self._client_key())
            pin = self.headers.get("X-Pin", "")
            if pin and verify_role_pin(slug, "admin", pin):
                with state_lock:
                    st = load_tournament(slug)
                    ver = tournaments_ver.get(slug, 0)
                return self._send_json(200, {
                    "ok": True,
                    "slug": slug,
                    "initialized": st is not None,
                    "version": ver,
                    "viewers": count_online_viewers(slug),
                    "state": st,
                }, compress=True)

            ver, etag, raw, gz = get_public_state_payload(slug)
            return self._send_bytes(200, raw, gz_bytes=gz, cache_control="no-cache", etag=etag)

        if path == "/api/stream":
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream; charset=utf-8")
            self.send_header("Cache-Control", "no-cache, no-transform")
            self.send_header("Connection", "keep-alive")
            self.send_header("X-Accel-Buffering", "no")
            self.end_headers()

            client_q = queue.Queue(maxsize=48)
            with sse_lock:
                sse_clients.setdefault(slug, set()).add(client_q)
            try:
                hello_data = json.dumps({
                    "slug": slug,
                    "version": tournaments_ver.get(slug, 0),
                    "viewers": count_online_viewers(slug),
                }, separators=(",", ":"))
                self.wfile.write(f"event: hello\ndata: {hello_data}\n\n".encode("utf-8"))
                self.wfile.flush()

                while True:
                    try:
                        chunk = client_q.get(timeout=25)
                        self.wfile.write(chunk)
                        self.wfile.flush()
                    except queue.Empty:
                        self.wfile.write(b": ping\n\n")
                        self.wfile.flush()
            except (BrokenPipeError, ConnectionResetError, OSError):
                pass
            finally:
                with sse_lock:
                    if slug in sse_clients:
                        sse_clients[slug].discard(client_q)
            return

        # Serve static files with in-memory Gzip + ETag cache
        rel = "index.html" if path in ("/", "") else path.lstrip("/")
        safe_path = os.path.normpath(os.path.join(BASE_DIR, rel))
        if not safe_path.startswith(BASE_DIR) or safe_path.startswith(DATA_DIR) or safe_path.endswith(".py"):
            self.send_error(403, "Forbidden")
            return

        if not os.path.isfile(safe_path):
            self.send_error(404, "Not Found")
            return

        try:
            mtime = os.path.getmtime(safe_path)
        except OSError:
            self.send_error(404, "Not Found")
            return

        with static_lock:
            cached = static_cache.get(safe_path)
            if not cached or cached[0] != mtime:
                mime, _ = mimetypes.guess_type(safe_path)
                if safe_path.endswith(".js"):
                    mime = "application/javascript; charset=utf-8"
                elif safe_path.endswith(".css"):
                    mime = "text/css; charset=utf-8"
                elif safe_path.endswith(".html"):
                    mime = "text/html; charset=utf-8"
                elif safe_path.endswith(".json"):
                    mime = "application/json; charset=utf-8"
                elif not mime:
                    mime = "application/octet-stream"

                with open(safe_path, "rb") as f:
                    raw_data = f.read()

                gz_data = gzip_bytes(raw_data) if safe_path.endswith(COMPRESSIBLE_EXTS) else None
                etag = make_etag(raw_data)
                cached = (mtime, etag, mime, raw_data, gz_data)
                static_cache[safe_path] = cached

        _, etag, mime, raw_data, gz_data = cached
        has_ver_query = "v=" in parsed.query
        cache_hdr = "public, max-age=86400" if has_ver_query else "public, max-age=60, must-revalidate"
        self._send_bytes(200, raw_data, gz_bytes=gz_data, content_type=mime, cache_control=cache_hdr, etag=etag)

    def do_POST(self):
        parsed = urlparse(self.path)
        path = parsed.path
        qs = parse_qs(parsed.query)
        slug = safe_slug(qs.get("slug", ["binh-dan-2026"])[0])

        try:
            body = self._read_json_body()
        except Exception:
            return self._send_json(400, {"ok": False, "error": "Invalid JSON"})

        if path == "/api/auth":
            role = body.get("role")
            pin = body.get("pin", "")
            req_slug = safe_slug(body.get("slug") or slug)
            if role not in ("admin", "referee", "superadmin"):
                return self._send_json(400, {"ok": False, "error": "Invalid role"})
            if verify_role_pin(req_slug, role, pin):
                ref_obj = find_referee_by_pin(req_slug, pin) if role == "referee" else None
                return self._send_json(200, {"ok": True, "role": role, "referee": ref_obj})
            return self._send_json(401, {"ok": False, "error": "Sai mã PIN!"})

        if path == "/api/tournaments":
            new_slug = safe_slug(body.get("slug"))
            state = body.get("state")
            if not isinstance(state, dict):
                return self._send_json(400, {"ok": False, "error": "Missing tournament state"})
            with state_lock:
                if load_tournament(new_slug) is not None and not body.get("overwrite"):
                    return self._send_json(409, {"ok": False, "error": f"Mã giải '{new_slug}' đã tồn tại!"})
                save_tournament(new_slug, state)
            return self._send_json(200, {"ok": True, "slug": new_slug, "summary": directory_cache.get(new_slug)})

        if path == "/api/init":
            with state_lock:
                if load_tournament(slug) is None and isinstance(body.get("state"), dict):
                    save_tournament(slug, body["state"])
            return self._send_json(200, {"ok": True, "slug": slug, "version": tournaments_ver.get(slug, 1)})

        if path == "/api/state":
            pin = self.headers.get("X-Pin", "")
            if not verify_role_pin(slug, "admin", pin):
                return self._send_json(403, {"ok": False, "error": "Cần quyền Admin để thay đổi dữ liệu giải!"})
            new_state = body.get("state")
            if not isinstance(new_state, dict):
                return self._send_json(400, {"ok": False, "error": "Missing state"})
            if "pins" not in new_state:
                new_state["pins"] = get_pins(slug)
            save_tournament(slug, new_state, event_type="update")
            return self._send_json(200, {"ok": True, "slug": slug, "version": tournaments_ver.get(slug, 1)})

        if path == "/api/superadmin/update":
            pin = self.headers.get("X-Pin", "")
            if not verify_role_pin(slug, "superadmin", pin):
                return self._send_json(403, {"ok": False, "error": "Cần quyền Super Admin!"})
            target_slug = safe_slug(body.get("slug"))
            action = body.get("action")
            if action == "delete":
                delete_tournament(target_slug)
                return self._send_json(200, {"ok": True})
            st = load_tournament(target_slug)
            if not st:
                return self._send_json(404, {"ok": False, "error": "Không tìm thấy giải"})
            if action == "set_plan":
                st.setdefault("branding", {})["plan"] = body.get("plan", "pro")
                save_tournament(target_slug, st)
                return self._send_json(200, {"ok": True, "summary": directory_cache.get(target_slug)})
            if action == "toggle_lock":
                st["locked"] = not bool(st.get("locked", False))
                save_tournament(target_slug, st)
                return self._send_json(200, {"ok": True, "summary": directory_cache.get(target_slug)})
            return self._send_json(400, {"ok": False, "error": "Unknown action"})

        self._send_json(404, {"ok": False, "error": "Endpoint not found"})

    def do_PATCH(self):
        parsed = urlparse(self.path)
        path = parsed.path
        qs = parse_qs(parsed.query)
        slug = safe_slug(qs.get("slug", ["binh-dan-2026"])[0])

        try:
            body = self._read_json_body()
        except Exception:
            return self._send_json(400, {"ok": False, "error": "Invalid JSON"})

        pin = self.headers.get("X-Pin", "")
        if not verify_role_pin(slug, "referee", pin):
            return self._send_json(403, {"ok": False, "error": "Cần quyền Trọng tài hoặc Admin!"})

        if path == "/api/match":
            tie_id = body.get("tieId")
            match_idx = body.get("matchIdx")
            match_state = strip_match_bloat(body.get("matchState"))
            with state_lock:
                st = load_tournament(slug)
                if not st:
                    return self._send_json(404, {"ok": False, "error": "No tournament loaded"})
                tie = next((t for t in st.get("ties", []) if t.get("id") == tie_id), None)
                if not tie or not isinstance(match_idx, int) or match_idx < 0 or match_idx >= len(tie.get("matches", [])):
                    return self._send_json(404, {"ok": False, "error": "Match not found"})
                tie["matches"][match_idx] = match_state
                if body.get("refereeName") and (not tie.get("refereeName") or tie.get("refereeName") == "Trọng tài sân"):
                    tie["refereeName"] = body["refereeName"]
                save_tournament(
                    slug,
                    st,
                    event_type="patch",
                    patch_info={"tieId": tie_id, "matchIdx": match_idx, "matchState": match_state},
                )
            return self._send_json(200, {"ok": True, "version": tournaments_ver.get(slug, 1)})

        if path == "/api/lineup":
            tie_id = body.get("tieId")
            with state_lock:
                st = load_tournament(slug)
                if not st:
                    return self._send_json(404, {"ok": False, "error": "No tournament loaded"})
                tie = next((t for t in st.get("ties", []) if t.get("id") == tie_id), None)
                if not tie:
                    return self._send_json(404, {"ok": False, "error": "Tie not found"})
                for field in ("lineupA", "lineupB", "singlesOrderA", "singlesOrderB", "matches"):
                    if field in body:
                        val = body[field]
                        if field == "matches" and isinstance(val, list):
                            val = [strip_match_bloat(m) for m in val]
                        tie[field] = val
                save_tournament(slug, st, event_type="update")
            return self._send_json(200, {"ok": True, "version": tournaments_ver.get(slug, 1)})

        self._send_json(404, {"ok": False, "error": "Endpoint not found"})


def main():
    env_port = os.environ.get("PORT")
    default_host = "0.0.0.0" if env_port else os.environ.get("HOST", "127.0.0.1")
    default_port = int(env_port) if env_port else 8765

    parser = argparse.ArgumentParser(description="Pickleball 1986 High-Concurrency Server")
    parser.add_argument("--host", default=default_host, help="Bind host (use 0.0.0.0 for LAN/Cloud)")
    parser.add_argument("--port", type=int, default=default_port, help="Port number")
    args = parser.parse_args()

    load_directory()
    httpd = HighConcurrencyHTTPServer((args.host, args.port), MultiTenantHandler)
    print(
        f"Pickleball 1986 Server (300+ Viewers Ready) at http://{args.host}:{args.port}/ "
        f"(LAN: http://{LAN_IP_CACHED}:{args.port}/)",
        flush=True,
    )
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        flush_dirty_to_disk()
        httpd.server_close()


if __name__ == "__main__":
    main()
