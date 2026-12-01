"""Static server for the built app (dist/).

Sends the COOP/COEP headers that make the page cross-origin isolated, which the threaded Pikafish WASM build needs. Serves dist/ both at / and under /xiangqi-coach/, the GitHub Pages base path, so either URL can be tested.
Usage: python3 app/serve.py [port]   (default port 8772)
"""

import functools
import http.server
import pathlib
import sys

DIST_ROOT = pathlib.Path(__file__).resolve().parent.parent / "dist"
BASE_PATH = "/xiangqi-coach"


class IsolatedHandler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, ".webmanifest": "application/manifest+json", ".wasm": "application/wasm"}

    def translate_path(self, path):
        if path == BASE_PATH or path.startswith(BASE_PATH + "/"):
            path = path[len(BASE_PATH):] or "/"
        return super().translate_path(path)

    def end_headers(self):
        self.send_header("Cross-Origin-Opener-Policy", "same-origin")
        self.send_header("Cross-Origin-Embedder-Policy", "require-corp")
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8772
    if not (DIST_ROOT / "index.html").is_file():
        sys.exit(f"{DIST_ROOT}/index.html missing: run npm run build:app first")
    handler = functools.partial(IsolatedHandler, directory=str(DIST_ROOT))
    print(f"Serving {DIST_ROOT} at http://localhost:{port}/ and http://localhost:{port}{BASE_PATH}/", flush=True)
    http.server.ThreadingHTTPServer(("127.0.0.1", port), handler).serve_forever()
