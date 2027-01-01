"""Show WinSparkle's window for the feed of tests/update-feed.mjs, set up as an installed helper does it."""
import ctypes
from http.server import BaseHTTPRequestHandler, HTTPServer
import json
from pathlib import Path
import sys
import threading
import time

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'companion'))
import updater

data = json.loads(Path(sys.argv[1]).read_text(encoding='utf-8-sig'))


class Feed(BaseHTTPRequestHandler):
    def do_GET(self):
        body = data['feed'].encode()
        self.send_response(200)
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)


class Local:
    """The same calls as updater.configure_windows makes, with the feed on this computer."""

    def __init__(self, api, url):
        self.api, self.url = api, url

    def __getattr__(self, name):
        if name == 'win_sparkle_set_appcast_url':
            return lambda url: self.api.win_sparkle_set_appcast_url(self.url)
        return getattr(self.api, name)


server = HTTPServer(('127.0.0.1', 0), Feed)
threading.Thread(target=server.serve_forever, daemon=True).start()
ctypes.windll.user32.SetProcessDPIAware()
updater.configure_windows(Local(ctypes.CDLL(sys.argv[2]), f'http://127.0.0.1:{server.server_port}/feed.xml'.encode()),
                          data['key'].encode(), '0.4.85')
time.sleep(60)
