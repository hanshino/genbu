#!/usr/bin/env python3
"""Deploy webhook for the EC2 host (stdlib only; systemd unit deploy-hook.service, see README.md).

Caddy forwards https://genbu.hanshino.dev/hooks/* here (host.docker.internal → docker0).

  POST /hooks/deploy   signed request → touch the trigger file; stack-deploy.path then starts stack-deploy.service
                       (db-sync.sh, then compose pull / up). The body carries nothing the host acts on: what gets
                       deployed is whatever GitHub says (genbu main's db.lock.json, the :latest images), so a leaked
                       secret can only cause a redeploy of the published state.
  GET  /hooks/status   the game DB's sha256 and the last stack-deploy run, for callers waiting on a release.

Signature: X-Hook-Timestamp: <unix seconds>, X-Hook-Signature: hex HMAC-SHA256(secret, "<timestamp>.<body>").
Timestamps older or newer than five minutes are refused, and a signature is accepted once.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import os
import subprocess
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

WINDOW = 300  # seconds a signed request stays valid
MAX_BODY = 64 * 1024

LISTEN = os.environ.get("HOOK_LISTEN", "172.17.0.1")
PORT = int(os.environ.get("HOOK_PORT", "9300"))
SECRET_FILE = Path(os.environ.get("HOOK_SECRET_FILE", "/home/ubuntu/stack/secrets/deploy-hook.secret"))
TRIGGER = Path(os.environ.get("HOOK_TRIGGER", "/home/ubuntu/stack/.deploy-trigger"))
DB = Path(os.environ.get("HOOK_DB", "/home/ubuntu/data/tthol.sqlite"))
UNIT = os.environ.get("HOOK_UNIT", "stack-deploy.service")


def sign(secret: bytes, timestamp: str, body: bytes) -> str:
    return hmac.new(secret, timestamp.encode() + b"." + body, hashlib.sha256).hexdigest()


class Verifier:
    """Checks signatures; remembers accepted ones for the window so a captured request cannot be replayed."""

    def __init__(self, secret: bytes, now=time.time):
        self.secret = secret
        self.now = now
        self.seen: dict[str, float] = {}
        self.lock = threading.Lock()

    def check(self, timestamp: str | None, signature: str | None, body: bytes) -> str | None:
        """None when accepted, else the reason."""
        if not timestamp or not signature:
            return "missing signature headers"
        try:
            ts = int(timestamp)
        except ValueError:
            return "bad timestamp"
        now = self.now()
        if abs(now - ts) > WINDOW:
            return "timestamp outside the window"
        if not hmac.compare_digest(sign(self.secret, timestamp, body), signature.strip().lower()):
            return "bad signature"
        with self.lock:
            self.seen = {s: t for s, t in self.seen.items() if now - t <= 2 * WINDOW}
            if signature in self.seen:
                return "replayed"
            self.seen[signature] = now
        return None


_db_cache: dict[str, object] = {}


def db_sha256(path: Path = DB) -> str | None:
    """sha256 of the DB, cached on (inode, size, mtime): it is ~100 MB and status is polled."""
    try:
        st = path.stat()
    except FileNotFoundError:
        return None
    key = (st.st_ino, st.st_size, st.st_mtime_ns)
    if _db_cache.get("key") != key:
        h = hashlib.sha256()
        with path.open("rb") as f:
            for chunk in iter(lambda: f.read(1 << 20), b""):
                h.update(chunk)
        _db_cache.update(key=key, sha=h.hexdigest())
    return _db_cache["sha"]  # type: ignore[return-value]


def unit_state(unit: str = UNIT) -> dict[str, str]:
    props = "ActiveState,Result,ExecMainStartTimestamp,ExecMainExitTimestamp,ExecMainStatus"
    out = subprocess.run(
        ["systemctl", "show", unit, "-p", props], capture_output=True, text=True, timeout=10, check=False
    ).stdout
    return dict(line.split("=", 1) for line in out.splitlines() if "=" in line)


def make_handler(verifier: Verifier):
    class Handler(BaseHTTPRequestHandler):
        server_version = "deploy-hook"

        def _send(self, code: int, payload: dict) -> None:
            data = json.dumps(payload).encode()
            self.send_response(code)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(data)

        def do_GET(self) -> None:
            if self.path.split("?")[0] != "/hooks/status":
                return self._send(404, {"error": "not found"})
            self._send(200, {"db_sha256": db_sha256(), "deploy": unit_state()})

        def do_POST(self) -> None:
            if self.path.split("?")[0] != "/hooks/deploy":
                return self._send(404, {"error": "not found"})
            length = int(self.headers.get("Content-Length") or 0)
            if length > MAX_BODY:
                return self._send(413, {"error": "body too large"})
            body = self.rfile.read(length)
            why = verifier.check(self.headers.get("X-Hook-Timestamp"), self.headers.get("X-Hook-Signature"), body)
            if why:
                self.log_message("refused: %s", why)
                return self._send(401, {"error": why})
            TRIGGER.write_text(f"{time.time():.0f} {body[:200].decode('utf-8', 'replace')}\n")
            self.log_message("deploy queued: %s", body[:200].decode("utf-8", "replace"))
            self._send(202, {"queued": True})

        def log_message(self, fmt: str, *args) -> None:
            # Caddy is the only client, so the peer address is useless; Caddy adds X-Forwarded-For
            who = self.headers.get("X-Forwarded-For", "-") if hasattr(self, "headers") and self.headers else "-"
            sys.stderr.write(f"{who} {fmt % args}\n")

    return Handler


def main() -> None:
    secret = SECRET_FILE.read_text().strip().encode()
    if len(secret) < 32:
        sys.exit(f"{SECRET_FILE}: secret too short")
    server = ThreadingHTTPServer((LISTEN, PORT), make_handler(Verifier(secret)))
    sys.stderr.write(f"deploy-hook listening on {LISTEN}:{PORT}\n")
    server.serve_forever()


if __name__ == "__main__":
    main()
