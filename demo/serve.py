"""Static server for the engine demo.

Serves demo/ with the COOP/COEP headers that make the page cross-origin isolated, which the threaded Pikafish WASM build needs for SharedArrayBuffer.
Usage: python3 demo/serve.py [port]   (default port 8771)
"""

import functools
import http.server
import pathlib
import sys

DEMO_ROOT = pathlib.Path(__file__).resolve().parent


class IsolatedHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cross-Origin-Opener-Policy", "same-origin")
        self.send_header("Cross-Origin-Embedder-Policy", "require-corp")
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8771
    handler = functools.partial(IsolatedHandler, directory=str(DEMO_ROOT))
    print(f"Serving {DEMO_ROOT} at http://localhost:{port}/", flush=True)
    http.server.ThreadingHTTPServer(("127.0.0.1", port), handler).serve_forever()
