#!/usr/bin/env python3
"""Dev stand-in for `img edit`: serves the editor and one doc dir over the contract's API.

    python3 editor/dev/mock-server.py <doc dir or index.html> [--port N]

Export is faked: it answers with the run JSON `img render` would print and writes nothing.
"""
import argparse
import json
import mimetypes
import os
import re
import sys
import tempfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import unquote, urlsplit

EDITOR_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
mimetypes.add_type("text/javascript", ".js")
mimetypes.add_type("font/ttf", ".ttf")


def inside(root, rel):
    path = os.path.realpath(os.path.join(root, rel.lstrip("/")))
    root = os.path.realpath(root)
    return path if path == root or path.startswith(root + os.sep) else None


class Handler(BaseHTTPRequestHandler):
    doc_dir = ""
    protocol_version = "HTTP/1.1"

    @property
    def index(self):
        return os.path.join(self.doc_dir, "index.html")

    def version(self):
        st = os.stat(self.index)
        return f"{st.st_mtime_ns}-{st.st_size}"

    def send(self, status, body, ctype, headers=()):
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        for k, v in headers:
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def send_json(self, obj, status=200):
        self.send(status, json.dumps(obj).encode(), "application/json")

    def send_file(self, root, rel):
        path = inside(root, rel)
        if ".." in rel.split("/") or not path or not os.path.isfile(path):
            return self.send_json({"ok": False, "error": "not found"}, 404)
        ctype = mimetypes.guess_type(path)[0] or "application/octet-stream"
        if ctype.startswith("text/") or ctype == "application/javascript":
            ctype += "; charset=utf-8"
        with open(path, "rb") as f:
            self.send(200, f.read(), ctype)

    def do_GET(self):
        path = unquote(urlsplit(self.path).path)
        if path == "/":
            return self.send_file(EDITOR_DIR, "index.html")
        if path.startswith("/editor/"):
            return self.send_file(EDITOR_DIR, path[len("/editor/"):])
        if path.startswith("/doc/"):
            return self.send_file(self.doc_dir, path[len("/doc/"):])
        if path == "/api/doc":
            v = self.version()
            with open(self.index, "rb") as f:
                return self.send(200, f.read(), "text/html; charset=utf-8", [("X-Doc-Version", v)])
        if path == "/api/version":
            return self.send_json({"version": self.version()})
        self.send_json({"ok": False, "error": "not found"}, 404)

    def body(self):
        return self.rfile.read(int(self.headers.get("Content-Length") or 0))

    def do_PUT(self):
        if urlsplit(self.path).path != "/api/doc":
            return self.send_json({"ok": False, "error": "not found"}, 404)
        data = self.body()
        fd, tmp = tempfile.mkstemp(dir=self.doc_dir, prefix=".index.", suffix=".tmp")
        with os.fdopen(fd, "wb") as f:
            f.write(data)
        os.replace(tmp, self.index)
        self.send_json({"ok": True, "version": self.version()})

    def do_POST(self):
        if urlsplit(self.path).path != "/api/export":
            return self.send_json({"ok": False, "error": "not found"}, 404)
        raw = self.body()
        opts = json.loads(raw) if raw.strip() else {}
        scale, fmt = opts.get("scale", 2), opts.get("format", "png")
        with open(self.index, encoding="utf-8") as f:
            html = f.read()
        size = re.search(r"#canvas\s*\{[^}]*?width:\s*([\d.]+)px[^}]*?height:\s*([\d.]+)px", html)
        w, h = (float(size.group(1)), float(size.group(2))) if size else (0, 0)
        name = os.path.basename(self.doc_dir).rsplit(".", 1)[0]
        self.send_json({
            "ok": True,
            "output": os.path.join(self.doc_dir, "export", f"{name}.{fmt}"),
            "width": int(w * scale),
            "height": int(h * scale),
            "format": fmt,
            "mock": True,
        })

    def log_message(self, fmt, *args):
        if "/api/version" not in (args[0] if args else ""):
            sys.stderr.write("%s\n" % (fmt % args))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("doc")
    ap.add_argument("--port", type=int, default=0)
    args = ap.parse_args()
    doc = os.path.abspath(args.doc)
    if os.path.isfile(doc):
        doc = os.path.dirname(doc)
    if not os.path.isfile(os.path.join(doc, "index.html")):
        sys.exit(f"no index.html in {doc}")
    Handler.doc_dir = doc
    server = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    print(json.dumps({"ok": True, "url": f"http://127.0.0.1:{server.server_address[1]}/", "doc": doc}), flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
