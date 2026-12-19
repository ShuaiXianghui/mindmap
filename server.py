#!/usr/bin/env python3
"""mindmap server — serve the mind map app with optional auto-load data."""

import http.server
import os
import sys
import shutil
import socketserver

PORT = 8765
DIR = os.path.dirname(os.path.abspath(__file__))


class ReusableServer(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads = True


def main():
    auto_json = os.path.join(DIR, 'auto-load.json')
    auto_xmind = os.path.join(DIR, 'auto-load.xmind')
    for stale in (auto_json, auto_xmind):
        if os.path.exists(stale):
            os.remove(stale)

    # If a JSON or XMind file is provided, copy it as auto-load.json / auto-load.xmind
    if len(sys.argv) > 1:
        src = sys.argv[1]
        if not os.path.isfile(src):
            print(f'[mindmap] ERROR: file not found: {src}', file=sys.stderr)
            sys.exit(1)
        if src.lower().endswith('.xmind'):
            shutil.copy(src, auto_xmind)
            print(f'[mindmap] Data: {src} -> auto-load.xmind', flush=True)
        else:
            shutil.copy(src, auto_json)
            print(f'[mindmap] Data: {src} -> auto-load.json', flush=True)

    os.chdir(DIR)

    server = None
    port = PORT
    while port < PORT + 100:
        try:
            server = ReusableServer(('localhost', port), http.server.SimpleHTTPRequestHandler)
            break
        except OSError:
            port += 1

    if server is None:
        print(f'[mindmap] ERROR: no free port in {PORT}-{PORT + 99}', file=sys.stderr)
        sys.exit(1)

    url = f'http://localhost:{port}'
    # READY line is parsed by the mindmap CLI — keep this format stable
    print(f'[mindmap] READY {url}', flush=True)
    print(f'[mindmap] {url}', flush=True)

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print('\n[mindmap] Done.', flush=True)
    finally:
        server.server_close()


if __name__ == '__main__':
    main()
