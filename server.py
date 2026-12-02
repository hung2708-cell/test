#!/usr/bin/env python3
"""
PickPro / Bính Dần Pickleball — Multi-Tenant Real-Time Sync SaaS Server
Zero external dependencies (Python 3 stdlib only).
Supports:
- Multi-tournament isolation: data/tournaments/<slug>.json + data/directory.json
- Per-tournament SSE real-time streaming (/api/stream?slug=...)
- Per-tournament PIN authentication (Admin / Referee) & Platform Super Admin PIN
- Atomic per-match updates (/api/match?slug=...) so multiple courts never overwrite each other
- Static PWA serving for web & mobile
"""

import argparse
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
tournaments_cache = {}   # slug -> dict
tournaments_ver = {}     # slug -> int
directory_cache = {}     # slug -> summary dict
sse_clients = {}         # slug -> set(Queue)
sse_lock = threading.Lock()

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


def load_directory():
    global directory_cache
    with state_lock:
        if os.path.exists(DIRECTORY_FILE):
            try:
                with open(DIRECTORY_FILE, "r", encoding="utf-8") as f:
                    data = json.load(f)
                    if isinstance(data, dict):
                        directory_cache = data
                        return directory_cache
            except Exception:
                pass
        # Rebuild from existing tournament files if directory missing
        directory_cache = {}
        for fname in os.listdir(TOURNAMENTS_DIR):
            if fname.endswith(".json"):
                slug = fname[:-5]
                st = load_tournament(slug)
                if st:
                    directory_cache[slug] = build_summary(slug, st)
        return directory_cache


def save_directory():
    with state_lock:
        tmp = DIRECTORY_FILE + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(directory_cache, f, ensure_ascii=False, indent=2)
        os.replace(tmp, DIRECTORY_FILE)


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


def load_tournament(slug):
    slug = safe_slug(slug)
    with state_lock:
        if slug in tournaments_cache:
            return tournaments_cache[slug]
        path = tournament_path(slug)
        if os.path.exists(path):
            try:
                with open(path, "r", encoding="utf-8") as f:
                    data = json.load(f)
                    tournaments_cache[slug] = data
                    tournaments_ver.setdefault(slug, int(data.get("_version", 1)))
                    return data
            except Exception as exc:
                print(f"[WARN] Could not read {path}: {exc}")
        return None


def save_tournament(slug, data):
    slug = safe_slug(slug)
    with state_lock:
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

        path = tournament_path(slug)
        tmp = path + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, indent=2)
        os.replace(tmp, path)

        directory_cache[slug] = build_summary(slug, data)
        save_directory()

    broadcast_update(slug, ver)


def delete_tournament(slug):
    slug = safe_slug(slug)
    with state_lock:
        tournaments_cache.pop(slug, None)
        tournaments_ver.pop(slug, None)
        directory_cache.pop(slug, None)
        path = tournament_path(slug)
        if os.path.exists(path):
            os.remove(path)
        save_directory()


def get_public_tournament(slug, include_pins=False):
    st = load_tournament(slug)
    if st is None:
        return None
    copy = json.loads(json.dumps(st))
    if not include_pins and "pins" in copy:
        del copy["pins"]
    return copy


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


def broadcast_update(slug, ver):
    payload = json.dumps({"slug": slug, "version": ver, "ts": time.time()})
    dead = []
    with sse_lock:
        clients = sse_clients.get(slug, set())
        for q in list(clients):
            try:
                q.put_nowait(payload)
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


class MultiTenantHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):
        pass

    def _send_json(self, code, obj):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _read_json_body(self):
        length = int(self.headers.get("Content-Length", "0") or "0")
        if length <= 0:
            return {}
        raw = self.rfile.read(length)
        return json.loads(raw.decode("utf-8"))

    def do_GET(self):
        parsed = urlparse(self.path)
        path = parsed.path
        qs = parse_qs(parsed.query)
        slug = safe_slug(qs.get("slug", ["binh-dan-2026"])[0])

        if path == "/health":
            return self._send_json(200, {"ok": True, "status": "healthy", "tournaments": len(directory_cache)})

        if path == "/api/info":
            lan_ip = detect_lan_ip()
            port = self.server.server_port
            host_header = self.headers.get("Host")
            proto = self.headers.get("X-Forwarded-Proto", "http")
            public_url = (
                f"{proto}://{host_header}/"
                if host_header and not host_header.startswith("127.0.0.1") and not host_header.startswith("localhost")
                else f"http://{lan_ip}:{port}/"
            )
            return self._send_json(200, {
                "ok": True,
                "liveSync": True,
                "multiTenant": True,
                "lanIp": lan_ip,
                "port": port,
                "lanUrl": public_url,
            })

        if path == "/api/tournaments":
            load_directory()
            items = sorted(directory_cache.values(), key=lambda x: x.get("updatedAt", ""), reverse=True)
            return self._send_json(200, {"ok": True, "tournaments": items})

        if path == "/api/state":
            pin = self.headers.get("X-Pin", "")
            is_admin = verify_role_pin(slug, "admin", pin)
            st = get_public_tournament(slug, include_pins=is_admin)
            return self._send_json(200, {
                "ok": True,
                "slug": slug,
                "initialized": st is not None,
                "version": tournaments_ver.get(slug, 0),
                "state": st,
            })

        if path == "/api/stream":
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Connection", "keep-alive")
            self.end_headers()

            client_q = queue.Queue(maxsize=24)
            with sse_lock:
                sse_clients.setdefault(slug, set()).add(client_q)
            try:
                init_msg = f"event: hello\ndata: {json.dumps({'slug': slug, 'version': tournaments_ver.get(slug, 0)})}\n\n"
                self.wfile.write(init_msg.encode("utf-8"))
                self.wfile.flush()

                while True:
                    try:
                        payload = client_q.get(timeout=20)
                        msg = f"event: update\ndata: {payload}\n\n"
                        self.wfile.write(msg.encode("utf-8"))
                        self.wfile.flush()
                    except queue.Empty:
                        self.wfile.write(b": keepalive\n\n")
                        self.wfile.flush()
            except (BrokenPipeError, ConnectionResetError, OSError):
                pass
            finally:
                with sse_lock:
                    if slug in sse_clients:
                        sse_clients[slug].discard(client_q)
            return

        # Serve static files safely inside BASE_DIR
        rel = "index.html" if path in ("/", "") else path.lstrip("/")
        safe_path = os.path.normpath(os.path.join(BASE_DIR, rel))
        if not safe_path.startswith(BASE_DIR) or safe_path.startswith(DATA_DIR) or safe_path.endswith(".py"):
            self.send_error(403, "Forbidden")
            return

        if not os.path.isfile(safe_path):
            self.send_error(404, "Not Found")
            return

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
            data = f.read()

        self.send_response(200)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(data)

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
            # Create a brand-new tournament tenant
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
            save_tournament(slug, new_state)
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
            match_state = body.get("matchState")
            with state_lock:
                st = load_tournament(slug)
                if not st:
                    return self._send_json(404, {"ok": False, "error": "No tournament loaded"})
                tie = next((t for t in st.get("ties", []) if t.get("id") == tie_id), None)
                if not tie or not isinstance(match_idx, int) or match_idx < 0 or match_idx >= len(tie.get("matches", [])):
                    return self._send_json(404, {"ok": False, "error": "Match not found"})
                tie["matches"][match_idx] = match_state
                save_tournament(slug, st)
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
                        tie[field] = body[field]
                save_tournament(slug, st)
            return self._send_json(200, {"ok": True, "version": tournaments_ver.get(slug, 1)})

        self._send_json(404, {"ok": False, "error": "Endpoint not found"})


def main():
    env_port = os.environ.get("PORT")
    default_host = "0.0.0.0" if env_port else os.environ.get("HOST", "127.0.0.1")
    default_port = int(env_port) if env_port else 8765

    parser = argparse.ArgumentParser(description="PickPro Multi-Tenant Pickleball SaaS Server")
    parser.add_argument("--host", default=default_host, help="Bind host (use 0.0.0.0 for LAN/Cloud)")
    parser.add_argument("--port", type=int, default=default_port, help="Port number")
    args = parser.parse_args()

    load_directory()
    httpd = ThreadingHTTPServer((args.host, args.port), MultiTenantHandler)
    lan_ip = detect_lan_ip()
    print(f"PickPro Multi-Tenant Server running at http://{args.host}:{args.port}/ (LAN: http://{lan_ip}:{args.port}/)", flush=True)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        httpd.server_close()


if __name__ == "__main__":
    main()
