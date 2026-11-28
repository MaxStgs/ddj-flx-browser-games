#!/usr/bin/env python3
"""Serve both game modes from the project's dist directory."""

import argparse
import errno
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


class GameHandler(SimpleHTTPRequestHandler):
    extensions_map = {
        **SimpleHTTPRequestHandler.extensions_map,
        ".mjs": "text/javascript",
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8000,
                        help="local port (default: 8000, use 0 for a free port)")
    args = parser.parse_args()
    if not 0 <= args.port <= 65535:
        parser.error("--port must be between 0 and 65535")

    game_dir = Path(__file__).resolve().parent / "dist"
    for page in ("index.html", "combat.html"):
        if not (game_dir / page).is_file():
            parser.exit(1, f"Game file missing: {game_dir / page}\n")

    handler = partial(GameHandler, directory=str(game_dir))
    try:
        server = ThreadingHTTPServer(("127.0.0.1", args.port), handler)
    except OSError as error:
        hint = " Try --port 0." if error.errno == errno.EADDRINUSE else ""
        parser.exit(1, f"Could not start local server: {error}.{hint}\n")

    with server:
        url = f"http://127.0.0.1:{server.server_port}"
        print(f"Docking: {url}/\nGranit:  {url}/combat.html", flush=True)
        print("Press Ctrl+C to stop.", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
