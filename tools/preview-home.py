#!/usr/bin/env python3
"""Serve the real desktop renderer with synthetic records. Run python3 tools/preview-home.py.

--store shows the words of the Microsoft Store build and names that suit a public picture."""
import argparse
from pathlib import Path
import secrets
import sys
import tempfile
import time

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'companion'))
import home_page
import pair_page
import processes

STATES = ('healthy', 'closed', 'no_character', 'no_ai', 'helper_update', 'addon_update', 'stopped', 'offline', 'unknown',
          'single', 'two', 'ten', 'game', 'addon', 'restart', 'reader', 'legacy', 'both_updates')


def fixture(state):
    now = int(time.time() * 1000)
    catalog = home_page.load_catalog()
    jobs = ('HUNTER', 'MAGE', 'PRIEST', 'WARRIOR', 'DRUID', 'ROGUE', 'WARLOCK', 'SHAMAN', 'PALADIN', 'HUNTER')
    count = {'single': 1, 'two': 2, 'ten': 10}.get(state, 6)
    characters = [dict(name=f'Alt {chr(65 + i)}', level=(60, 13, 42, 60, 28, 19, 34, 42, 50, 60)[i],
                       job=job, synced_at=now - 120000 if i == 0 else None,
                       as_of=None if i == 0 else now - i * 3600000) for i, job in enumerate(jobs[:count])]
    received = {key: now - 120000 for group in catalog['groups'] for row in group['rows']
                if row['id'] != 'guildbank' for key in row['sections']}
    summary = dict(characters=characters, apps=[dict(name=name, connected_at=now - 86400000)
                                              for name in ('ChatGPT', 'Claude', 'Doubao')],
                   received=received, latest_helper='0.1.2', latest_addon='0.1.4', linked_computers=1,
                   readers=[dict(linked_at=now - 86400000, remove=True)])
    facts = dict(catalog=catalog, summary=summary, os='Windows', region='US', helper='0.1.2', addon='0.1.4',
                 installed={a['id']: i < 4 for i, a in enumerate(catalog['addons'])},
                 running=True, reads={'bags': now - 180000}, data_owner=characters[0]['name'])
    if state == 'closed':
        facts.update(running=False)
    elif state == 'no_character':
        facts.update(step='save', pending=True, reads={}, summary={})
    elif state == 'no_ai':
        summary.update(apps=[], readers=[], linked_computers=0)
    elif state == 'helper_update':
        facts.update(helper='0.1.1')
    elif state == 'addon_update':
        facts.update(addon='0.1.3')
    elif state == 'stopped':
        facts.update(stopped=True)
    elif state in ('offline', 'unknown'):
        facts.update(offline=state == 'offline', local=[{**summary['characters'][0], 'synced_at': None}], summary={})
    elif state in ('game', 'addon', 'restart'):
        facts.update(step=state, pending=True, reads={}, summary={})
    elif state == 'reader':
        summary.update(apps=[])
    elif state == 'legacy':
        summary.pop('readers')
    elif state == 'both_updates':
        facts.update(helper='0.1.1', addon='0.1.3')
    if state in STATES[:9]:
        assert home_page.status(facts) == state
    return facts


class Preview(pair_page.Handler):
    def do_GET(self):
        if not self.trusted_host() or not self.same_origin():
            return self.send(403)
        if self.path == '/states' or self.path == '/' and not self.session():
            links = ''.join(f'<li><a href="/show/{state}/{lang}">{state} · {lang}</a></li>'
                            for state in STATES for lang in ('en', 'zh'))
            return self.send(200, f'<!doctype html><meta charset="utf-8"><h1>Synthetic preview</h1><ul>{links}</ul>'.encode(),
                             {'Content-Type': 'text/html; charset=utf-8'})
        if self.path.startswith('/show/'):
            if self.path.count('/') != 3:
                return self.send(404)
            _, _, state, lang = self.path.split('/')
            if state not in STATES or lang not in ('en', 'zh'):
                return self.send(404)
            key = secrets.token_urlsafe(32)
            self.server.sessions[key] = dict(until=time.monotonic() + 600, csrf=secrets.token_urlsafe(24),
                                             home=fixture(state), looked=float('inf'), lang=lang, state=state)
            return self.send(303, headers={'Set-Cookie': f'{pair_page.COOKIE}={key}; HttpOnly; SameSite=Strict; Path=/',
                                           'Location': '/'})
        session = self.session()
        if not session:
            return self.expired()
        if self.path == '/?refresh':
            return self.send(303, headers={'Location': '/'})
        if self.path == '/pair':
            return self.pair(session)
        if self.path.startswith('/icons/') or self.path in ('/', '/kai.ttf', '/?lang=en', '/?lang=zh', '/pair?lang=en', '/pair?lang=zh'):
            return super().do_GET()
        return self.send(404)

    do_HEAD = do_GET

    def pair(self, session):
        nonce = secrets.token_urlsafe(16)
        page = pair_page.render(pair_page.TEXT[session['lang']], session.get('code'), None, nonce, True, csrf=session['csrf'])
        self.send(200, page.encode(), {'Content-Type': 'text/html; charset=utf-8',
                  'Content-Security-Policy': f"default-src 'none'; script-src 'nonce-{nonce}'; style-src 'unsafe-inline'; font-src 'self'; form-action 'self'"})

    def do_POST(self):
        if not self.trusted_host() or not self.same_origin(required=True) or not (session := self.session()):
            return self.send(403)
        fields = self.approval_form()
        if fields.get('csrf') != [session['csrf']]:
            return self.send(403)
        if self.path == '/disconnect' and fields.get('confirm') == ['yes']:
            session['home']['summary'].update(apps=[], readers=[], linked_computers=0)
            return self.send(303, headers={'Location': '/'})
        if self.path in ('/remove-reader', '/delete-account') and fields.get('confirm') == ['yes']:
            if self.path == '/remove-reader':
                session['home']['summary'].update(readers=[], linked_computers=0)
            else:
                session['home'] = {'deleted': True}
            return self.send(303, headers={'Location': '/'})
        if self.path in ('/code', '/new'):
            session['code'] = dict(code='PREVIEW', uses_left=1, expires_in=600)
            return self.send(303, headers={'Location': '/pair'})
        return self.send(404)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port', type=int, default=47616)
    parser.add_argument('--store', action='store_true')
    if parser.parse_args().store:
        processes.package_family = lambda: 'PREVIEW'
        plain = fixture

        def fixture(state):
            facts = plain(state)
            for row in facts['summary'].get('characters', ()):
                row['name'] = 'Demo' + row['job'].lower() if row['job'] != 'HUNTER' else 'Demohunter'
            facts['data_owner'] = 'Demohunter'
            return facts
    with tempfile.TemporaryDirectory() as folder, pair_page.PairingServer(
            Path(folder) / 'synthetic-settings.json', parser.parse_args().port) as server:
        server.RequestHandlerClass = Preview
        print(f'http://127.0.0.1:{server.port}/states', flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
