#!/usr/bin/env python3
"""
Bính Dần Pickleball — Zero-Dependency Real-Time Sync & Web Server
Supports:
- Static PWA serving (HTML/CSS/JS/Assets)
- Persistent JSON tournament storage (data/tournament.json)
- Role-based PIN authentication (Admin / Referee / Public Spectator)
- Granular match updates (multiple courts officiate simultaneously without overwriting)
- Live Server-Sent Events (SSE) push to all connected Spectators, Referees & Admins
"""

import argparse
import json
import mimetypes
import os
import queue
import socket
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.path.join(BASE_DIR, "data")
DATA_FILE = os.path.join(DATA_DIR, "tournament.json")

os.makedirs(DATA_DIR, exist_ok=True)

state_lock = threading.RLock()
sse_clients = set()
sse_lock = threading.Lock()
server_state = None
state_version = 1

DEFAULT_PINS = {
    "adminPin": "8888",
    "refereePin": "1111",
}

DEFAULT_REFEREES = [
    {"id": "ref_1", "name": "TT. Nguyễn Văn An", "pin": "1101", "court": "Sân 1", "phone": "", "active": True},
    {"id": "ref_2", "name": "TT. Trần Minh Quân", "pin": "1102", "court": "Sân 2", "phone": "", "active": True},
    {"id": "ref_3", "name": "TT. Lê Quốc Huy", "pin": "1103", "court": "Sân 3", "phone": "", "active": True},
    {"id": "ref_4", "name": "TT. Phạm Thu Trang", "pin": "1104", "court": "Sân 4", "phone": "", "active": True},
]


def load_disk_state():
    global server_state
    if os.path.exists(DATA_FILE):
        try:
            with open(DATA_FILE, "r", encoding="utf-8") as f:
                server_state = json.load(f)
                if isinstance(server_state, dict) and "referees" not in server_state:
                    server_state["referees"] = [dict(r) for r in DEFAULT_REFEREES]
                return server_state
        except Exception as exc:
            print(f"[WARN] Could not read {DATA_FILE}: {exc}")
    return None


def save_disk_state(data):
    global server_state, state_version
    with state_lock:
        if "pins" not in data or not isinstance(data["pins"], dict):
            data["pins"] = dict(DEFAULT_PINS)
        else:
            data["pins"].setdefault("adminPin", DEFAULT_PINS["adminPin"])
            data["pins"].setdefault("refereePin", DEFAULT_PINS["refereePin"])
        if "referees" not in data or not isinstance(data["referees"], list):
            data["referees"] = [dict(r) for r in DEFAULT_REFEREES]
        server_state = data
        state_version += 1
        server_state["_version"] = state_version
        server_state["_updatedAt"] = time.strftime("%Y-%m-%dT%H:%M:%S")
        tmp_path = DATA_FILE + ".tmp"
        with open(tmp_path, "w", encoding="utf-8") as f:
            json.dump(server_state, f, ensure_ascii=False, indent=2)
        os.replace(tmp_path, DATA_FILE)
    broadcast_update()


def get_public_state(include_pins=False):
    with state_lock:
        if server_state is None:
            return None
        copy = json.loads(json.dumps(server_state))
        if not include_pins:
            if "pins" in copy:
                del copy["pins"]
            if isinstance(copy.get("referees"), list):
                copy["referees"] = [
                    {k: v for k, v in r.items() if k != "pin"}
                    for r in copy["referees"]
                    if isinstance(r, dict)
                ]
        return copy


def get_pins():
    with state_lock:
        if server_state and isinstance(server_state.get("pins"), dict):
            return {
                "adminPin": str(server_state["pins"].get("adminPin", DEFAULT_PINS["adminPin"])),
                "refereePin": str(server_state["pins"].get("refereePin", DEFAULT_PINS["refereePin"])),
            }
        return dict(DEFAULT_PINS)


def find_referee_by_pin(pin_str):
    with state_lock:
        if not server_state or not isinstance(server_state.get("referees"), list):
            return None
        for r in server_state["referees"]:
            if not isinstance(r, dict):
                continue
            if r.get("active", True) is False:
                continue
            if str(r.get("pin", "")).strip() == pin_str and pin_str:
                return {
                    "id": r.get("id", ""),
                    "name": r.get("name", "Trọng tài"),
                    "court": r.get("court", ""),
                    "phone": r.get("phone", ""),
                }
        return None


def verify_role_pin(role, pin):
    pins = get_pins()
    pin_str = str(pin or "").strip()
    if not pin_str:
        return False
    if role == "admin":
        return pin_str == pins["adminPin"]
    if role == "referee":
        if pin_str == pins["refereePin"] or pin_str == pins["adminPin"]:
            return True
        return find_referee_by_pin(pin_str) is not None
    return False


def broadcast_update():
    payload = json.dumps({"version": state_version, "ts": time.time()})
    dead = []
    with sse_lock:
        for q in list(sse_clients):
            try:
                q.put_nowait(payload)
            except queue.Full:
                dead.append(q)
        for q in dead:
            sse_clients.discard(q)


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


class BinhDanHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):
        # Clean concise server logs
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

        if path == "/health":
            return self._send_json(200, {"ok": True, "status": "healthy", "version": state_version})

        if path == "/api/info":
            lan_ip = detect_lan_ip()
            port = self.server.server_port
            host_header = self.headers.get("Host")
            proto = self.headers.get("X-Forwarded-Proto", "http")
            public_url = f"{proto}://{host_header}/" if host_header and not host_header.startswith("127.0.0.1") and not host_header.startswith("localhost") else f"http://{lan_ip}:{port}/"
            return self._send_json(200, {
                "ok": True,
                "liveSync": True,
                "lanIp": lan_ip,
                "port": port,
                "lanUrl": public_url,
                "version": state_version,
            })

        if path == "/api/state":
            pin = self.headers.get("X-Pin", "")
            is_admin = verify_role_pin("admin", pin)
            st = get_public_state(include_pins=is_admin)
            return self._send_json(200, {
                "ok": True,
                "initialized": st is not None,
                "version": state_version,
                "state": st,
            })

        if path == "/api/stream":
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Connection", "keep-alive")
            self.end_headers()

            client_q = queue.Queue(maxsize=20)
            with sse_lock:
                sse_clients.add(client_q)
            try:
                init_msg = f"event: hello\ndata: {json.dumps({'version': state_version})}\n\n"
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
                    sse_clients.discard(client_q)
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

        try:
            body = self._read_json_body()
        except Exception:
            return self._send_json(400, {"ok": False, "error": "Invalid JSON"})

        if path == "/api/auth":
            role = body.get("role")
            pin = str(body.get("pin", "")).strip()
            if role not in ("admin", "referee"):
                return self._send_json(400, {"ok": False, "error": "Invalid role"})
            if verify_role_pin(role, pin):
                matched_ref = find_referee_by_pin(pin) if role == "referee" else None
                return self._send_json(200, {"ok": True, "role": role, "referee": matched_ref})
            return self._send_json(401, {"ok": False, "error": "Sai mã PIN! Vui lòng kiểm tra lại."})

        if path == "/api/init":
            # Bootstrap initial sample state if server has no data yet
            with state_lock:
                if server_state is None and isinstance(body.get("state"), dict):
                    save_disk_state(body["state"])
            return self._send_json(200, {"ok": True, "version": state_version})

        if path == "/api/state":
            pin = self.headers.get("X-Pin", "")
            if not verify_role_pin("admin", pin):
                return self._send_json(403, {"ok": False, "error": "Cần quyền Admin để thay đổi dữ liệu giải!"})
            new_state = body.get("state")
            if not isinstance(new_state, dict):
                return self._send_json(400, {"ok": False, "error": "Missing state"})
            # Preserve pins if not included in payload
            if "pins" not in new_state:
                new_state["pins"] = get_pins()
            save_disk_state(new_state)
            return self._send_json(200, {"ok": True, "version": state_version})

        self._send_json(404, {"ok": False, "error": "Endpoint not found"})

    def do_PATCH(self):
        parsed = urlparse(self.path)
        path = parsed.path

        try:
            body = self._read_json_body()
        except Exception:
            return self._send_json(400, {"ok": False, "error": "Invalid JSON"})

        pin = self.headers.get("X-Pin", "")
        if not verify_role_pin("referee", pin):
            return self._send_json(403, {"ok": False, "error": "Cần quyền Trọng tài hoặc Admin!"})

        if path == "/api/match":
            tie_id = body.get("tieId")
            match_idx = body.get("matchIdx")
            match_state = body.get("matchState")
            with state_lock:
                if not server_state:
                    return self._send_json(404, {"ok": False, "error": "No tournament loaded"})
                tie = next((t for t in server_state.get("ties", []) if t.get("id") == tie_id), None)
                if not tie or not isinstance(match_idx, int) or match_idx < 0 or match_idx >= len(tie.get("matches", [])):
                    return self._send_json(404, {"ok": False, "error": "Match not found"})
                tie["matches"][match_idx] = match_state
                save_disk_state(server_state)
            return self._send_json(200, {"ok": True, "version": state_version})

        if path == "/api/lineup":
            tie_id = body.get("tieId")
            with state_lock:
                if not server_state:
                    return self._send_json(404, {"ok": False, "error": "No tournament loaded"})
                tie = next((t for t in server_state.get("ties", []) if t.get("id") == tie_id), None)
                if not tie:
                    return self._send_json(404, {"ok": False, "error": "Tie not found"})
                for field in ("lineupA", "lineupB", "singlesOrderA", "singlesOrderB", "matches"):
                    if field in body:
                        tie[field] = body[field]
                save_disk_state(server_state)
            return self._send_json(200, {"ok": True, "version": state_version})

        self._send_json(404, {"ok": False, "error": "Endpoint not found"})


def main():
    env_port = os.environ.get("PORT")
    default_host = "0.0.0.0" if env_port else os.environ.get("HOST", "127.0.0.1")
    default_port = int(env_port) if env_port else 8765

    parser = argparse.ArgumentParser(description="Bính Dần Pickleball Live Server")
    parser.add_argument("--host", default=default_host, help="Bind host (use 0.0.0.0 for court Wi-Fi LAN / Cloud)")
    parser.add_argument("--port", type=int, default=default_port, help="Port number")
    args = parser.parse_args()

    load_disk_state()
    httpd = ThreadingHTTPServer((args.host, args.port), BinhDanHandler)
    lan_ip = detect_lan_ip()
    print(f"Bính Dần Pickleball Live Server running at http://{args.host}:{args.port}/ (LAN: http://{lan_ip}:{args.port}/)", flush=True)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        httpd.server_close()


if __name__ == "__main__":
    main()
