"""Run the real loopback listener for the Chrome test with disposable game data."""
import json
from pathlib import Path
import sys
import threading
from unittest.mock import patch
import urllib.request

import tests  # Makes the companion's script-local modules importable.
import pair_page


def main(root, cloud, bridge):
    settings = root / 'settings.json'
    game = root / '_forever_'
    saved = game / 'WTF/Account/FixtureAccount/SavedVariables'
    saved.mkdir(parents=True)
    player = json.dumps({'name': 'Fixturehunter', 'realm': 'FixtureGroup', 'level': 60, 'class': 'HUNTER'})
    (saved / 'ForeverLink.lua').write_text(
        'ForeverLinkDB = { last = { player = { t = 100, body = %s } } }' % json.dumps(player))
    settings.write_text(json.dumps({'wow_dir': str(game), 'mode': 'cloud', 'cloud_origin': cloud,
                                    'account_pending': 'first'}))

    build = urllib.request.build_opener

    def build_fixture_opener(*handlers):
        opener = build(*handlers)
        open_request = opener.open

        def forward(request, **kwargs):
            if not request.full_url.startswith(cloud + '/'):
                raise ValueError('The browser fixture only allows local Cloud requests.')
            local = urllib.request.Request(bridge + request.selector, data=request.data,
                                           headers=dict(request.header_items()), method=request.get_method())
            return open_request(local, **kwargs)

        opener.open = forward
        return opener

    with patch('urllib.request.build_opener', side_effect=build_fixture_opener), \
            pair_page.PairingServer(settings, 0) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        print(server.port, flush=True)
        try:
            sys.stdin.read()
        finally:
            server.shutdown()


if __name__ == '__main__':
    main(Path(sys.argv[1]), sys.argv[2], sys.argv[3])
