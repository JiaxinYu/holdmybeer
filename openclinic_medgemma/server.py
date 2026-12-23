#!/usr/bin/env python3
"""
ITRI OpenClinic AI - Local Static Server & MedGemma-2 Proxy
Usage:
    python3 server.py
Then open in Google Chrome:
    http://localhost:8080
"""

import json
import os
import time
import urllib.error
import urllib.request
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

PORT = int(os.environ.get("PORT", "8080"))
MEDGEMMA_URL = os.environ.get(
    "MEDGEMMA_URL", "http://61.220.111.176:18898/v1/chat/completions"
)
MEDGEMMA_TOKEN = os.environ.get("MEDGEMMA_TOKEN", "")


class OpenClinicHandler(SimpleHTTPRequestHandler):
    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization")
        self.end_headers()

    def do_POST(self):
        if self.path != "/api/medgemma":
            self.send_error(404, "Not Found")
            return

        if not MEDGEMMA_TOKEN:
            print("[MedGemma-2] MEDGEMMA_TOKEN is not set; refusing to forward")
            self.send_response(500)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Access-Control-Allow-Origin", "*")
            self.end_headers()
            self.wfile.write(json.dumps({"error": "MEDGEMMA_TOKEN is not set. Please set the MEDGEMMA_TOKEN environment variable."}, ensure_ascii=False).encode("utf-8"))
            return

        content_length = int(self.headers.get("Content-Length", "0"))
        body = self.rfile.read(content_length)
        t0 = time.time()

        try:
            req_json = json.loads(body.decode("utf-8"))
            print(f"[MedGemma-2] Forwarding request model={req_json.get('model')} messages={len(req_json.get('messages', []))}")
        except Exception:
            print("[MedGemma-2] Forwarding raw request")

        req = urllib.request.Request(
            MEDGEMMA_URL,
            data=body,
            method="POST",
            headers={
                "Content-Type": "application/json",
                "Authorization": f"Bearer {MEDGEMMA_TOKEN}",
            },
        )

        try:
            with urllib.request.urlopen(req, timeout=120) as resp:
                resp_body = resp.read()
                dt = int((time.time() - t0) * 1000)
                print(f"[MedGemma-2] Success status={resp.status} bytes={len(resp_body)} latency={dt}ms")
                self.send_response(resp.status)
                self.send_header("Content-Type", "application/json; charset=utf-8")
                self.send_header("Access-Control-Allow-Origin", "*")
                self.end_headers()
                self.wfile.write(resp_body)
        except urllib.error.HTTPError as e:
            err_body = e.read()
            print(f"[MedGemma-2] HTTP Error {e.code}: {err_body[:200]}")
            self.send_response(e.code)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Access-Control-Allow-Origin", "*")
            self.end_headers()
            self.wfile.write(err_body)
        except Exception as e:
            print(f"[MedGemma-2] Proxy Error: {e}")
            self.send_response(502)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Access-Control-Allow-Origin", "*")
            self.end_headers()
            self.wfile.write(json.dumps({"error": str(e)}).encode("utf-8"))


if __name__ == "__main__":
    os.chdir(os.path.dirname(os.path.abspath(__file__)))
    server = ThreadingHTTPServer(("127.0.0.1", PORT), OpenClinicHandler)
    print(f"ITRI OpenClinic AI running at: http://localhost:{PORT}")
    print(f"Proxying /api/medgemma -> {MEDGEMMA_URL}")
    if not MEDGEMMA_TOKEN:
        print("WARNING: MEDGEMMA_TOKEN environment variable is not set. /api/medgemma will return HTTP 500 until it is set.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nServer stopped.")
