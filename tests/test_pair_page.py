"""ForeverLink Pairing: code reuse, the local page's host and origin checks, and the desktop shortcut."""
from base64 import b64encode
from concurrent.futures import ThreadPoolExecutor
from contextlib import redirect_stderr, redirect_stdout
from datetime import datetime, timedelta, timezone
import hashlib
from html import unescape
import http.client
import io
import json
import os
from pathlib import Path
import re
import socket
import tempfile
import threading
import time
from types import SimpleNamespace
import unittest
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.parse import urlencode, urlsplit
from urllib.request import build_opener

from cloud_client import cloud_command, pairing
from forever_config import account_scope, first_player, load_config
import pair_page
from tests.desktop_images import check_local_images

TOKEN = 'synthetic-upload-secret-'.ljust(64, 'x')
MINTED = {'pairing_code': 'ABCD2345', 'pairing_id': 'synthetic-pair01', 'expires_in': 1800, 'uses_left': 6,
          'active_connections': 0}
REQUEST_ID = 'S' * 22
HANDOFF = 'H' * 43
RECEIPT = 'R' * 43
CONNECT_START = '/connect/start'


class FakeConnectCloud:
    origin = 'https://cloud.fixture.example'

    def __init__(self):
        self.calls = []
        self.expired = False
        self.clock_offset = timedelta()
        self.upload_status = 204
        self.upload_ready = threading.Event()
        self.upload_release = threading.Event()
        self.upload_release.set()
        self.enrollments = 0
        self.enrollment_token = TOKEN + '1'
        self.renewed_token = None
        self.provider = 'ChatGPT'

    def opener(self, *handlers):
        real = build_opener(*handlers)
        real_open = real.open

        def open_request(request, **kwargs):
            url = getattr(request, 'full_url', request)
            if url.startswith(self.origin + '/'):
                return self.respond(request)
            return real_open(request, **kwargs)

        # The launcher challenge still goes to the real loopback listener.
        real.open = open_request
        return real

    def respond(self, request):
        method, path = request.get_method(), request.selector
        token = request.get_header('Authorization')
        body = json.loads(request.data) if request.data else None
        self.calls.append((method, path, token, body))
        if path == '/v1/accounts' and method == 'POST':
            self.enrollments += 1
            status, result = 201, {'upload_token': self.enrollment_token, 'live_interval_seconds': 60}
        elif path == '/v1/connect/request' and method == 'POST':
            if not body or body.get('handoff') != HANDOFF:
                raise AssertionError('Missing handoff in metadata POST')
            if self.expired:
                raise HTTPError(request.full_url, 404, 'fixture expired', {}, None)
            now = datetime.now(timezone.utc) + self.clock_offset
            status, result = 200, {'provider_name': self.provider,
                                  'created_at': now.isoformat(timespec='milliseconds').replace('+00:00', 'Z'),
                                  'expires_at': (now + timedelta(minutes=10)).isoformat(timespec='milliseconds').replace('+00:00', 'Z')}
        elif path == '/snapshot' and method == 'PUT':
            self.upload_ready.set()
            if not self.upload_release.wait(timeout=5):
                raise TimeoutError
            status, result = self.upload_status, None
        elif path == '/v1/connect/approve' and method == 'POST':
            status, result = 200, {'receipt': RECEIPT}
        else:
            raise AssertionError(f'Unexpected synthetic Cloud request {method} {path}')
        response = io.BytesIO(json.dumps(result).encode())
        response.status = status
        response.headers = {}
        if path == '/snapshot' and self.renewed_token:
            if request.get_header('X-foreverlink-key-renewal') != '1':
                raise AssertionError('Missing snapshot renewal opt-in')
            response.headers['X-ForeverLink-Upload-Token'] = self.renewed_token
        return response


def status(pairing_id='synthetic-pair01', uses=4, expires=1500, connections=2):
    return {'pairing_id': pairing_id, 'uses_left': uses, 'expires_in': expires, 'active_connections': connections}


class Settings(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.settings = self.root / 'synthetic-settings.json'
        self.settings.write_text(json.dumps({'mode': 'cloud', 'cloud_token': TOKEN}))


class PageStartTests(Settings):
    def test_opens_without_a_name_lookup(self):
        """A router that never answers a reverse lookup held the page back for 22 seconds on a Mac."""
        with patch('socket.getfqdn', side_effect=AssertionError('name lookup')), \
                pair_page.PairingServer(self.settings, 0) as server:
            self.assertEqual(server.port, server.server_address[1])


class PairingReuseTests(Settings):
    def test_current_code_is_reused_while_cloud_still_accepts_it(self):
        with patch('cloud_client.cloud_request', side_effect=[MINTED, status()]) as remote:
            first = pairing(self.settings)
            second = pairing(self.settings)
        self.assertEqual([call.args[1:3] for call in remote.call_args_list],
                         [('/v1/pairing', 'POST'), ('/v1/pairing', 'GET')])
        self.assertEqual(first['code'], 'ABCD2345')
        self.assertEqual((second['code'], second['uses_left'], second['active_connections']), ('ABCD2345', 4, 2))
        saved = json.loads(self.settings.read_text(encoding='utf-8'))['cloud_pairing']
        self.assertEqual(saved['id'], 'synthetic-pair01')

    def test_spent_replaced_or_expired_codes_are_not_shown(self):
        with patch('cloud_client.cloud_request', return_value=MINTED):
            pairing(self.settings)
        for reply in (status(uses=0), status(pairing_id=None, uses=0, expires=0), status(pairing_id='synthetic-pair02')):
            with patch('cloud_client.cloud_request', return_value=reply):
                self.assertIsNone(pairing(self.settings, mint=False))
        data = json.loads(self.settings.read_text(encoding='utf-8'))
        data['cloud_pairing']['expires_at'] = int(time.time()) + 10
        self.settings.write_text(json.dumps(data))
        with patch('cloud_client.cloud_request', side_effect=AssertionError('no request for an expired code')):
            self.assertIsNone(pairing(self.settings, mint=False))

    def test_new_code_skips_the_saved_one_and_cli_pair_reuses(self):
        replacement = {**MINTED, 'pairing_code': 'EFGH6789', 'pairing_id': 'synthetic-pair02'}
        output = io.StringIO()
        with patch('cloud_client.cloud_request', side_effect=[MINTED, replacement, status('synthetic-pair02')]) as remote, \
                redirect_stdout(output):
            pairing(self.settings)
            self.assertEqual(pairing(self.settings, fresh=True)['code'], 'EFGH6789')
            self.assertEqual(cloud_command(self.settings, 'pair'), 0)
        self.assertEqual([call.args[2] for call in remote.call_args_list], ['POST', 'POST', 'GET'])
        self.assertIn('Pairing code: EFGH6789', output.getvalue())
        self.assertIn('It connects 4 more app(s)', output.getvalue())
        self.assertNotIn(TOKEN, output.getvalue())

    def test_older_cloud_without_status_route_still_pairs(self):
        older = {'pairing_code': 'EFGH6789', 'expires_in': 600, 'active_connections': 1}
        with patch('cloud_client.cloud_request', return_value=MINTED):
            pairing(self.settings)
        missing = HTTPError('https://cloud.invalid', 404, 'synthetic', {}, None)
        output = io.StringIO()
        with patch('cloud_client.cloud_request', side_effect=[missing, older, missing, older]) as remote, \
                redirect_stdout(output):
            self.assertEqual(pairing(self.settings)['code'], 'EFGH6789')
            self.assertEqual(cloud_command(self.settings, 'register'), 0)
        self.assertEqual([call.args[2] for call in remote.call_args_list], ['GET', 'POST', 'GET', 'POST'])
        self.assertNotIn('cloud_pairing', json.loads(self.settings.read_text(encoding='utf-8')))
        self.assertIn('It connects 1 more app(s)', output.getvalue())

    def test_local_settings_cannot_pair(self):
        self.settings.write_text(json.dumps({'mode': 'local'}))
        with self.assertRaisesRegex(ValueError, 'setup'):
            pairing(self.settings)

    def test_deletion_forgets_the_saved_code(self):
        with patch('cloud_client.cloud_request', side_effect=[MINTED, None]):
            pairing(self.settings)
            with redirect_stdout(io.StringIO()):
                self.assertEqual(cloud_command(self.settings, 'delete'), 0)
        self.assertNotIn('cloud_pairing', json.loads(self.settings.read_text(encoding='utf-8')))


class PairingPageTests(Settings):
    def setUp(self):
        super().setUp()
        self.server = pair_page.PairingServer(self.settings, 0)
        self.port = self.server.server_address[1]
        self.server.origins = {f'http://127.0.0.1:{self.port}', f'http://localhost:{self.port}'}
        self.server.hosts = {f'127.0.0.1:{self.port}', f'localhost:{self.port}'}
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.server.shutdown)

    def test_setup_window_can_hand_over_to_the_home_page(self):
        """Setup is served from another port, so the browser marks its link same-site. Only the ticket may arrive that way."""
        same_site = {'Sec-Fetch-Site': 'same-site', 'Sec-Fetch-Dest': 'document'}
        ticket = '/?' + urlsplit(pair_page.launch_url(self.settings, self.port)).query
        self.assertEqual(self.call('GET', ticket, {'Sec-Fetch-Site': 'cross-site'})[0].status, 403)
        response, page = self.call('GET', ticket, same_site)
        # A redirect would keep the mark of the first link. The page itself moves on, which counts as its own link.
        self.assertEqual(response.status, 200)
        self.assertIn('<meta http-equiv="refresh" content="0;url=/">', page)
        self.assertEqual(self.call('GET', ticket, same_site)[0].status, 403)
        self.cookie = response.getheader('Set-Cookie').split(';', 1)[0]
        self.assertEqual(self.call('GET', '/', same_site)[0].status, 403)
        self.assertEqual(self.call('GET', '/', {'Sec-Fetch-Site': 'same-origin'})[0].status, 200)

    def restart(self):
        """The helper ends and another one, perhaps of a newer version, takes its port. The browser keeps its cookies."""
        response, _ = self.call('POST', '/alive', {'Origin': f'http://127.0.0.1:{self.port}'})
        self.assertEqual(response.status, 200)
        note = response.getheader('Set-Cookie')
        self.assertIn('HttpOnly', note)
        self.assertIn('SameSite=Strict', note)
        self.cookie = self.cookie.split(';')[0] + '; ' + note.split(';', 1)[0]
        self.stop_helper()
        self.server = pair_page.PairingServer(self.settings, self.port)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.server.shutdown)

    def stop_helper(self):
        self.server.shutdown()
        self.server.server_close()

    def alive(self, **headers):
        response, body = self.call('POST', '/alive', {'Origin': f'http://127.0.0.1:{self.port}', **headers})
        return json.loads(body) if response.status == 200 else response.status

    def test_an_open_page_goes_on_after_an_update_or_a_restart(self):
        summary = self.home_fixture()
        self.authorize()
        with patch('cloud_client.cloud_request', return_value=summary):
            old = self.call('GET', '/')[1]
            limit = list(self.server.sessions.values())[0]['limit']
            self.assertFalse(self.alive()['resumed'])
            for version in ('9.9.8', '9.9.9'):  # An update, then a restart of the same version.
                with patch.object(pair_page.home_page, 'COMPANION_VERSION', version):
                    self.restart()
                    self.assertEqual(self.alive(Origin='http://evil.example'), 403)
                    self.assertEqual(self.alive(**{'Sec-Fetch-Site': 'cross-site'}), 403)
                    self.assertEqual(self.call('GET', '/', {'Sec-Fetch-Site': 'cross-site'})[0].status, 403)
                    self.assertEqual(self.server.sessions, {}, 'another site started nothing')
                    answer = self.alive()
                    self.assertTrue(answer['resumed'])  # The page reads itself again.
                    self.assertLessEqual(answer['left'], pair_page.SESSION_TTL)
                    session, = self.server.sessions.values()
                    self.assertLess(abs(session['limit'] - limit), 5, 'a restart gives no more time')
                    self.assertNotIn(session['csrf'], old)
                    page = self.call('GET', '/')[1]
                    self.assertIn('FixtureMage', page)
                    self.assertIn(version, page)
                    self.assertFalse(self.alive()['resumed'])

    def test_a_restart_opens_nothing_that_had_ended(self):
        self.home_fixture()
        self.authorize()
        self.restart()
        good = self.cookie
        key, note = good.split('; ')
        for cookie in (key, note, key[:-1] + 'x; ' + note, key + '; ' + note[:-1] + ('0' if note[-1] != '0' else '1'),
                       key + '; ForeverLinkResume=' + key.split('=')[1] + '.x.1.1.zz', 'ForeverLinkLocal=x; ForeverLinkResume=é'):
            self.cookie = cookie
            self.assertEqual(self.alive(), 403, cookie)
        self.cookie = good
        with patch.object(pair_page.time, 'time', return_value=time.time() + pair_page.SESSION_TTL + 5):
            self.assertEqual(self.alive(), 403, 'the page would have ended by now')
        settings = self.settings.read_text()
        self.settings.write_text(json.dumps({**json.loads(settings), 'cloud_token': TOKEN[:-1] + 'y'}))
        self.assertEqual(self.alive(), 403, 'another account')
        self.settings.write_text(settings)
        self.assertEqual(self.alive()['left'] > 0, True)
        session, = self.server.sessions.values()
        self.cookie = good.split('; ')[0] + '; ' + self.call('POST', '/alive', {'Origin': f'http://127.0.0.1:{self.port}'})[0].getheader(
            'Set-Cookie').split(';')[0]
        session['until'] = 0
        self.assertEqual(self.alive(), 403, 'this helper ended the page itself')
        self.server.sessions.clear()
        self.assertEqual(self.alive(), 403)

    def test_a_page_without_its_program_says_why_and_has_a_button(self):
        self.home_fixture()
        self.authorize()
        collect = pair_page.home_page.collect
        for language, texts in (('en', ('ForeverLink is not running.', 'install it again if the icon is gone', 'This page has expired.', '"Close"', '"Try again"')),
                                ('zh', ('ForeverLink 没有运行。', '找不到图标就重新安装', '页面已过期。', '"关闭"', '"重试"'))):
            self.call('GET', '/?lang=' + language)
            with patch.object(pair_page.home_page, 'collect', lambda path: {**collect(path), 'os': 'Windows'}), \
                    patch('cloud_client.cloud_request', return_value={}):
                self.call('GET', '/?refresh')
                page = self.call('GET', '/')[1]
            for text in texts:
                self.assertIn(text, page)
        self.stop_helper()
        with self.assertRaises(OSError):
            self.alive()

    def test_open_home_page_keeps_its_session_up_to_a_limit(self):
        self.home_fixture()
        self.authorize()
        origin = {'Origin': f'http://127.0.0.1:{self.port}'}
        session = list(self.server.sessions.values())[-1]
        self.assertEqual(self.call('POST', '/alive', {'Origin': 'http://evil.example'})[0].status, 403)
        session['until'] = time.monotonic() + 5
        response, body = self.call('POST', '/alive', origin)
        self.assertEqual(response.status, 200)
        self.assertGreater(json.loads(body)['left'], 590)
        session['until'], session['limit'] = time.monotonic() + 5, time.monotonic() + 30
        self.assertLessEqual(json.loads(self.call('POST', '/alive', origin)[1])['left'], 30)
        session['until'] = time.monotonic() - 1
        self.assertNotEqual(self.call('POST', '/alive', origin)[0].status, 200)
        self.assertLess(session['until'], time.monotonic())

    def windows_home(self):
        """The home page as the Windows app serves it, and the addresses it links to."""
        summary = self.home_fixture()
        self.authorize()
        collect = pair_page.home_page.collect
        with patch.object(pair_page.home_page, 'collect', lambda path: {**collect(path), 'os': 'Windows'}), \
                patch('cloud_client.cloud_request', return_value=summary):
            return self.call('GET', '/')[1]

    def open_link(self, url, headers=None, csrf=None):
        session = list(self.server.sessions.values())[-1]
        body = urlencode({'csrf': session['csrf'] if csrf is None else csrf, 'url': url}).encode()
        return self.call('POST', '/open', {'Origin': f'http://127.0.0.1:{self.port}', **(headers or {})}, body=body)[0].status

    def test_windows_home_opens_its_own_links_in_the_default_browser(self):
        page = self.windows_home()
        self.assertIn('display-mode: standalone', page)
        links = {unescape(url) for url in re.findall(r'href="(https:[^"]*)"', page)}
        self.assertIn('https://github.com/hubeiqiao/foreverlink', links)
        self.assertTrue(any('/guide#app-' in url for url in links))
        for url in links:
            with patch.object(pair_page.webbrowser, 'open', return_value=True) as browser:
                self.assertEqual(self.open_link(url), 204, url)
            browser.assert_called_once_with(url)
        with patch.object(pair_page.webbrowser, 'open', return_value=False):
            self.assertEqual(self.open_link(url), 502)  # The page then opens the link itself.

    def test_windows_home_opens_nothing_it_does_not_link_to(self):
        self.windows_home()
        known = 'https://github.com/hubeiqiao/foreverlink'
        with patch.object(pair_page.webbrowser, 'open') as browser:
            for url in ('https://evil.example/', known + '/', known + '?x', known.upper(), 'http' + known[5:], ' ' + known, '',
                        'file:///C:/Windows/System32/calc.exe', 'mailto:support@wowforeverlink.com', '/pair'):
                self.assertEqual(self.open_link(url), 403, url)
            own = f'http://127.0.0.1:{self.port}'
            for headers in ({'Origin': 'https://evil.example'}, {'Origin': 'null'}, {'Sec-Fetch-Site': 'cross-site'}):
                self.assertEqual(self.open_link(known, headers), 403, headers)
            self.assertEqual(self.open_link(known, csrf='wrong'), 403)
            session = list(self.server.sessions.values())[-1]
            twice = urlencode([('csrf', session['csrf']), ('url', known), ('url', known)]).encode()
            self.assertEqual(self.call('POST', '/open', {'Origin': own}, body=twice)[0].status, 403)
            self.assertEqual(self.call('POST', '/open', body=twice)[0].status, 403)
            self.assertEqual(self.call('POST', '/open', {'Origin': own}, host='evil.example', body=twice)[0].status, 403)
            self.assertEqual(self.call('GET', '/open')[0].status, 404)
            self.cookie = ''
            self.assertEqual(self.open_link(known), 403)
        browser.assert_not_called()

    def test_other_systems_leave_links_to_the_browser(self):
        summary = self.home_fixture()
        self.authorize()
        collect = pair_page.home_page.collect
        with patch.object(pair_page.home_page, 'collect', lambda path: {**collect(path), 'os': 'macOS'}), \
                patch('cloud_client.cloud_request', return_value=summary), patch.object(pair_page.webbrowser, 'open') as browser:
            self.assertNotIn('display-mode', self.call('GET', '/')[1])
            self.assertEqual(self.open_link('https://github.com/hubeiqiao/foreverlink'), 403)
        browser.assert_not_called()

    def test_open_home_page_follows_the_game(self):
        summary = self.home_fixture()
        self.authorize()
        origin = {'Origin': f'http://127.0.0.1:{self.port}'}
        state = load_config(self.settings).state_dir / 'live-state.json'
        live = json.loads(state.read_text())

        def running(value):
            live['heartbeat'] = {'at': time.time(), 'gameRunning': value}
            state.write_text(json.dumps(live))
        with patch('cloud_client.cloud_request', return_value=summary) as remote:
            running(False)
            page = self.call('GET', '/')[1]
            moment = json.loads(re.search(r'const moment = ("[^"]*")', page)[1])
            self.assertEqual(json.loads(self.call('POST', '/alive', origin)[1])['now'], moment)
            self.assertIn('closed', page)
            running(True)
            self.assertNotEqual(json.loads(self.call('POST', '/alive', origin)[1])['now'], moment)
            # A refused save, and the one that Cloud takes after it, show within seconds.
            before = json.loads(self.call('POST', '/alive', origin)[1])['now']
            from sync import cloud_files, cloud_target
            config = load_config(self.settings)
            pause = cloud_files(config.state_dir, cloud_target(config.origin, TOKEN))['pause']
            marker = pause.with_name(f'{pause.name}.snapshot.json')
            marker.write_text(json.dumps({'error': 'outdated_upload'}))
            self.assertNotEqual(json.loads(self.call('POST', '/alive', origin)[1])['now'], before)
            marker.unlink()
            self.assertEqual(json.loads(self.call('POST', '/alive', origin)[1])['now'], before)
            self.assertEqual(remote.call_count, 1, 'looking at the game asks nothing of the cloud')
            # The browser's own refresh button reads again, not only the link of the page.
            list(self.server.sessions.values())[-1]['looked'] -= 10
            self.assertNotEqual(json.loads(re.search(r'const moment = ("[^"]*")', self.call('GET', '/')[1])[1]), moment)
            self.assertEqual(remote.call_count, 2)

    def test_namesakes_show_their_surnames_and_appear_once(self):
        now = time.time() * 1000
        facts = {**pair_page.home_page.collect(self.settings), 'os': 'Windows', 'reads': {}, 'installed': {}, 'local': [
            {'name': 'Oak', 'surname': surname, 'level': level, 'job': job} for surname, level, job in (
                ('Ash', 14, 'PALADIN'), ('Elm', 60, 'HUNTER'), ('Fir', 13, 'MAGE'), (None, None, None))]
            + [{'name': 'Pine', 'surname': 'Yew', 'level': 5, 'job': 'MAGE'}],
            'summary': {'apps': [], 'readers': [], 'characters': [{'name': 'Oak', 'level': level, 'job': job, 'synced_at': now}
                                                                 for level, job in ((60, 'HUNTER'), (13, 'MAGE'), (14, 'PALADIN'))]}}
        page = pair_page.home_page.render(facts, False, 'n', 'c', 60)
        names = re.findall(r'<span><b class="[^"]*">([^<]*)</b><small>([^<]*)</small>', page)
        self.assertEqual(names, [('Oak Elm', 'Level 60 Hunter'), ('Oak Fir', 'Level 13 Mage'), ('Oak Ash', 'Level 14 Paladin'),
                                 ('Oak', ''), ('Pine', 'Level 5 Mage')])

    def test_closed_game_still_shows_the_last_sync(self):
        synced = (time.time() - 3 * 3600) * 1000
        facts = {**pair_page.home_page.collect(self.settings), 'os': 'Windows', 'reads': {}, 'installed': {}, 'local': [], 'running': False,
                 'ready': False, 'disconnected': False, 'offline': False, 'summary': {'apps': [{'name': 'ChatGPT'}], 'characters': [
                     {'name': 'Oak', 'level': 60, 'job': 'HUNTER', 'synced_at': synced}]}}
        for key in ('step', 'ready', 'stopped'):
            facts.pop(key, None)
        for zh, when in ((False, 'Uploaded · 3 h'), (True, '已上传 · 3 ')):
            page = pair_page.home_page.render(facts, zh, 'n', 'c', 60)
            self.assertEqual(re.search(r'data-status="(\w+)"', page)[1], 'closed')
            self.assertIn('<h1 role="status"></h1></div>', page)  # The script puts that time there. Nothing else is said.
            self.assertTrue(re.search(r'class="who" data-when="([^"]*)"', page)[1].startswith(when))

    def test_a_dungeon_is_asked_for_only_where_it_would_help(self):
        def combat(installed, names=('Oak',), received=None):
            facts = {**pair_page.home_page.collect(self.settings), 'os': 'Windows', 'reads': {}, 'local': [], 'incomplete': False, 'installed': installed,
                     'summary': {'apps': [], 'characters': [{'name': name, 'level': 60, 'job': 'HUNTER'} for name in names], 'received': received or {}}}
            page = pair_page.home_page.render(facts, False, 'n', 'c', 60)
            return re.search(r'data-row="runs".*?</small>', page, re.S)[0], re.search(r'data-row="dungeons".*?</small>', page, re.S)[0]
        both = {'NovaInstanceTracker': True, 'DungeonsForever': True}
        self.assertTrue(all('Finish a dungeon run.' in row for row in combat(both)))
        self.assertIn('Needs', combat({**both, 'NovaInstanceTracker': False})[0])
        self.assertTrue(all('Not received yet' in row for row in combat(both, ('Oak', 'Oak'))))
        self.assertIn('Uploaded', combat(both, received={'nit': time.time() * 1000})[0])

    def test_mac_home_page_opens_the_removal_window(self):
        self.home_fixture()
        self.authorize()
        origin = {'Origin': f'http://127.0.0.1:{self.port}'}
        app = self.root / 'ForeverLink.app'
        with patch.object(pair_page.launch_agent, 'mac_app', return_value=app), \
                patch.object(pair_page.home_page.sys, 'platform', 'darwin'), patch.object(pair_page.processes, 'run') as run:
            session = list(self.server.sessions.values())[-1]
            self.assertEqual(self.call('POST', '/uninstall', origin, body=b'csrf=' + session['csrf'].encode())[0].status, 403)
            (app / 'Contents/MacOS').mkdir(parents=True)
            (app / 'Contents/MacOS/ForeverLink').touch()
            self.assertEqual(self.call('POST', '/uninstall', origin, body=b'csrf=wrong')[0].status, 403)
            run.assert_not_called()
            self.assertEqual(self.call('POST', '/uninstall', origin, body=b'csrf=' + session['csrf'].encode())[0].status, 303)
            self.assertEqual(run.call_args.args[0], ['/usr/bin/open', '-n', str(app), '--args', '--remove'])
            self.assertEqual(run.call_args.kwargs['env']['PYINSTALLER_RESET_ENVIRONMENT'], '1')

    def authorize(self):
        url = urlsplit(pair_page.launch_url(self.settings, self.port))
        target = '/?' + url.query
        response, _ = self.call('GET', target)
        self.assertEqual(response.status, 303)
        cookie = response.getheader('Set-Cookie')
        self.assertIn('HttpOnly', cookie)
        self.assertIn('SameSite=Strict', cookie)
        self.assertEqual(self.call('GET', target)[0].status, 403)
        self.cookie = cookie.split(';', 1)[0]

    def call(self, method, path, headers=None, host=None, body=b'', raw=False):
        connection = http.client.HTTPConnection('127.0.0.1', self.port, timeout=5)
        self.addCleanup(connection.close)
        connection.putrequest(method, path, skip_host=True)
        connection.putheader('Host', host or f'127.0.0.1:{self.port}')
        cookies = [getattr(self, 'cookie', None)]
        if path.startswith('/connect/') or path == '/connect':
            cookies.append(getattr(self, 'connect_cookie', None))
        session = {'Cookie': '; '.join(filter(None, cookies))}
        for key, value in {**session, **(headers or {})}.items():
            connection.putheader(key, value)
        connection.putheader('Content-Length', str(len(body)))
        connection.endheaders(body)
        response = connection.getresponse()
        page = response.read()
        return response, page if raw else page.decode()

    def test_a_refused_request_still_gets_its_answer(self):
        for _ in range(5):
            with socket.create_connection(('127.0.0.1', self.port), timeout=5) as client:
                client.sendall(f'POST /code HTTP/1.1\r\nHost: 127.0.0.1:{self.port}\r\nOrigin: http://evil.example\r\n'
                               'Content-Length: 6000\r\n\r\n'.encode())
                time.sleep(0.05)  # the refusal is written before the body arrives
                client.sendall(b'a' * 3000)
                time.sleep(0.05)
                client.sendall(b'a' * 3000)
                self.assertIn(b' 403 ', client.recv(4096))

    def press(self, path='/code', headers=None):
        own = {'Origin': f'http://127.0.0.1:{self.port}', 'Sec-Fetch-Site': 'same-origin'}
        session = self.server.sessions.get(getattr(self, 'cookie', '').partition('=')[2], {})
        return self.call('POST', path, {**own, **(headers or {})}, body=urlencode({'csrf': session.get('csrf', '')}).encode())

    def prepare_approval(self, *, shortcut=True):
        game = self.root / '_forever_'
        (game / 'Interface/AddOns').mkdir(parents=True)
        self.settings.write_text(json.dumps({'wow_dir': str(game), 'mode': 'cloud',
            'cloud_origin': 'https://cloud.fixture.example', 'account_pending': 'first'}))
        if shortcut:
            self.authorize()
        return game

    def save_player(self, game, folder, name, level, job, at=100):
        saved = game / 'WTF/Account' / folder / 'SavedVariables'
        saved.mkdir(parents=True, exist_ok=True)
        player = json.dumps({'name': name, 'realm': 'FixtureGroup', 'level': level, 'class': job})
        (saved / 'ForeverLink.lua').write_text(
            'ForeverLinkDB = { last = { player = { t = %s, body = %s } } }' % (at, json.dumps(player)))

    def install_addon(self, game):
        folder = game / 'Interface/AddOns/ForeverLink'
        folder.mkdir()
        (folder / 'ForeverLink.toc').write_text('## Version: 0.0.0')
        os.utime(folder, (1000, 1000))

    def approval_body(self, page, account, action='open'):
        ticket = re.search(r'name="preview" value="([^"]+)"', page)[1]
        return urlencode({'preview': ticket, 'account': account, 'action': action}).encode()

    def connect_fixture(self):
        fake = FakeConnectCloud()
        opener = patch('urllib.request.build_opener', side_effect=fake.opener)
        opener.start()
        self.addCleanup(opener.stop)
        return fake

    def connect_body(self, page, index=0):
        tickets = re.findall(r'name="preview" value="([\w-]{32})"', page)
        return urlencode({'preview': tickets[index]}).encode()

    def open_connect(self, path='/?connect'):
        response, page = self.call('GET', path, {'Sec-Fetch-Site': 'cross-site', 'Sec-Fetch-Dest': 'document'})
        self.assertEqual(response.status, 200)
        self.connect_cookie = response.getheader('Set-Cookie').split(';', 1)[0]
        self.connect_csrf = re.search(r"csrf: '([\w-]{32})'", page)[1]
        return response, page

    def start_body(self, request=REQUEST_ID, handoff=HANDOFF):
        return urlencode({'request': request, 'handoff': handoff, 'csrf': self.connect_csrf}).encode()

    def start_connect(self, request=REQUEST_ID, handoff=HANDOFF):
        self.open_connect()
        response, _ = self.connect_post(self.start_body(request, handoff), path=CONNECT_START)
        self.assertEqual(response.status, 201)
        path = response.getheader('Location')
        self.assertRegex(path, r'^/connect/review\?view=[\w-]{32}$')
        self.assertNotIn(request, path)
        self.assertNotIn(handoff, path)
        return path

    def connect_post(self, body, *, path=None, headers=None, host=None):
        own = {'Origin': f'http://127.0.0.1:{self.port}', 'Content-Type': 'application/x-www-form-urlencoded'}
        return self.call('POST', path or self.connect_path, {**own, **(headers or {})}, host=host, body=body)

    def home_fixture(self):
        pair_page.home_page.LAST.clear()
        pair_page.home_page.FAILING.clear()
        game = self.prepare_approval()
        self.install_addon(game)
        (game / 'Interface/AddOns/FixtureBag').mkdir()
        self.save_player(game, 'FixtureA', 'FixtureMage', 40, 'MAGE')
        data = json.loads(self.settings.read_text())
        data.pop('account_pending')
        data.update(account='FixtureA', cloud_token=TOKEN, state_dir='synthetic-state')
        self.settings.write_text(json.dumps(data))
        config = load_config(self.settings)
        from sync import cloud_target
        target = cloud_target(config.origin, TOKEN)
        player = first_player(config)[1]
        now = int(time.time())
        config.state_dir.mkdir()
        (config.state_dir / 'live-state.json').write_text(json.dumps({
            'cloudTarget': target, 'currentCharacter': player.id, 'heartbeat': {'at': now, 'gameRunning': True},
            'characters': {player.id: {'sections': {'bags': {'observedAt': now - 65}},
                                       'recipes': {'Fixture': {'observedAt': now - 80}}},
                           'someone-else': {'sections': {'bank': {'observedAt': now}}}}}))
        catalog = {'groups': [{'id': 'gear', 'name': ['Equipment', '装备'], 'rows': [
            {'id': key, 'name': [key, key], 'what': ['Fixture <note>', '测试说明'], 'sections': [key],
             'sent': sent, 'how': how, 'addon': None} for key, sent, how in [
                ('bags', 'always', None), ('recipes:*', 'always', None), ('bank', 'always', ['Visit a bank.', '打开银行。']),
                ('folders', 'never', None), ('raid', 'not_in_china', None)]]}],
            'addons': [{'id': key, 'name': label, 'nameZh': None, 'folders': [key], 'adds': ['More <items>', '更多物品'],
                        'url': url} for key, label, url in [('FixtureBag', 'Bag <tag>', 'https://fixture.invalid/bag'),
                                                          ('FixtureBank', 'Bank', 'javascript:alert(1)')]]}
        src = self.root / 'synthetic-catalog.json'
        src.write_text(json.dumps(catalog))
        catalog_path = patch('home_page.CATALOG', src)
        catalog_path.start()
        self.addCleanup(catalog_path.stop)
        return {'characters': [{'name': 'FixtureMage', 'level': 40, 'job': 'MAGE', 'synced_at': now * 1000},
                               {'name': '<Alt>', 'level': 15, 'job': 'DRUID', 'synced_at': None}],
                'apps': [{'name': 'ChatGPT', 'connected_at': now * 1000}], 'received': {'bags': (now - 30) * 1000},
                'linked_computers': 2, 'latest_helper': '0.0.0', 'latest_addon': '0.0.0', 'secret': TOKEN}

    def test_chinese_pages_bring_the_game_style_font(self):
        response, body = self.call('GET', '/kai.ttf', raw=True)
        self.assertEqual((response.status, response.getheader('Content-Type')), (200, 'font/ttf'))
        self.assertEqual(hashlib.sha256(body).hexdigest(),
                         '61519fb9bdda4a1a3aa02a12cbb76c2ef897ce879775d7ea2265d0a65fe54d16')
        summary = self.home_fixture()
        for lang, used in (('zh', True), ('en', False)):
            for path in ('/', '/pair'):
                with patch('cloud_client.cloud_request', return_value=summary):
                    self.call('GET', f'/?lang={lang}')
                    response, page = self.call('GET', path)
                self.assertEqual('src:url(/kai.ttf)' in page, used, (lang, path))
                self.assertIn("font-src 'self'", response.getheader('Content-Security-Policy'))
                check_local_images(self, response, page)

    def test_public_desktop_pictures_are_local(self):
        for path in ('/', '/connect'):
            response, page = self.call('GET', path)
            self.assertEqual(response.status, 200)
            check_local_images(self, response, page)

    def test_icon_files_match_rendered_catalog_and_routes(self):
        import home_page
        catalog = home_page.load_catalog()
        # Exercise the fallback used by a newer catalog with an unknown add-on.
        catalog = {**catalog, 'addons': [*catalog['addons'], {**catalog['addons'][0], 'id': 'FixtureExtra'}]}
        summary = self.home_fixture()
        summary.update(characters=[dict(name=f'Fixture{i}', job=key, level=60)
                                   for i, key in enumerate(home_page.JOBS)],
                       readers=[{'linked_at': 1000, 'remove': 'fixture.' + 'x' * 102}])
        with patch('cloud_client.cloud_request', return_value=summary), patch('home_page.load_catalog', return_value=catalog):
            response, page = self.call('GET', '/')
        check_local_images(self, response, page)
        paths = set(re.findall(r'data-src="([^"]+)"', page))
        for name in (*home_page.ICONS.values(), *home_page.ADDON_ICONS.values(), *home_page.GROUPS):
            self.assertIn(f'/icons/{name}.webp', paths)
        self.assertIn('/icons/reader.webp', paths)
        self.assertIn('/icons/addon.webp', paths)
        for key in home_page.JOBS:
            self.assertIn(f'/icons/class-{key.lower()}.webp', paths)
        folder = home_page.ROOT / 'companion' / 'icons'
        files = {f'/icons/{file.name}': file for file in folder.iterdir()}
        self.assertEqual(paths, set(files))
        self.assertLess(sum(file.stat().st_size for file in files.values()), 1_500_000)
        for path, file in files.items():
            response, data = self.call('GET', path, raw=True)
            self.assertEqual((response.status, response.getheader('Content-Type')), (200, 'image/webp'), path)
            self.assertEqual(data[8:12], b'WEBP', path)
            self.assertEqual(data, file.read_bytes(), path)

    def test_icon_route_and_fallback(self):
        for path in ('/icons/nonexistent.webp', '/icons/../home_page.py', '/icons/a/b.webp', '/icons/%2e%2e.webp'):
            self.assertEqual(self.call('GET', path, raw=True)[0].status, 404, path)
        self.assertEqual(self.call('GET', '/icons/gear.webp', {'Sec-Fetch-Site': 'cross-site'}, raw=True)[0].status, 403)
        html = pair_page.home_page.icon('nonexistent', 'gear')
        self.assertIn('<svg', html)
        self.assertIn('data-src="/icons/nonexistent.webp"', html)

    def test_portal_catalog_and_presets(self):
        import home_page
        catalog = home_page.load_catalog()
        summary = self.home_fixture()
        with patch('cloud_client.cloud_request', return_value=summary), patch('home_page.load_catalog', return_value=catalog):
            response, page = self.call('GET', '/')
        self.assertEqual(response.getheader('Referrer-Policy'), 'same-origin')
        self.assertIn("img-src 'self' data:;", response.getheader('Content-Security-Policy'))
        self.assertIn("img-src 'self' data:\"", page)
        self.assertNotIn('referrerpolicy=', page)
        self.assertEqual(page.count('class="sl"'), 6)
        self.assertIn('prefers-reduced-motion', page)
        for group in catalog['groups']:
            for row in group['rows']:
                self.assertEqual(page.count(f'data-row="{row["id"]}"'), 1, row['id'])
        for key in ('chatgpt', 'claude', 'gemini', 'grok', 'perplexity', 'lechat', 'qwen', 'workbuddy', 'doubao', 'kimi'):
            self.assertIn(f'data-logo="{key}"', page)
            if key != 'chatgpt':
                self.assertIn('/guide#app-' + key, page)
        self.assertNotIn('Its AI can read', page)
        self.assertNotIn('style="', page)

    def test_daily_versions_and_summary_cache(self):
        import home_page
        summary = self.home_fixture()
        cache = load_config(self.settings).state_dir / 'latest-versions.json'
        with patch('cloud_client.cloud_request', return_value=summary) as remote:
            self.call('GET', '/')
            data = json.loads(cache.read_text())
            self.assertEqual(data, dict(helper='0.0.0', addon='0.0.0', at=data['at']))
            self.assertLess(abs(data['at'] - time.time()), 5)
            home_page.check_versions(self.settings)
            self.assertEqual(remote.call_count, 1)
            cache.unlink()
            remote.return_value = {'latest_helper': 'bad', 'latest_addon': '0.0.1'}
            home_page.check_versions(self.settings)
            home_page.check_versions(self.settings)
            self.assertEqual(remote.call_count, 2)
            self.assertFalse(cache.exists())

    def home_action(self, path, page, **fields):
        csrf = re.search(r'name="csrf" value="([\w-]+)"', page)[1]
        return self.call('POST', path, {'Origin': f'http://127.0.0.1:{self.port}'},
                         body=urlencode(dict(csrf=csrf, **fields)).encode())[0].status

    def test_home_delete_requires_current_owner_and_confirmation(self):
        summary = self.home_fixture()
        with patch('cloud_client.cloud_request', side_effect=[summary, None]) as remote:
            page = self.call('GET', '/')[1]
            session = self.server.sessions[self.cookie.split('=', 1)[1]]
            session['until'] = deadline = time.monotonic() + 20
            self.assertIn('action="/delete-account"', page)
            self.assertEqual(self.home_action('/delete-account', page), 403)
            self.assertEqual(self.home_action('/delete-account', page, confirm='yes'), 303)
            self.assertLessEqual(session['until'], deadline)
            self.assertEqual(self.home_action('/delete-account', page, confirm='yes'), 403)
            self.assertNotIn('cloud_token', json.loads(self.settings.read_text()))
            self.assertEqual(remote.call_args.args[1:3], ('/v1/accounts/me', 'DELETE'))
            page = self.call('GET', '/')[1]
            self.assertNotIn('FixtureMage', page)
            self.assertIn('Cloud account deleted', page)

    def test_home_keeps_owner_check_when_local_inventory_is_unreadable(self):
        summary = self.home_fixture()
        with patch('cloud_client.cloud_request', return_value=summary), patch('home_page.addon_status', side_effect=OSError):
            self.assertIn('FixtureMage', self.call('GET', '/')[1])
            data = json.loads(self.settings.read_text())
            self.settings.write_text(json.dumps({**data, 'cloud_token': 'synthetic-changed'.ljust(64, 'x')}))
            self.assertFalse('FixtureMage' in self.call('GET', '/')[1])

    def test_reader_removal_uses_the_answering_origin_without_a_link_or_upload_token(self):
        import cloud_client
        origin = 'https://cloud.fixture.example'
        proof = 'fixture.' + 'x' * 102
        with patch('cloud_client.urllib.request.build_opener') as opener:
            send = opener.return_value.open
            send.return_value.__enter__.return_value.status = 200
            cloud_client.remove_reader(origin, proof)
            request = send.call_args.args[0]
            self.assertEqual(request.full_url, origin + '/computer/remove')
            self.assertEqual(request.data, ('t=' + proof).encode())
            self.assertEqual(request.get_header('Origin'), origin)
            self.assertIsNone(request.get_header('Authorization'))
            self.assertEqual(request.get_header('User-agent'), 'ForeverLink/1.0')

    def test_home_reader_without_direct_grants(self):
        summary = self.home_fixture()
        proof = 'fixture.' + 'x' * 102
        summary.update(apps=[], readers=[{'linked_at': 1000000000000, 'remove': proof}])
        with patch('cloud_client.cloud_request', return_value=summary), patch('pair_page.remove_reader', create=True) as remove:
            page = self.call('GET', '/')[1]
            self.assertIn('Its AI can read this computer', page)
            self.assertNotIn(proof, page)
            self.assertNotIn('data-status="no_ai"', page)
            self.assertEqual(self.home_action('/remove-reader', page, reader='0'), 403)
            self.assertEqual(self.home_action('/remove-reader', page, reader='0', confirm='yes'), 303)
            remove.assert_called_once()
            self.assertNotIn('Its AI can read', self.call('GET', '/')[1])

    def test_home_updater_click_then_fallback(self):
        from unittest.mock import Mock
        summary = self.home_fixture()
        summary.update(latest_helper='9.9.9')
        updater = Mock()
        updater.start.return_value = False
        with patch.dict('sys.modules', updater=updater), patch('cloud_client.cloud_request', return_value=summary):
            page = self.call('GET', '/')[1]
            self.assertIn('ForeverLink has a new version', page)
            self.assertIn('action="/update"', page)
            updater.start.assert_not_called()
            self.assertEqual(self.press('/update', {'Origin': 'null'})[0].status, 403)
            self.assertEqual(self.press('/update')[0].status, 303)
            updater.start.assert_called_once_with()
            self.assertIn('/download/mac/start', self.call('GET', '/')[1] if pair_page.sys.platform == 'darwin'
                          else pair_page.home_page.download_url('macOS', False))
            self.assertIn('/zh/download/windows/start', pair_page.home_page.download_url('Windows', True))

    def test_home_update_available_only_for_helper_and_explicit_click(self):
        from unittest.mock import Mock
        updater = Mock()
        summary = self.home_fixture()
        with patch.dict('sys.modules', updater=updater), patch('cloud_client.cloud_request', return_value=summary):
            summary.update(latest_addon='9.9.9')
            page = self.call('GET', '/')[1]
            self.assertIn('>CurseForge</a> → World of Warcraft → Forever → ForeverLink → Update', page)
            self.assertNotIn('action="/update"', page)
            self.assertEqual(self.press('/update')[0].status, 403)
            self.authorize()
            summary.update(latest_helper='9.9.9', apps=[], linked_computers=0)
            page = self.call('GET', '/')[1]
            self.assertIn('ForeverLink has a new version', page)
            updater.start.assert_not_called()
            self.assertEqual(self.press('/update')[0].status, 303)
            updater.start.assert_called_once_with()
            self.assertIn('Check the update window', self.call('GET', '/')[1])

    def test_malformed_reader_rows_are_not_access_evidence(self):
        summary = self.home_fixture()
        summary.update(readers=['bad', {'remove': 'invalid'}], apps=[])
        with patch('cloud_client.cloud_request', return_value=summary):
            page = self.call('GET', '/')[1]
            self.assertIn('FixtureMage', page)
            self.assertNotIn('action="/remove-reader"', page)
            self.assertNotIn('Its AI can read', page)

    def test_home_missing_catalog_and_snapshot_evidence(self):
        import home_page
        summary = self.home_fixture()
        settings = load_config(self.settings)
        from sync import cloud_target
        target = cloud_target(settings.origin, TOKEN)
        receipt = settings.state_dir / ('last-upload.' + target)
        receipt.write_text('synthetic')
        with patch('home_page.CATALOG', self.root / 'missing'), patch('cloud_client.cloud_request', return_value=summary):
            self.assertIn('data list is unavailable', self.call('GET', '/')[1])
            facts = home_page.collect(self.settings)
            self.assertTrue(facts['snapshot_ack'] > 0)
            self.assertNotIn('bank', facts['reads'])
            self.assertIn('recipes:*', facts['reads'])
            self.assertTrue(facts['reads']['bags'] > 0)
        with patch('cloud_client.cloud_request', return_value=summary):
            self.authorize()
            page = self.call('GET', '/')[1]
            self.assertIn('Data and sync · FixtureMage', page)
            self.assertNotIn('Last synced 2 minutes ago.', page)

    def test_data_that_nobody_recorded_yet_is_no_news(self):
        home_page = pair_page.home_page
        facts = {'summary': {'characters': [{'name': 'Fixture'}]}, 'reads': {}, 'installed': {}, 'catalog': home_page.load_catalog()}
        for zh in (False, True):
            bar, sheets = home_page.catalog_panels(facts, zh, ['Fixture'])
            self.assertEqual(re.sub(r'<[^>]*>', '', bar).count('!'), 0)
            self.assertNotRegex(bar, 'title=|bang|need')
            self.assertNotIn('need"', sheets)
            self.assertIn('打开个人银行。' if zh else 'Open your bank.', sheets)
        self.assertNotRegex(home_page.CSS, r'\.bang|\.need')

    def test_nobody_who_logged_in_is_told_to_log_in(self):
        home_page, now = pair_page.home_page, time.time() * 1000
        facts = {'reads': {}, 'installed': {'Bagnon': True}, 'catalog': home_page.load_catalog(),
                 'summary': {'characters': [{'name': 'Fixture'}], 'received': {'snapshot': now, 'equipment': now}}}
        for zh, login in ((False, 'Log in with ForeverLink enabled'), (True, '启用 ForeverLink 后登录角色')):
            sheets = home_page.catalog_panels(facts, zh, ['Fixture'])[1]
            self.assertNotIn(login, sheets)
            row = lambda key: re.search(rf'data-row="{key}".*?</small>', sheets, re.S)[0]
            self.assertIn('已上传' if zh else 'Uploaded', row('saves'))
            self.assertIn('没有缺失' if zh else 'Nothing missing', row('errors'))
            self.assertIn('没有设置目标' if zh else 'No goal set', row('goals'))
            self.assertIn('还没有记录' if zh else 'Nothing recorded yet', row('suggestions'))
            self.assertIn(login, home_page.catalog_panels({**facts, 'summary': {'characters': [{'name': 'Fixture'}]}}, zh, ['Fixture'])[1])

    def test_records_on_this_computer_count_before_cloud_has_them(self):
        summary = self.home_fixture()
        config = load_config(self.settings)
        path = config.state_dir / 'live-state.json'
        live = json.loads(path.read_text())
        row = live['characters'][live['currentCharacter']]
        now = int(time.time())
        carrier = lambda key, text: {('!FLK2:' + key).ljust(121, '_'): {'observedAt': now, 'data': {'recipes': [{'name': text}]}}}
        row['recipes'] = carrier('vendors', '{}') | carrier('stable', 'false')
        path.write_text(json.dumps(live))
        reads = pair_page.home_page.collect(self.settings)['reads']
        self.assertIn('vendors', reads)
        self.assertNotIn('stable', reads, 'the addon could not read it')
        self.assertNotIn('recipes:*', reads, 'nobody opened a profession')

    def test_records_on_this_computer_count_for_a_character_with_a_namesake(self):
        rows = [{'id': 'bank', 'name': ['Bank', 'Bank'], 'what': ['', ''], 'sections': ['bank'], 'sent': 'always', 'addon': None, 'how': ['Visit.', '去。']}]
        facts = {'summary': {'characters': [{'name': 'Oak'}]}, 'reads': {'bank': time.time() * 1000}, 'installed': {}, 'data_owner': 'Oak',
                 'data_surname': 'Elm', 'catalog': {'groups': [{'id': 'x', 'name': ['x', 'x'], 'rows': rows}], 'addons': []}}
        for surname, found in (('Elm', True), ('Ash', False)):
            _, sheets = pair_page.home_page.catalog_panels(facts, False, [f'Oak {surname}', 'Oak Fir'], surname=surname)
            self.assertEqual('Last read' in sheets, found)

    def test_the_status_keeps_clear_of_the_character_list(self):
        # The list ends at 304 of 1116 pixels and the gate begins at 828. The wide column needs the room of the list.
        css = pair_page.home_page.CSS
        left, width = map(float, re.search(r'\n\.many \.say\{left:([\d.]+)%;width:([\d.]+)%\}', css).groups())
        self.assertGreater(left * 11.16, 304)
        self.assertLess((left + width) * 11.16, 828)
        self.assertIn('.say,.many .say{left:8px;right:8px;width:auto', css)  # A phone has the list below.

    def test_small_and_resized_windows_keep_the_page_in_view(self):
        css = pair_page.home_page.CSS
        # .f makes its box relative, which ties an open dialog to the top of the scrolled page.
        self.assertRegex(css, r'\ndialog\.f\{[^}]*position:fixed')
        # WebKit counts the words inside the invisible language list as page width.
        self.assertRegex(css, r'\n\.lang\{[^}]*overflow:hidden')
        # WebKit updates the media query after the resize event.
        self.assertIn("tablet.addEventListener('change', positionBeams)",
                      (Path(pair_page.home_page.__file__)).read_text('utf-8'))

    def test_windows_keeps_one_app_window_and_no_browser_tab_closes(self):
        self.home_fixture()
        self.authorize()
        collect = pair_page.home_page.collect
        for os, windows in (('Windows', True), ('macOS', False)):
            with patch.object(pair_page.home_page, 'collect', lambda path: {**collect(path), 'os': os}), \
                    patch('cloud_client.cloud_request', return_value={}):
                self.call('GET', '/?refresh')
                page = self.call('GET', '/')[1]
            self.assertEqual(page.count('BroadcastChannel'), windows)
            self.assertEqual(page.count('window.close()'), windows)
            if windows:
                script = page[page.index("if (matchMedia('(display-mode: standalone)').matches) {"):]
                self.assertLess(script.index('BroadcastChannel'), script.index('\n}'))

    def test_a_class_is_not_asked_for_what_it_cannot_do(self):
        rows = [{'id': key, 'name': [key, key], 'what': ['', ''], 'sections': [key], 'sent': 'always', 'addon': None,
                 'how': ['Do it.', '去做。']} for key in ('pet', 'stable', 'training', 'guildbank')]
        catalog = {'groups': [{'id': 'x', 'name': ['x', 'x'], 'rows': rows}], 'addons': []}

        def draw(job, zh=True):
            return pair_page.home_page.catalog_panels({'summary': {'characters': [{'name': 'Fixture'}]}, 'reads': {}, 'installed': {},
                                             'catalog': catalog}, zh, ['Fixture'], job=job)
        sheets = draw('MAGE')[1]
        self.assertEqual(sheets.count('仅限猎人。'), 2)
        self.assertIn('仅限猎人、术士。', sheets)
        self.assertIn('Hunter and Warlock only.', draw('MAGE', False)[1])
        for job in ('HUNTER', 'WARLOCK', ''):
            self.assertIn('去做。', draw(job)[1].split('data-row="stable"')[0], job)
        self.assertNotIn('仅限', draw('HUNTER')[1] + draw('')[1])

    def test_home_stays_synced_while_the_connection_is_open(self):
        from home_page import status
        facts = {'running': True, 'summary': {'characters': [{'synced_at': (time.time() - 3600) * 1000}]}}
        self.assertEqual(status(facts), 'unknown')
        facts['summary']['online'] = True
        self.assertEqual(status(facts), 'healthy')
        facts['summary']['characters'][0]['synced_at'] = None
        self.assertEqual(status(facts), 'unknown', 'nothing was ever received')

    def test_home_looks_again_by_itself_until_an_ai_is_connected(self):
        summary = self.home_fixture()
        summary.update(apps=[], readers=[])
        with patch('cloud_client.cloud_request', return_value=summary):
            page = self.call('GET', '/')[1]
        self.assertIn('data-status="no_ai"', page)
        self.assertIn('waiting = true', page)

    def test_home_unconfirmed_dates_and_revoke_after_account_switch(self):
        summary = self.home_fixture()
        summary['characters'][0]['synced_at'] = None
        summary['observed'] = {'bank': int(time.time() * 1000) - 50000}
        with patch('cloud_client.cloud_request', return_value=summary) as remote:
            page = self.call('GET', '/')[1]
            self.assertIn('data-status="unknown"', page)
            self.assertNotIn('Visit a bank.', page)
            self.assertIn('Time unknown', page)
            csrf = re.search(r'name="csrf" value="([\w-]+)"', page)[1]
            data = json.loads(self.settings.read_text())
            self.settings.write_text(json.dumps({**data, 'cloud_token': 'synthetic-changed'.ljust(64, 'x')}))
            result, _ = self.call('POST', '/disconnect', {'Origin': f'http://127.0.0.1:{self.port}'},
                                  body=urlencode({'csrf': csrf, 'confirm': 'yes'}).encode())
            self.assertEqual(result.status, 403)
            self.assertNotIn('FixtureMage', self.call('GET', '/')[1])
            self.assertEqual(remote.call_count, 1)

    def test_home_unknown_game_and_setup_copy(self):
        game = self.prepare_approval()
        self.install_addon(game)
        for lang in ('en', 'zh'):
            _, page = self.call('GET', '/pair', {'Accept-Language': lang})
            self.assertIn('/reload', page)
            self.assertIn('data-status="no_character"', self.call('GET', '/')[1])

    def test_home_bilingual_version_paths_and_no_hidden_credentials(self):
        summary = self.home_fixture()
        summary.update(latest_helper='9.1.0', latest_addon='8.0.0')
        with patch('cloud_client.cloud_request', return_value=summary):
            for lang in ('en', 'zh'):
                self.authorize()
                _, page = self.call('GET', '/', {'Accept-Language': lang})
                for text in ('9.1.0', '8.0.0', 'mailto:support@wowforeverlink.com'):
                    self.assertIn(text, page)
                self.assertNotIn(TOKEN, page)
                self.assertNotIn('one-time', page)
        self.authorize()
        with patch('cloud_client.cloud_request', return_value={**summary, 'apps': []}):
            page = self.call('GET', '/')[1]
            self.assertRegex(page, r'href="https://wowforeverlink.com/[^"]*#connect"')
            self.assertIn('href="/pair"', page)

    def test_many_icons_at_once_all_arrive(self):
        start, results = threading.Barrier(30), []

        def fetch():
            start.wait()
            try:
                connection = http.client.HTTPConnection('127.0.0.1', self.port, timeout=10)
                connection.request('GET', '/icons/gold.webp')
                results.append(len(connection.getresponse().read()) > 1000)
                connection.close()
            except (OSError, http.client.HTTPException) as error:
                results.append(repr(error))

        threads = [threading.Thread(target=fetch) for _ in range(30)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join()
        self.assertEqual(results, [True] * 30)

    def test_home_links_to_what_changed(self):
        summary = self.home_fixture()
        link = {'en': 'href="https://wowforeverlink.com/changes"', 'zh': 'href="https://wowforeverlink.com/zh/changes"'}
        # Beside the offer and in the updates sheet. After the update only the sheet has it.
        for latest, count in (({'latest_helper': '9.1.0'}, 2), ({'latest_addon': '9.1.0'}, 1), ({}, 1)):
            with patch('cloud_client.cloud_request', return_value={**summary, **latest}):
                for lang in ('en', 'zh'):
                    self.authorize()
                    page = self.call('GET', '/', {'Accept-Language': lang})[1]
                    self.assertEqual(page.count(link[lang]), count, (latest, lang))
                    self.assertEqual('/data#updates"' in page, not latest)

    def test_home_session_bound_and_no_automatic_requests(self):
        self.authorize()
        with patch('cloud_client.cloud_request', side_effect=AssertionError('no request')):
            for headers in ({'Origin': 'null'}, {'Origin': f'http://localhost:{self.port}'},
                            {'Origin': 'https://fixture.invalid'}, {'Sec-Fetch-Site': 'cross-site'}):
                self.assertEqual(self.call('GET', '/', headers)[0].status, 403)
            self.assertEqual(self.call('GET', '/', host='localhost:1')[0].status, 403)
            for path in ('/disconnect', '/code', '/new', '/link'):
                self.assertEqual(self.call('POST', path, {'Origin': f'http://127.0.0.1:{self.port}'})[0].status, 403)
            for path in ('/', '/pair', '/?refresh'):
                _, page = self.call('GET', path, {'Cookie': ''})
                self.assertIn('Open ForeverLink from your desktop again', page)
                self.assertNotIn('Email feedback', page)
            self.server.sessions[self.cookie.split('=', 1)[1]]['until'] = 0
            self.assertIn('请从桌面重新打开 ForeverLink', self.call('GET', '/', {'Accept-Language': 'zh'})[1])
            self.assertIn('Open ForeverLink from your desktop again', self.press('/new')[1])

    def test_home_summary_catalog_and_private_feedback(self):
        summary = self.home_fixture()
        with patch('cloud_client.cloud_request', return_value=summary) as remote:
            response, page = self.call('GET', '/')
            self.assertEqual(response.status, 200)
            self.assertNotIn('https:', response.getheader('Content-Security-Policy'))
            self.assertIsNone(response.getheader('Access-Control-Allow-Origin'))
            for label in ('Connect another AI', 'href="/pair"', 'FixtureMage', '&lt;Alt&gt;', 'Equipment',
                          'Bag &lt;tag&gt;', 'More &lt;items&gt;', 'Not installed', 'Installed', 'Visit a bank.',
                          'Stays on this computer', 'ChatGPT', 'Email feedback', 'Open my email app', 'support@wowforeverlink.com'):
                self.assertIn(label, page)
            for secret in (TOKEN, 'javascript:', '<Alt>', '<tag>', 'Get pairing code', 'http-equiv="refresh"'):
                self.assertNotIn(secret, page)
            # The one timer keeps the session on this computer. Nothing polls the cloud.
            self.assertEqual((page.count('setInterval'), page.count("fetch('/alive'")), (1, 1))
            feedback = re.search(r'<textarea[^>]*>(.*?)</textarea>', page, re.S)[1]
            for text in ('Desktop app', 'Addon', 'healthy', 'Bank', 'OS', 'sync'):
                self.assertIn(text, feedback)
            for secret in ('FixtureA', 'FixtureMage', 'Alt', 'FixtureGroup', str(self.root), TOKEN):
                self.assertNotIn(secret, feedback)
            self.call('GET', '/?lang=zh')
            chinese = self.call('GET', '/')[1]
            for text in ('发邮件反馈', '打开银行。', '连接其他 AI', '客户端', '插件', '法师'):
                self.assertIn(text, chinese)
            remote.assert_called_once_with('https://cloud.fixture.example', '/v1/accounts/me/summary', 'GET', TOKEN)
            self.call('GET', '/?refresh')
            self.call('GET', '/')
            self.assertEqual(remote.call_count, 2)

    def test_home_offline_keeps_only_approved_character_saves(self):
        self.home_fixture()
        game = load_config(self.settings).game
        for folder, name in [('FixtureA', 'FixtureAlt'), ('FixtureB', 'Unlinked')]:
            saved = game / 'WTF/Account' / folder / 'FixtureGroup' / name / 'SavedVariables'
            saved.mkdir(parents=True)
            (saved / 'ForeverLink.lua').write_text('ForeverLinkCharDB = {}')
        with patch('cloud_client.cloud_request', side_effect=TimeoutError()):
            page = self.call('GET', '/')[1]
            self.assertIn('FixtureMage', page)
            self.assertIn('FixtureAlt', page)
            self.assertNotIn('Unlinked', page)
            self.assertIn('Last sync · Unknown', page)

    def test_pair_private_page_expires_even_without_navigation(self):
        self.home_fixture()
        with patch('pair_page.pairing', return_value=None):
            _, page = self.call('GET', '/pair')
            self.assertIn('setTimeout', page)
            self.assertIn('Open ForeverLink from your desktop again.', page)

    def test_connect_review_group_data_matches_this_client(self):
        game = self.prepare_approval(shortcut=False)
        self.save_player(game, 'FixtureA', 'FixtureMage', 40, 'MAGE')
        self.connect_fixture()
        settings = json.loads(self.settings.read_text())
        self.settings.write_text(json.dumps({**settings, 'region': 'CN'}))
        path = self.start_connect()
        for language, text in [('en', 'Group names are not sent'), ('zh', '不会发送队友的名字')]:
            _, page = self.call('GET', path, {'Accept-Language': language})
            self.assertIn(text, page)
            self.assertNotIn('国服', page)
            self.assertNotIn('China', page)

    def test_confirmed_revoke_updates_the_old_cloud_view_without_refetching(self):
        self.home_fixture()
        missing = HTTPError('https://fixture.invalid', 404, '', {}, None)
        with patch('cloud_client.cloud_request', side_effect=[missing, None]) as remote:
            page = self.call('GET', '/')[1]
            csrf = re.search(r'name="csrf" value="([\w-]+)"', page)[1]
            origin = {'Origin': f'http://127.0.0.1:{self.port}'}
            body = urlencode({'csrf': csrf, 'confirm': 'yes'}).encode()
            self.assertEqual(self.call('POST', '/disconnect', origin, body=body)[0].status, 303)
            page = self.call('GET', '/')[1]
            self.assertIn('None connected', page)
            self.assertNotIn('action="/disconnect"', page)
            self.assertEqual(remote.call_count, 2)

    def test_home_old_cloud_and_disconnect_confirmation(self):
        summary = self.home_fixture()
        with patch('cloud_client.cloud_request', side_effect=HTTPError('https://fixture.invalid', 404, '', {}, None)):
            _, page = self.call('GET', '/')
            self.assertIn('FixtureMage', page)
            self.assertIn('Unknown', page)
            self.assertNotIn('No AI app is connected', page)
            self.assertIn('action="/disconnect"', page)
        self.authorize()
        origin = {'Origin': f'http://127.0.0.1:{self.port}'}
        with patch('cloud_client.cloud_request', return_value=summary) as remote:
            _, page = self.call('GET', '/')
            csrf = re.search(r'name="csrf" value="([\w-]+)"', page)[1]
            body = urlencode({'csrf': csrf}).encode()
            self.assertEqual(self.call('POST', '/disconnect', origin, body=body)[0].status, 403)
            confirmed = body + b'&confirm=yes'
            self.assertEqual(self.call('POST', '/disconnect', origin, body=confirmed)[0].status, 303)
            self.assertEqual(self.call('POST', '/disconnect', origin, body=confirmed)[0].status, 403)
            self.assertEqual([c.args[1:3] for c in remote.call_args_list],
                             [('/v1/accounts/me/summary', 'GET'), ('/v1/accounts/me/revoke-connections', 'POST')])

    def test_home_status_versions_and_region(self):
        summary = self.home_fixture()
        for changes, expected in [({'latest_helper': '9.0.0'}, 'helper_update'), ({'latest_addon': '0.0.1'}, 'addon_update'),
                                  ({'apps': []}, 'no_ai'), ({'sync_stopped': True}, 'stopped'), ({}, 'healthy')]:
            self.authorize()
            with patch('cloud_client.cloud_request', return_value={**summary, **changes}):
                self.assertIn(f'data-status="{expected}"', self.call('GET', '/')[1])
        # A login with the previous character's save: Cloud refuses that one save, and live data goes on.
        from sync import cloud_files, cloud_target
        config = load_config(self.settings)
        pause = cloud_files(config.state_dir, cloud_target(config.origin, TOKEN))['pause']
        refused = {'at': time.time(), 'status': 409, 'error': 'outdated_upload', 'rejected': 'fixture'}
        for kind, detail, cloud, expected in [
                ('snapshot', refused, False, 'healthy'), ('snapshot', refused, True, 'stopped'),
                # One failure is repeated by the helper itself. Only what lasts is shown.
                ('snapshot', {'at': time.time(), 'error': 'URLError'}, False, 'healthy'), ('live', refused, False, 'healthy'),
                ('live', {'at': time.time(), 'since': time.time() - 600, 'error': 'URLError'}, False, 'healthy'),
                ('live', {'at': time.time(), 'since': time.time() - 1000, 'error': 'URLError'}, False, 'stopped'),
                ('live', {**refused, 'at': time.time() - 1000}, False, 'stopped'),
                # The computer slept: no new attempt yet.
                ('live', {'at': time.time() - 30000, 'since': time.time() - 30060, 'error': 'URLError'}, False, 'healthy'),
                # Newer data arrived after this save failed.
                ('snapshot', {'at': time.time(), 'since': time.time() - 1000, 'error': 'URLError'}, False, 'healthy'),
                ('market', {'at': time.time(), 'since': time.time() - 1000, 'error': 'URLError'}, False, 'healthy')]:
            marker = pause.with_name(f'{pause.name}.{kind}.json')
            marker.write_text(json.dumps(detail))
            self.authorize()
            with self.subTest(kind=kind, detail=detail, cloud=cloud), \
                    patch('cloud_client.cloud_request', return_value={**summary, 'sync_stopped': cloud}):
                self.assertIn(f'data-status="{expected}"', self.call('GET', '/')[1])
            marker.unlink()
        self.authorize()
        self.settings.write_text(json.dumps({**json.loads(self.settings.read_text()), 'region': 'CN'}))
        # A request that fails now and then keeps the last answer and looks again soon.
        with patch('cloud_client.cloud_request', side_effect=TimeoutError()):
            page = self.call('GET', '/')[1]
            self.assertIn('data-status="healthy"', page)
            self.assertIn('waiting = true', page)
            pair_page.home_page.LAST = {key: (at - 1000, *rest) for key, (at, *rest) in pair_page.home_page.LAST.items()}
            self.authorize()
            page = self.call('GET', '/')[1]
            self.assertIn('data-status="offline"', page)
            self.assertIn('Not sent', page)

    def test_home_shows_a_stop_only_when_data_stops(self):
        from home_page import status
        now = time.time()
        known = {'characters': [{'synced_at': (now - 7200) * 1000}]}
        for facts, expected in [
                ({'running': False, 'failing': {'live': now - 9000}, 'summary': known}, 'closed'),
                ({'running': False, 'summary': {**known, 'sync_stopped': True}}, 'closed'),
                ({'running': False, 'failing': {'snapshot': now - 3600}, 'summary': known}, 'stopped'),
                ({'running': False, 'stopped': True, 'summary': known}, 'stopped'),
                ({'running': False, 'step': 'save', 'summary': known}, 'closed'), ({'step': 'save'}, 'no_character'),
                ({'running': False, 'step': 'addon', 'summary': known}, 'no_character'),
                ({'running': True, 'different_owner': True, 'incomplete': True,
                  'summary': {'characters': [{'synced_at': now * 1000}]}}, 'healthy')]:
            with self.subTest(facts=facts):
                self.assertEqual(status(facts), expected)

    def test_a_quiet_connection_is_no_news(self):
        summary = self.home_fixture()
        summary['characters'][0]['synced_at'] = (time.time() - 7200) * 1000
        with patch('cloud_client.cloud_request', return_value=summary):
            page = self.call('GET', '/')[1]
        self.assertIn('data-status="unknown"', page)
        self.assertIn('<h1 role="status"></h1></div>', page)

    def test_a_short_network_loss_is_no_news_even_right_after_the_start(self):
        self.home_fixture()
        self.authorize()
        home_page = pair_page.home_page
        with patch('cloud_client.cloud_request', side_effect=TimeoutError()):
            self.assertNotIn('data-status="offline"', self.call('GET', '/')[1])
            home_page.FAILING = {key: at - 1000 for key, at in home_page.FAILING.items()}
            self.authorize()
            page = self.call('GET', '/')[1]
            self.assertIn('data-status="offline"', page)
            self.assertIn('waiting = true', page)  # It looks again every minute, so the message goes away by itself.

    def test_settings_that_cannot_be_read_and_a_refused_link_are_faults(self):
        home_page = pair_page.home_page
        self.home_fixture()
        for code in (401, 410):
            with patch('cloud_client.cloud_request', side_effect=HTTPError('https://fixture', code, 'fixture', {}, io.BytesIO())):
                facts = home_page.collect(self.settings)
            self.assertEqual((home_page.status(facts), home_page.problem(facts)), ('stopped', 'unlinked'))
        self.settings.write_text('{')
        facts = home_page.collect(self.settings)
        self.assertEqual((home_page.status(facts), home_page.problem(facts)), ('stopped', 'unreadable'))

    def test_every_real_fault_says_what_is_wrong_and_what_to_do(self):
        home_page, now = pair_page.home_page, time.time()
        base = {**home_page.collect(self.settings), 'os': 'Windows', 'installed': {}, 'local': [],
                'summary': {'apps': [{'name': 'ChatGPT'}], 'characters': [{'name': 'Oak', 'synced_at': (now - 7200) * 1000}]}}
        for key in ('stopped', 'unlinked', 'unreadable', 'offline', 'step'):
            base.pop(key, None)
        later = now + 3600
        for facts, fault, step in [
                ({'offline': True}, 'offline', 'wowforeverlink.com'),
                ({'failing': {'live': now - 2000}}, 'blocked', 'wowforeverlink.com'),
                ({'failing': {'live': now - 2000}, 'refused': True}, 'refused', '/reload'),
                ({'summary': {**base['summary'], 'sync_stopped': True}}, 'refused', '/reload'),
                ({'stopped': True, 'resumes': later}, 'paused', datetime.fromtimestamp(later).strftime('%H:%M')),
                ({'stopped': True, 'unlinked': True}, 'unlinked', None), ({'stopped': True, 'unreadable': True}, 'unreadable', None)]:
            for zh in (False, True):
                with self.subTest(fault=fault, zh=zh):
                    page = home_page.render({**base, **facts}, zh, 'n', 'c', 60)
                    title, steps = home_page.faults({**base, **facts}, zh)[fault]
                    self.assertIn(f'<h1 role="status">{title}</h1>', page)
                    self.assertIn('data-open="trouble"', page.split('class="say"')[1].split('class="barx')[0])
                    sheet = page.split('id="trouble"')[1].split('</dialog>')[0]
                    self.assertEqual(sheet.count('<li>'), len(steps))
                    self.assertIn(step or title, sheet)
                    self.assertRegex(sheet, 'data-open="feedback"')
                    self.assertIn(title, page.split('id="diagnostics"')[1].split('</textarea>')[0])  # The email names it.
                    self.assertNotRegex(' '.join([title, *steps]), '(?i)terminal|command|antivirus|defender|终端|命令|杀毒')
                    self.assertIn('/download/windows' if fault == 'unreadable' else 'data-open', sheet)
        for step in ('game', 'addon'):
            page = home_page.render({**base, 'step': step}, True, 'n', 'c', 60)
            self.assertIn('/download/windows', page.split('id="instructions"')[1].split('</dialog>')[0])

    def test_home_reads_again_with_a_renewed_key(self):
        summary = self.home_fixture()

        def answer(origin, path, method, token, **_):
            if token == TOKEN:
                self.settings.write_text(json.dumps({**json.loads(self.settings.read_text()), 'cloud_token': 'renewed'.ljust(64, 'x')}))
                raise HTTPError(origin, 401, 'fixture', {}, io.BytesIO())
            return summary
        with patch('cloud_client.cloud_request', side_effect=answer):
            self.assertEqual(pair_page.home_page.status(pair_page.home_page.collect(self.settings)), 'healthy')

    def test_connect_enrolls_then_uploads_before_approving_once(self):
        game = self.prepare_approval(shortcut=False)
        cloud = self.connect_fixture()
        self.save_player(game, 'FixtureA', 'Demohunter', 60, 'HUNTER')
        self.connect_path = self.start_connect()
        response, page = self.call('GET', self.connect_path)
        self.assertEqual(response.status, 200)
        for text in ('ChatGPT wants to connect', 'Demohunter · Level 60 · Hunter', 'FixtureA',
                     'Read-only access.', 'ForeverLink Cloud will sync', 'Allow and connect', 'Cancel'):
            self.assertIn(text, page)
        self.assertIn('frame-ancestors', response.getheader('Content-Security-Policy'))
        check_local_images(self, response, page)
        self.assertNotIn(cloud.origin, response.getheader('Content-Security-Policy'))
        self.assertEqual(response.getheader('X-Frame-Options'), 'DENY')
        self.assertEqual([row[:2] for row in cloud.calls],
                         [('POST', '/v1/accounts'), ('POST', '/v1/connect/request')])
        self.assertEqual(cloud.calls[-1][3], {'request_id': REQUEST_ID, 'handoff': HANDOFF})
        settings = json.loads(self.settings.read_text())
        self.assertTrue(settings['account_pending'])
        self.assertEqual(settings['cloud_connect_enrollment']['cloud_token'], TOKEN + '1')
        self.assertNotIn(TOKEN, page)
        self.assertNotIn(HANDOFF, page)
        body = self.connect_body(page)
        cloud.upload_release.clear()
        try:
            with ThreadPoolExecutor(1) as pool:
                approval = pool.submit(self.connect_post, body)
                try:
                    self.assertTrue(cloud.upload_ready.wait(timeout=3))
                    self.assertEqual(cloud.calls[-1][:2], ('PUT', '/snapshot'))
                    concurrent, message = self.connect_post(body)
                    self.assertEqual(concurrent.status, 409)
                    self.assertIn('Approving…', message)
                finally:
                    cloud.upload_release.set()
                response, result = approval.result(timeout=5)
        finally:
            cloud.upload_release.set()
        self.assertEqual(response.status, 200)
        self.assertIsNone(response.getheader('Location'))
        self.assertEqual(response.getheader('Referrer-Policy'), 'origin')
        self.assertEqual(response.getheader('Cache-Control'), 'no-store')
        csp = response.getheader('Content-Security-Policy')
        self.assertIn(f"form-action 'self' {cloud.origin}; frame-ancestors 'none'; base-uri 'none'", csp)
        self.assertIn('<h1>Returning to ChatGPT…</h1>', result)
        self.assertIn(f'<form id="connect-finish" method="post" target="_top"\naction="{cloud.origin}/connect/finish">', result)
        self.assertEqual(re.findall(r'<input type="hidden" name="([^"]+)" value="([^"]+)">', result),
                         [('request', REQUEST_ID), ('receipt', RECEIPT)])
        script, = re.findall(r'<script>([^<]+)</script>', result)
        self.assertEqual(script, "document.getElementById('connect-finish').requestSubmit();")
        digest = b64encode(hashlib.sha256(script.encode()).digest()).decode('ascii')
        self.assertIn(f"script-src 'sha256-{digest}';", csp)
        self.assertIn('<noscript><button class="primary" type="submit">Continue</button></noscript>', result)
        self.assertNotIn('<button', re.sub(r'<noscript>.*?</noscript>', '', result, flags=re.S))
        self.assertNotIn('Allow and connect', result)
        self.assertNotIn('Cancel', result)
        self.assertNotIn(HANDOFF, result)
        self.assertEqual(cloud.calls[-1], ('POST', '/v1/connect/approve', 'Bearer ' + TOKEN + '1',
                                          {'request_id': REQUEST_ID, 'handoff': HANDOFF,
                                           'character_name': 'Demohunter', 'wow_account': 'FixtureA'}))
        self.assertEqual(self.connect_post(body)[0].status, 409)
        self.assertEqual(self.call('GET', self.connect_path)[0].status, 409)
        self.assertEqual(sum(row[1] == '/v1/connect/approve' for row in cloud.calls), 1)
        config, player = first_player(load_config(self.settings))
        self.assertEqual((config.account, config.write_token, player.name), ('FixtureA', TOKEN + '1', 'Demohunter'))

    def test_connect_names_the_unnamed_desktop_app_in_both_languages(self):
        game = self.prepare_approval()
        cloud = self.connect_fixture()
        cloud.provider = 'a desktop app'
        self.save_player(game, 'FixtureA', 'Demohunter', 60, 'HUNTER')
        self.connect_path = self.start_connect()
        for language, title in (('en', 'A desktop app wants to connect'), ('zh-CN', '桌面应用想连接')):
            response, page = self.call('GET', self.connect_path, {'Accept-Language': language})
            self.assertEqual(response.status, 200)
            self.assertIn(f'<h1>{title}</h1>', page)
        response, result = self.connect_post(self.connect_body(page), headers={'Accept-Language': 'zh-CN'})
        self.assertEqual(response.status, 200)
        self.assertIn('<h1>正在返回 桌面应用…</h1>', result)
        self.assertIn('<noscript><button class="primary" type="submit">继续</button></noscript>', result)

    def test_connect_sessions_are_scoped_and_bound_to_the_landing(self):
        response, page = self.open_connect('/connect')
        self.assertRegex(response.getheader('Set-Cookie'),
                         r'^ForeverLinkConnect=[\w-]{43}; HttpOnly; SameSite=Strict; Path=/connect; Max-Age=600$')
        self.assertIn("history.replaceState(null, '', '/connect')", page)
        self.assertIn("fetch('/connect/start'", page)
        self.assertIn("location.replace(next)", page)
        self.assertNotIn('desktop shortcut', page)
        first_body = self.start_body()
        self.open_connect()
        for cookie in ('', self.connect_cookie):
            self.assertEqual(self.connect_post(first_body, path=CONNECT_START, headers={'Cookie': cookie})[0].status, 403)
        # A desktop-shortcut session cannot substitute for the connect-only session.
        self.authorize()
        self.assertEqual(self.connect_post(self.start_body(), path=CONNECT_START,
                                           headers={'Cookie': self.cookie})[0].status, 403)
        with patch.object(pair_page, 'pairing') as pairing_code:
            for path in ('/', '/?approval=1'):
                _, page = self.call('GET', path, {'Cookie': self.connect_cookie})
                self.assertNotIn('action="/code"', page)
                self.assertNotIn('action="/approve"', page)
            for path in ('/code', '/new', '/link', '/approve'):
                self.assertEqual(self.press(path, {'Cookie': self.connect_cookie})[0].status, 403)
            pairing_code.assert_not_called()
        first, repeat = (self.connect_post(self.start_body(), path=CONNECT_START)[0] for _ in range(2))
        self.assertEqual(first.status, 201)
        self.assertEqual(repeat.getheader('Location'), first.getheader('Location'))
        self.assertEqual(self.connect_post(self.start_body(request='T' * 22), path=CONNECT_START)[0].status, 403)

    def test_private_review_rejects_foreign_origins_before_loading(self):
        cloud = self.connect_fixture()
        path = self.start_connect()
        for headers in ({'Origin': 'https://fixture.invalid'}, {'Sec-Fetch-Site': 'cross-site'}):
            self.assertEqual(self.call('GET', path, headers)[0].status, 403)
        self.assertEqual(cloud.calls, [])

    def test_connect_checks_origin_host_and_request_shape(self):
        cloud = self.connect_fixture()
        response, _ = self.call('GET', '/?connect', host='other.example')
        self.assertEqual(response.status, 403)
        self.assertIsNone(response.getheader('Set-Cookie'))
        self.assertEqual(self.call('GET', '/?connect', {'Sec-Fetch-Dest': 'iframe'})[0].status, 403)
        self.open_connect()
        handoff_body = self.start_body()
        for headers in ({'Origin': ''}, {'Origin': 'null'}, {'Origin': 'https://other.example'},
                        {'Origin': f'http://localhost:{self.port}'}, {'Sec-Fetch-Site': 'cross-site'}):
            self.assertEqual(self.connect_post(handoff_body, path=CONNECT_START, headers=headers)[0].status, 403)
        self.assertEqual(self.connect_post(handoff_body, path=CONNECT_START, host='other.example')[0].status, 403)
        for path in ('/connect?request=' + REQUEST_ID, '/connect/review', '/connect/review?view=abc'):
            self.assertEqual(self.call('GET', path)[0].status, 400, path)
        for body in (b'', handoff_body + b'&extra=no', handoff_body + b'&handoff=' + HANDOFF.encode(),
                     self.start_body(request=REQUEST_ID + '\n'), self.start_body(handoff='bad')):
            self.assertEqual(self.connect_post(body, path=CONNECT_START)[0].status, 400)
        self.assertEqual(cloud.calls, [])

    def test_old_helper_serves_its_public_pairing_page_at_connect_url(self):
        class OldPairingHandler(pair_page.Handler):
            # v0.4.13 do_GET, limited to the public page with no session.
            def do_GET(self):
                if self.path.split('?', 1)[0] != '/':
                    return self.send(404)
                self.send(200, b'Open the ForeverLink Pairing desktop shortcut to connect an assistant.')

        with pair_page.ThreadingHTTPServer(('127.0.0.1', 0), OldPairingHandler) as old:
            threading.Thread(target=old.serve_forever, daemon=True).start()
            try:
                old_port = old.server_address[1]
                for route, expected in (('/connect', 404), ('/?connect', 200)):
                    connection = http.client.HTTPConnection('127.0.0.1', old_port, timeout=5)
                    try:
                        connection.request('GET', route)
                        response = connection.getresponse()
                        self.assertEqual(response.status, expected, route)
                        body = response.read()
                        if expected == 200:
                            self.assertIn(b'Open the ForeverLink Pairing desktop shortcut to connect an assistant.', body)
                    finally:
                        connection.close()
            finally:
                old.shutdown()

    def test_connect_expiry_and_missing_character(self):
        game = self.prepare_approval()
        cloud = self.connect_fixture()
        self.connect_path = self.start_connect()
        response, page = self.call('GET', self.connect_path)
        self.assertEqual(response.status, 200)
        self.assertIn('The ForeverLink addon isn’t installed', page)
        self.install_addon(game)
        response, page = self.call('GET', self.connect_path)
        self.assertEqual(response.status, 200)
        self.assertIn('<h1>Log in so ForeverLink can read your character</h1>', page)
        self.assertIn(f'<meta http-equiv="refresh" content="5;url={self.connect_path}">', page)
        self.assertNotIn('Allow and connect', page)
        self.assertEqual(cloud.calls, [], 'waiting for a save sends nothing to Cloud')
        self.save_player(game, 'FixtureA', 'Demohunter', 60, 'HUNTER')
        _, page = self.call('GET', self.connect_path)
        cloud.expired = True
        for response, page, expired, restart in (
            (*self.connect_post(self.connect_body(page)), 'This request expired.',
             'Go back to your AI app and click Connect again.'),
            (*self.call('GET', self.connect_path, {'Accept-Language': 'zh-CN'}), '此请求已过期。',
             '回到 AI 应用重新点连接。'),
        ):
            self.assertEqual(response.status, 404)
            self.assertIn(expired, page)
            self.assertIn(restart, page)
            self.assertNotRegex(page, r'<(?:a|button)\b')
        self.assertEqual(cloud.enrollments, 1)
        self.assertFalse(any(method == 'PUT' for method, *_ in cloud.calls))

    def test_connect_works_when_this_computer_clock_is_wrong(self):
        game = self.prepare_approval(shortcut=False)
        cloud = self.connect_fixture()
        self.save_player(game, 'FixtureA', 'Demohunter', 60, 'HUNTER')
        # A PC three hours fast sees Cloud three hours behind, and the other way round.
        for hours, request in ((-3, 'c' * 22), (3, 'd' * 22)):
            with self.subTest(hours=hours):
                cloud.clock_offset = timedelta(hours=hours)
                self.connect_path = self.start_connect(request)
                response, page = self.call('GET', self.connect_path)
                self.assertEqual(response.status, 200)
                self.assertIn('Allow and connect', page)
                self.assertEqual(self.connect_post(self.connect_body(page))[0].status, 200)
                self.assertLessEqual(self.server.connected[request], time.time() + 600)

    def test_each_page_shows_the_one_step_that_is_missing(self):
        game = self.prepare_approval()
        self.connect_path = self.start_connect()

        def titles(expected):
            for path in ('/pair', self.connect_path):
                _, page = self.call('GET', path)
                self.assertIn(f'<h1>{expected}</h1>', page, path)
                self.assertEqual(page.count('http-equiv="refresh"'), 1, path)
                self.assertNotRegex(page, 'Allow and connect|Get pairing code|ForeverLink Cloud will sync')

        titles('The ForeverLink addon isn’t installed')
        self.install_addon(game)
        titles('Log in so ForeverLink can read your character')
        saved = game / 'WTF/Account/FixtureA/SavedVariables'
        saved.mkdir(parents=True)
        other = saved / 'Other.lua'
        other.write_text('Other = {}')
        os.utime(other, (900, 900))
        titles('Log in so ForeverLink can read your character')
        os.utime(other, (1100, 1100))
        titles('Quit WoW completely, then reopen it')
        (saved / 'ForeverLink.lua').write_text('ForeverLinkDB = {}')
        titles('Log in so ForeverLink can read your character')
        game.rename(game.with_name('moved'))
        titles('WoW Forever wasn’t found')

    def test_waiting_page_keeps_checking_while_another_page_approves(self):
        self.install_addon(self.prepare_approval())
        path = self.start_connect()
        with pair_page.file_lock(self.server.settings_lock):
            response, page = self.call('GET', path)
        self.assertEqual(response.status, 409)
        self.assertIn(f'content="5;url={path}"', page)

    def test_allow_waits_for_another_page_that_is_loading(self):
        game = self.prepare_approval(shortcut=False)
        self.connect_fixture()
        self.save_player(game, 'FixtureA', 'Demohunter', 60, 'HUNTER')
        self.connect_path = self.start_connect()
        body = self.connect_body(self.call('GET', self.connect_path)[1])
        with ThreadPoolExecutor(1) as pool:
            with pair_page.file_lock(self.server.settings_lock):
                approval = pool.submit(self.connect_post, body)
                time.sleep(0.3)
                self.assertFalse(approval.done())
            self.assertEqual(approval.result(timeout=5)[0].status, 200)

    def test_damaged_settings_do_not_take_the_connect_page_down(self):
        for damaged in ('[]', '{"wow_dir": "~nosuchuser/game"}', '{"wow_dir": 5}', '{'):
            self.settings.write_text(damaged)
            self.open_connect('/connect')

    def test_language_follows_the_game_then_the_player_choice(self):
        game = self.prepare_approval()
        self.install_addon(game)
        path = self.start_connect()
        (game / 'WTF').mkdir()
        (game / 'WTF/Config.wtf').write_text('SET textLocale "enUS"\n')
        for page_path in ('/', path):
            self.assertIn('lang="zh-CN"', self.call('GET', page_path, {'Accept-Language': 'zh-CN'})[1])
            self.assertIn('<html lang="en">', self.call('GET', page_path, {'Accept-Language': 'en'})[1])
        (game / 'WTF/Config.wtf').write_text('SET textLocale "zhCN"\n')
        pages = ('/', '/pair', path)
        for page_path in pages:
            _, page = self.call('GET', page_path, {'Accept-Language': 'en'})
            self.assertIn('<html lang="zh-CN">', page)
            self.assertEqual(page.count('<select data-act="language"'), page_path == '/')  # One place to change it.
        response, _ = self.call('GET', '/?lang=en')
        self.assertEqual((response.status, response.getheader('Location')), (303, '/'))
        self.server.sessions[self.cookie.split('=', 1)[1]].pop('lang')
        for page_path in (*pages, self.start_connect('T' * 22)):  # Kept for every page and every later window.
            self.assertIn('<html lang="en">', self.call('GET', page_path, {'Accept-Language': 'zh-CN'})[1])
        self.settings.with_name('language').unlink()
        for bad in ('&lang=en', '&lang=fr', '&lang=en&next=//other.example', '&lang=en%0d%0aX: y'.replace(' ', '%20')):
            self.assertEqual(self.call('GET', path + bad)[0].status, 400, bad)
        # Without a session the public page only changes its own text.
        response, page = self.call('GET', '/?lang=zh', {'Cookie': ''})
        self.assertEqual(response.status, 200)
        self.assertIn('<html lang="zh-CN">', page)
        self.assertNotIn('<form', page)

    def test_two_open_connect_pages_work_and_cannot_act_for_each_other(self):
        game = self.prepare_approval(shortcut=False)
        cloud = self.connect_fixture()
        self.save_player(game, 'FixtureA', 'Demohunter', 60, 'HUNTER')
        _, _ = self.open_connect()
        cookie_a, start_a = self.connect_cookie, self.start_body('A' * 22)
        _, _ = self.open_connect()
        cookie_b, start_b = self.connect_cookie, self.start_body('B' * 22)
        self.assertNotEqual(cookie_a.split('=')[0], cookie_b.split('=')[0])
        # The browser sends both cookies. Each landing still opens only its own request.
        self.connect_cookie = f'{cookie_a}; {cookie_b}'
        path_a, path_b = (self.connect_post(body, path=CONNECT_START)[0].getheader('Location') for body in (start_a, start_b))
        self.assertNotEqual(path_a, path_b)
        self.assertEqual(self.connect_post(start_a.replace(b'A' * 22, b'B' * 22), path=CONNECT_START)[0].status, 403)
        body_a, body_b = (self.connect_body(self.call('GET', path)[1]) for path in (path_a, path_b))
        # A ticket from one page never approves the other page's request.
        for path, body in ((path_a, body_b), (path_b, body_a)):
            self.assertEqual(self.connect_post(body, path=path)[0].status, 403)
        # A page also needs its own cookie, under any of the accepted names.
        for path, body, cookie in ((path_a, body_a, cookie_b), (path_b, body_b, cookie_a)):
            self.assertEqual(self.connect_post(body, path=path, headers={'Cookie': cookie})[0].status, 403)
            self.assertEqual(self.call('GET', path, {'Cookie': cookie})[0].status, 403)
        self.assertNotIn('/v1/connect/approve', [row[1] for row in cloud.calls])
        for path, body in ((path_a, body_a), (path_b, body_b)):
            self.assertEqual(self.connect_post(body, path=path)[0].status, 200)
        self.assertEqual([row[3]['request_id'] for row in cloud.calls if row[1] == '/v1/connect/approve'],
                         ['A' * 22, 'B' * 22])

    def test_connect_cookies_stay_bounded(self):
        names = set()
        for _ in range(20):
            self.open_connect()
            names.add(self.connect_cookie.split('=')[0])
        self.assertEqual(names, set(pair_page.CONNECT_COOKIES))
        self.assertEqual(len(names), 8)

    def test_expired_connect_cookie_cannot_start_review_or_approve(self):
        game = self.prepare_approval(shortcut=False)
        cloud = self.connect_fixture()
        self.save_player(game, 'FixtureA', 'Demohunter', 60, 'HUNTER')
        self.connect_path = self.start_connect()
        _, page = self.call('GET', self.connect_path)
        body = self.connect_body(page)
        self.server.connect_sessions[self.connect_cookie.split('=', 1)[1]]['until'] = 0
        self.assertEqual(self.connect_post(self.start_body(), path=CONNECT_START)[0].status, 403)
        self.assertEqual(self.connect_post(body)[0].status, 403)
        response, page = self.call('GET', self.connect_path, {'Accept-Language': 'zh-CN'})
        self.assertEqual(response.status, 403)
        self.assertIn('回到 AI 应用重新点连接。', page)
        self.assertNotRegex(page, r'<(?:a|button)\b')
        self.assertFalse(any(method == 'PUT' for method, *_ in cloud.calls))

    def test_connect_chooses_even_with_an_active_account_and_binds_request_and_session(self):
        game = self.prepare_approval()
        from forever_config import save_account_settings
        data = json.loads(self.settings.read_text())
        save_account_settings(self.settings, data, game, 'FixtureB')
        data['cloud_token'] = TOKEN
        self.settings.write_text(json.dumps(data))
        cloud = self.connect_fixture()
        self.save_player(game, 'FixtureA', 'Demohunter', 60, 'HUNTER', 100)
        self.save_player(game, 'FixtureB', 'DemoMage', 45, 'MAGE', 200)
        self.connect_path = self.start_connect()
        response, page = self.call('GET', self.connect_path, {'Accept-Language': 'zh-CN'})
        self.assertEqual(response.status, 200)
        self.assertEqual(len(re.findall(r'<input type="radio" name="preview"', page)), 2)
        self.assertNotRegex(page, r'<input type="radio"[^>]*\bchecked')
        self.assertIn('选择你的魔兽账号文件夹', page)
        self.assertIn('Demohunter · 60 级 · 猎人', page)
        self.assertIn('DemoMage · 45 级 · 法师', page)
        body = self.connect_body(page)
        original_cookie = self.connect_cookie
        other_request = self.start_connect(request='T' * 22)
        self.call('GET', other_request)
        self.assertEqual(self.connect_post(body, path=other_request)[0].status, 403)
        self.assertEqual(self.connect_post(body)[0].status, 403)
        self.connect_cookie = original_cookie
        self.assertEqual(self.connect_post(body, headers={'Origin': 'https://other.example'})[0].status, 403)
        self.assertEqual(self.connect_post(body, headers={'Origin': f'http://localhost:{self.port}'})[0].status, 403)
        self.assertEqual(self.connect_post(body, headers={'Sec-Fetch-Site': 'cross-site'})[0].status, 403)
        self.assertEqual(self.connect_post(body, host='other.example')[0].status, 403)
        self.assertEqual(self.call('GET', self.connect_path, host='other.example')[0].status, 403)

        from companion import run
        captures = []

        def capture(_game, _origin, _state, *, player, token, stop_capture, **_kwargs):
            captures.append((player.name, token))
            self.assertFalse(stop_capture())
            if len(captures) == 2:
                raise KeyboardInterrupt
            self.assertEqual(self.connect_post(body)[0].status, 200)
            self.assertTrue(stop_capture())

        with patch('companion.register_stack_dump'), patch('pair_page.serve_in_background'), \
                patch('companion.refresh_snapshot', return_value=False), patch('companion.live.run', side_effect=capture):
            with self.assertRaises(KeyboardInterrupt):
                run(SimpleNamespace(config=self.settings, local=False, once=False, autostart_log=None))
        self.assertEqual(captures, [('DemoMage', TOKEN), ('Demohunter', TOKEN + '1')])
        upload, = [row for row in cloud.calls if row[1] == '/snapshot']
        self.assertEqual(upload[2], 'Bearer ' + TOKEN + '1')
        player = first_player(load_config(self.settings))[1]
        self.assertEqual(player.name, 'Demohunter')
        self.assertEqual([(char['id'], char['name']) for char in upload[3]['characters']], [(player.id, player.name)])

    def test_connect_rechecks_the_save_and_requires_204_even_on_retry(self):
        game = self.prepare_approval()
        cloud = self.connect_fixture()
        self.save_player(game, 'FixtureA', 'Demohunter', 60, 'HUNTER')
        self.connect_path = self.start_connect()
        _, page = self.call('GET', self.connect_path)
        self.save_player(game, 'FixtureA', 'Replacement', 45, 'MAGE')
        response, page = self.connect_post(self.connect_body(page))
        self.assertEqual(response.status, 409)
        self.assertIn('character changed', page)
        self.assertFalse(any(method == 'PUT' for method, *_ in cloud.calls))
        cloud.upload_status = 200
        _, page = self.call('GET', self.connect_path)
        response, _ = self.connect_post(self.connect_body(page))
        self.assertEqual(response.status, 502)
        self.assertNotIn('/v1/connect/approve', [row[1] for row in cloud.calls])
        self.assertTrue(json.loads(self.settings.read_text())['account_pending'])
        cloud.upload_status = 204
        _, page = self.call('GET', self.connect_path)
        self.assertEqual(self.connect_post(self.connect_body(page))[0].status, 200)
        self.assertEqual(cloud.enrollments, 1)

    def test_connect_persists_and_uses_the_replacement_snapshot_bearer(self):
        game = self.prepare_approval()
        cloud = self.connect_fixture()
        prefix = f"u.{'a' * 22}.-.{'b' * 43}"
        cloud.enrollment_token = prefix + '.old.' + 'c' * 43
        cloud.renewed_token = prefix + '.new.' + 'd' * 43
        self.save_player(game, 'FixtureA', 'Demohunter', 60, 'HUNTER')
        self.connect_path = self.start_connect()
        _, page = self.call('GET', self.connect_path)
        self.assertEqual(self.connect_post(self.connect_body(page))[0].status, 200)
        self.assertEqual(cloud.calls[-2][2], 'Bearer ' + cloud.enrollment_token)
        self.assertEqual(cloud.calls[-1][2], 'Bearer ' + cloud.renewed_token)
        self.assertEqual(load_config(self.settings).write_token, cloud.renewed_token)

    def test_reinstalled_account_shows_connected_and_approves_connect_without_reenrolling(self):
        from installer.foreverlink_setup import prepare_config

        game = self.prepare_approval().resolve()
        self.save_player(game, 'FixtureA', 'Demohunter', 60, 'HUNTER')
        settings = json.loads(self.settings.read_text(encoding='utf-8'))
        settings.pop('account_pending')
        settings.update(wow_dir=str(game), account='FixtureA', cloud_token=TOKEN,
                        cloud_scope=account_scope(settings, game, 'FixtureA'))
        self.settings.write_text(json.dumps(settings), encoding='utf-8')
        with patch('installer.foreverlink_setup.previous_cloud_connection',
                   side_effect=AssertionError('Reinstall should retain the current settings')), \
                patch('installer.foreverlink_setup.pause_existing_companion',
                      side_effect=AssertionError('Reinstall should not pause this companion')):
            self.assertEqual(prepare_config(self.settings, game, choose=False, recovery=None), True)
        origin = f'http://127.0.0.1:{self.port}'
        link = 'https://cloud.fixture.example/link?t=synthetic-existing-account'
        with patch('cloud_client.cloud_request', return_value={'link_url': link}) as remote, \
                redirect_stdout(io.StringIO()) as output, redirect_stderr(io.StringIO()) as errors:
            for locale, status in (('en', 'ForeverLink Cloud connected'), ('zh', 'ForeverLink Cloud 已连接')):
                _, page = self.call('GET', '/pair', {'Accept-Language': locale})
                self.assertIn(f'role="status">{status}', page)
                self.assertIn('action="/code"', page)
                self.assertNotIn('action="/approve"', page)
                self.assertNotIn(TOKEN, page)
            stale = urlencode({'preview': 'stale-preview', 'account': 'FixtureA', 'action': 'open'}).encode()
            response, _ = self.call('POST', '/approve', {'Origin': origin}, body=stale)
            self.assertEqual(response.getheader('Location'), pair_page.APPROVAL_STATUS)
            remote.assert_not_called()
            response, _ = self.press('/link')
            self.assertEqual(response.getheader('Location'), link)
            remote.assert_called_once_with('https://cloud.fixture.example', '/v1/links', 'POST', TOKEN)
        self.assertNotIn(TOKEN, output.getvalue() + errors.getvalue())

        cloud = self.connect_fixture()
        self.connect_path = self.start_connect()
        response, page = self.call('GET', self.connect_path)
        self.assertEqual(response.status, 200)
        self.assertIn('Demohunter · Level 60 · Hunter', page)
        response, result = self.connect_post(self.connect_body(page))
        self.assertEqual(response.status, 200)
        self.assertIn(f'action="{cloud.origin}/connect/finish"', result)
        self.assertEqual([(method, path, bearer) for method, path, bearer, _ in cloud.calls], [
            ('POST', '/v1/connect/request', 'Bearer ' + TOKEN),
            ('POST', '/v1/connect/request', 'Bearer ' + TOKEN),
            ('PUT', '/snapshot', 'Bearer ' + TOKEN),
            ('POST', '/v1/connect/approve', 'Bearer ' + TOKEN),
        ])
        self.assertEqual(cloud.enrollments, 0)
        self.assertEqual(json.loads(self.settings.read_text(encoding='utf-8')), settings)

    def test_fresh_install_waits_for_a_save_then_supports_the_pairing_code_fallback(self):
        game = self.prepare_approval()
        self.install_addon(game)
        origin = f'http://127.0.0.1:{self.port}'
        calls = []

        def remote(_origin, path, method, token=None):
            self.assertEqual(_origin, 'https://cloud.fixture.example')
            calls.append((path, method, token))
            settings = json.loads(self.settings.read_text(encoding='utf-8'))
            if path == '/v1/accounts':
                self.assertIn('account_pending', settings)
                return {'upload_token': TOKEN}
            self.assertEqual((path, method, token), ('/v1/pairing', 'POST', TOKEN))
            self.assertNotIn('account_pending', settings)
            return MINTED

        def upload(config, player, **kwargs):
            self.assertEqual((config.account, config.write_token, player.name), ('FixtureA', TOKEN, 'Demohunter'))
            self.assertIn('account_pending', json.loads(self.settings.read_text(encoding='utf-8')))
            calls.append(('upload', player.name))

        with patch('cloud_client.cloud_request', side_effect=remote), patch('pair_page.refresh', create=True, side_effect=upload):
            _, page = self.call('GET', '/pair')
            self.assertIn('<h1>Log in so ForeverLink can read your character</h1>', page)
            self.assertIn('quit it completely and reopen it first', page)
            self.assertNotIn('Get pairing code', page)
            _, chinese = self.call('GET', '/pair', {'Accept-Language': 'zh'})
            self.assertIn('<h1>登录游戏，让 ForeverLink 读取角色</h1>', chinese)
            self.assertIn('http-equiv="refresh" content="5;url=/pair"', page)
            self.save_player(game, 'FixtureA', 'Demohunter', 42, 'HUNTER')
            (game / 'WTF/Account/SavedVariables').mkdir()
            _, page = self.call('GET', '/pair')
            self.assertIn('Add ForeverLink in ChatGPT or another AI app and click Connect.', page)
            self.assertIn('Get pairing code', page)
            self.assertRegex(page, r'<button class="primary"[^>]*value="code">')
            self.assertNotIn('Waiting for a save', page)
            self.assertNotIn('setInterval', page)
            for value in ('FixtureA', 'Demohunter', '42', 'Hunter'):
                self.assertIn(value, page)
            body = self.approval_body(page, 'FixtureA', 'code')
            self.assertEqual(self.call('POST', '/approve', {'Origin': 'https://other.example'}, body=body)[0].status, 403)
            self.assertEqual(calls, [])
            response, _ = self.call('POST', '/approve', {'Origin': origin}, body=body)
            self.assertEqual(response.status, 303)
            location = response.getheader('Location')
            self.assertTrue(location.startswith('/?m='))
            self.assertNotIn(MINTED['pairing_code'], location)
            _, page = self.call('GET', location)
            self.assertIn('<div class="code" id="code">ABCD2345</div>', page)
            self.assertEqual(calls, [
                ('/v1/accounts', 'POST', None), ('upload', 'Demohunter'), ('/v1/pairing', 'POST', TOKEN),
            ])
            self.assertEqual(first_player(load_config(self.settings))[1].name, 'Demohunter')
            duplicate, _ = self.call('POST', '/approve', {'Origin': origin}, body=body)
            self.assertEqual(duplicate.getheader('Location'), pair_page.APPROVAL_STATUS)

    def test_two_accounts_choose_and_redirect_without_displaying_a_link(self):
        game = self.prepare_approval()
        self.save_player(game, 'Fixture & A', 'Fixture Hunter', 42, 'HUNTER')
        self.save_player(game, 'FixtureB', 'Fixture Mage', 26, 'MAGE', at=200)
        (game / 'WTF/Account/FixtureWaiting').mkdir()
        origin = f'http://127.0.0.1:{self.port}'
        url = 'https://cloud.fixture.example/link?t=fixture-one-time'
        with patch('cloud_client.cloud_request', side_effect=[{'upload_token': TOKEN}, {'link_url': url}]) as remote, \
                patch('pair_page.refresh', create=True) as upload:
            _, page = self.call('GET', '/pair', {'Accept-Language': 'zh'})
            for text in ('Fixture &amp; A', 'FixtureB', 'Fixture Hunter', 'Fixture Mage', '获取配对码'):
                self.assertIn(text, page)
            self.assertIn('等待角色存档', page)
            self.assertIn('完全退出再重新启动', page)
            self.assertEqual(re.findall(r'type="radio" name="account" value="([^"]+)" required>', page),
                             ['FixtureB', 'Fixture &amp; A'])
            self.assertIn('<span class="account-name">Fixture Mage · 26 级 · 法师</span>', page)
            self.assertIn('<span class="account-details">FixtureB</span>', page)
            self.assertRegex(page, r'<button class="primary"[^>]*value="code" disabled>')
            response, _ = self.call('POST', '/approve', {'Origin': origin},
                                    body=self.approval_body(page, 'FixtureB', 'copy'))
            self.assertEqual(response.status, 303)
            self.assertEqual(response.getheader('Location'), url)
            self.assertNotIn(url, self.call('GET', '/pair')[1])
            self.assertEqual(upload.call_args.args[1].name, 'Fixture Mage')
            self.assertEqual(remote.call_count, 2)

    def test_switch_revokes_the_previous_scope_before_enrolling_the_new_one(self):
        from forever_config import save_account_settings

        game = self.prepare_approval()
        self.save_player(game, 'FixtureA', 'Fixture Hunter', 42, 'HUNTER')
        self.save_player(game, 'FixtureB', 'Fixture Mage', 26, 'MAGE')
        data = json.loads(self.settings.read_text(encoding='utf-8'))
        data.pop('account_pending')
        data.update(account='FixtureA', cloud_token=TOKEN)
        save_account_settings(self.settings, data, game, None, 'choice')
        new_token = 'new-fixture-scope-'.ljust(64, 'y')
        url = 'https://cloud.fixture.example/link?t=fixture-new-scope'
        origin = f'http://127.0.0.1:{self.port}'
        _, page = self.call('GET', '/pair')
        with patch('cloud_client.cloud_request', side_effect=[
            None, {'upload_token': new_token}, {'link_url': url},
        ]) as remote, patch('pair_page.refresh') as upload:
            response, _ = self.call('POST', '/approve', {'Origin': origin},
                                    body=self.approval_body(page, 'FixtureB'))
        self.assertEqual(response.getheader('Location'), url)
        self.assertEqual([call.args[1:] for call in remote.call_args_list], [
            ('/v1/accounts/me/revoke-connections', 'POST', TOKEN),
            ('/v1/accounts', 'POST'), ('/v1/links', 'POST', new_token),
        ])
        self.assertEqual(upload.call_args.args[0].write_token, new_token)
        active = json.loads(self.settings.read_text(encoding='utf-8'))
        self.assertEqual((active['account'], active['cloud_token']), ('FixtureB', new_token))

    def test_approval_retry_reuses_enrollment_and_waits_for_a_successful_upload(self):
        game = self.prepare_approval()
        self.save_player(game, 'FixtureA', 'Fixture Hunter', 42, 'HUNTER')
        origin = f'http://127.0.0.1:{self.port}'
        url = 'https://cloud.fixture.example/link?t=fixture-one-time'
        with patch('cloud_client.cloud_request', side_effect=[
            {'upload_token': TOKEN}, {}, {'link_url': url},
        ]) as remote, patch('pair_page.refresh', side_effect=[TimeoutError(), None]):
            _, page = self.call('GET', '/pair')
            failed, _ = self.call('POST', '/approve', {'Origin': origin}, body=self.approval_body(page, 'FixtureA'))
            self.assertTrue(failed.getheader('Location').startswith('/?m='))
            still_pending = json.loads(self.settings.read_text(encoding='utf-8'))
            self.assertIn('account_pending', still_pending)
            self.assertNotIn('cloud_token', still_pending)
            _, retry = self.call('GET', failed.getheader('Location'))
            self.assertIn('Get pairing code', retry)
            self.assertNotIn(pair_page.TEXT['en']['choose_failed'], retry)
            response, _ = self.call('POST', '/approve', {'Origin': origin}, body=self.approval_body(retry, 'FixtureA'))
            self.assertEqual(response.getheader('Location'), url)
        self.assertEqual([call.args[1:3] for call in remote.call_args_list], [
            ('/v1/accounts', 'POST'), ('/v1/pairing', 'GET'), ('/v1/links', 'POST'),
        ])

    def test_duplicate_approval_recovers_after_the_first_browser_disconnects(self):
        game = self.prepare_approval()
        self.save_player(game, 'FixtureA', 'Demohunter', 42, 'HUNTER')
        origin = f'http://127.0.0.1:{self.port}'
        url = 'https://cloud.fixture.example/link?t=fixture-one-time'
        retry_url = 'https://cloud.fixture.example/link?t=fixture-reissued'
        started, release = threading.Event(), threading.Event()
        end_headers = pair_page.Handler.end_headers

        def upload(*_args, **_kwargs):
            started.set()
            self.assertTrue(release.wait(5))

        def disconnect(handler):
            if handler.path == '/approve' and f'Location: {url}\r\n'.encode() in handler._headers_buffer:
                raise BrokenPipeError()
            return end_headers(handler)

        with patch('cloud_client.cloud_request', side_effect=[
            {'upload_token': TOKEN}, {'link_url': url}, {'link_url': retry_url},
        ]) as remote, patch('pair_page.refresh', side_effect=upload) as refresh, \
                patch.object(pair_page.Handler, 'end_headers', disconnect), ThreadPoolExecutor(1) as worker:
            _, page = self.call('GET', '/pair')
            self.assertIn('data-approving="Approving…"', page)
            body = self.approval_body(page, 'FixtureA')
            first = worker.submit(self.call, 'POST', '/approve', {'Origin': origin}, body=body)
            try:
                self.assertTrue(started.wait(5))
                duplicate, _ = self.call('POST', '/approve', {'Origin': origin}, body=body)
                self.assertEqual(duplicate.status, 303)
                status_url = duplicate.getheader('Location')
                self.assertEqual(status_url, pair_page.APPROVAL_STATUS)
                _, waiting = self.call('GET', status_url, {'Accept-Language': 'zh'})
                self.assertIn('<p role="status">正在批准…</p>', waiting)
                self.assertIn('http-equiv="refresh" content="2"', waiting)
                self.assertNotIn(pair_page.TEXT['zh']['choose_failed'], waiting)
            finally:
                release.set()
            with self.assertRaises(http.client.RemoteDisconnected):
                first.result(timeout=5)

            late, _ = self.call('POST', '/approve', {'Origin': origin}, body=body)
            self.assertEqual((late.status, late.getheader('Location')), (303, status_url))
            _, approved = self.call('GET', status_url)
            self.assertIn('WoW account approved', approved)
            self.assertIn('Get pairing code', approved)
            self.assertNotIn(pair_page.TEXT['en']['choose_failed'], approved)
            self.assertNotIn('http-equiv="refresh"', approved)
            linked, _ = self.press('/link')
            self.assertEqual((linked.status, linked.getheader('Location')), (303, retry_url))

        refresh.assert_called_once()
        self.assertEqual(first_player(load_config(self.settings))[1].name, 'Demohunter')
        self.assertEqual([call.args[1:3] for call in remote.call_args_list],
                         [('/v1/accounts', 'POST'), ('/v1/links', 'POST'), ('/v1/links', 'POST')])

    def test_button_mints_a_code_and_the_page_shows_it_with_copy(self):
        self.authorize()
        with patch('cloud_client.cloud_request', return_value=MINTED):
            empty, page = self.call('GET', '/pair')
            self.assertEqual(empty.status, 200)
            self.assertIn('Get pairing code', page)
            self.assertIn('Approve on this computer', page)
            self.assertIn("form-action 'self';", empty.getheader('Content-Security-Policy'))
            self.assertNotIn('https:', empty.getheader('Content-Security-Policy'))
            self.assertIn("frame-ancestors 'none'", empty.getheader('Content-Security-Policy'))
            self.assertEqual(empty.getheader('X-Frame-Options'), 'DENY')
            moved, _ = self.press()
        self.assertEqual(moved.status, 303)
        shown, page = self.call('GET', moved.getheader('Location'))
        self.assertIn('<div class="code" id="code">ABCD2345</div>', page)
        self.assertIn('Connects 6 more apps until', page)
        nonce = shown.getheader('Content-Security-Policy').split("'nonce-")[1].split("'")[0]
        self.assertIn(f'<script nonce="{nonce}">', page)
        self.assertNotIn(TOKEN, page)
        with patch('cloud_client.cloud_request', return_value=status()):
            _, again = self.call('GET', '/pair', {'Accept-Language': 'zh-CN,zh;q=0.9'})
        self.assertIn('ABCD2345', again)
        self.assertIn('还可以连接 4 个应用', again)
        self.assertNotIn('已连接的应用：2', again)

    def test_public_page_and_ping_need_no_ticket_but_pairing_needs_a_session(self):
        with patch('pair_page.pairing') as pairing, patch('pair_page.link_browser') as link:
            self.assertEqual(self.call('GET', '/')[0].status, 200)
            self.assertEqual(self.call('GET', '/ping')[0].status, 204)
            own = {'Origin': f'http://127.0.0.1:{self.port}'}
            for action in ('code', 'new', 'link'):
                self.assertEqual(self.call('POST', '/' + action, own)[0].status, 403)
        pairing.assert_not_called()
        link.assert_not_called()

    def test_expired_local_session_cannot_show_or_mint_codes(self):
        self.authorize()
        self.server.sessions[self.cookie.split('=', 1)[1]]['until'] = 0
        with patch('pair_page.pairing') as pairing:
            self.assertNotIn('Get pairing code', self.call('GET', '/')[1])
            self.assertEqual(self.press('/new')[0].status, 403)
        pairing.assert_not_called()

    def test_other_sites_and_rebound_hosts_are_refused(self):
        self.authorize()
        with patch('cloud_client.cloud_request', side_effect=AssertionError('no Cloud request')):
            for headers in ({'Origin': 'https://evil.example'}, {'Origin': 'null'}, {'Origin': ''},
                            {'Sec-Fetch-Site': 'cross-site'}):
                response, _ = self.press(headers=headers)
                self.assertEqual(response.status, 403, headers)
            response, _ = self.call('POST', '/code', {})
            self.assertEqual(response.status, 403)
            response, _ = self.call('GET', '/', host=f'rebind.example:{self.port}')
            self.assertEqual(response.status, 403)
            response, _ = self.call('POST', '/code', {'Origin': f'http://rebind.example:{self.port}'},
                                    host=f'rebind.example:{self.port}')
            self.assertEqual(response.status, 403)
        self.assertNotIn('cloud_pairing', json.loads(self.settings.read_text(encoding='utf-8')))

    def test_failures_are_explained_in_plain_words(self):
        self.authorize()
        limited = HTTPError('https://cloud.invalid', 429, 'synthetic', {'Retry-After': '90'}, None)
        with patch('cloud_client.cloud_request', side_effect=limited), patch('sys.stderr', io.StringIO()):
            moved, _ = self.press()
        _, page = self.call('GET', moved.getheader('Location'))
        self.assertIn('Try again in 2 minutes', page)
        with patch('cloud_client.cloud_request', side_effect=TimeoutError()), patch('sys.stderr', io.StringIO()):
            moved, _ = self.press('/new', {'Accept-Language': 'zh'})
        _, page = self.call('GET', moved.getheader('Location'), {'Accept-Language': 'zh'})
        self.assertIn('无法连接 ForeverLink Cloud', page)
        self.settings.write_text(json.dumps({'mode': 'local'}))
        _, page = self.call('GET', '/pair')
        self.assertIn('Run ForeverLink Setup again from wowforeverlink.com', page)

    def test_link_button_sends_the_browser_to_a_one_time_cloud_link(self):
        self.authorize()
        url = 'https://mcp.wowforeverlink.com/link?t=synthetic-one-time-link'
        with patch('cloud_client.cloud_request', return_value={'link_url': url}) as remote:
            moved, _ = self.press('/link')
        self.assertEqual(moved.status, 303)
        self.assertEqual(moved.getheader('Location'), url)
        self.assertEqual(remote.call_args.args[1:3], ('/v1/links', 'POST'))
        with patch('cloud_client.cloud_request', return_value={'link_url': 'https://evil.example/link?t=x'}), \
                patch('sys.stderr', io.StringIO()):
            moved, _ = self.press('/link')
        self.assertTrue(moved.getheader('Location').startswith('/?m='))
        with patch('cloud_client.cloud_request', side_effect=AssertionError('no Cloud request')):
            self.assertEqual(self.press('/link', {'Origin': 'https://evil.example'})[0].status, 403)

    def test_ping_identifies_the_page(self):
        response, _ = self.call('GET', '/ping')
        self.assertEqual(response.status, 204)
        self.assertTrue(response.getheader('Server').startswith('ForeverLink'))
        self.assertEqual(self.call('GET', '/other')[0].status, 404)
        with patch('pair_page.HOST', '127.0.0.1'):
            self.assertTrue(pair_page.page_running(self.port))


class LinkCommandTests(Settings):
    def test_link_command_opens_the_browser_and_never_prints_the_link(self):
        url = 'https://mcp.wowforeverlink.com/link?t=synthetic-one-time-link'
        output = io.StringIO()
        with patch('sys.argv', ['companion.py', '--config', str(self.settings), '--link-browser']), \
                patch('cloud_client.cloud_request', return_value={'link_url': url}), \
                patch('webbrowser.open', return_value=True) as browser, redirect_stdout(output):
            from companion import main
            self.assertEqual(main(), 0)
        browser.assert_called_once_with(url)
        self.assertNotIn('synthetic-one-time-link', output.getvalue())
        self.assertIn('Allow read access', output.getvalue())


class AppWindowTests(Settings):
    """On Windows the local page gets a window of its own. Everything else stays with the default browser."""
    url = 'http://127.0.0.1:1/?ticket=synthetic'

    def open_page(self, platform='win32', edge=True, error=None, area=(1280, 752), **options):
        program = self.root / 'msedge.exe'
        program.touch()
        registry = SimpleNamespace(HKEY_CURRENT_USER=1, HKEY_LOCAL_MACHINE=2)

        def query(root, key):
            self.assertTrue(key.endswith('msedge.exe'))
            if not edge or root == 1:
                raise FileNotFoundError
            return f'"{program}"'
        registry.QueryValue = query
        with patch.dict('sys.modules', winreg=registry), patch.object(pair_page.sys, 'platform', platform), \
                patch.object(pair_page, 'launch_url', return_value=self.url), \
                patch.object(pair_page.processes, 'work_area', return_value=area), \
                patch.object(pair_page.subprocess, 'Popen', side_effect=error) as start, \
                patch.object(pair_page.webbrowser, 'open', return_value=True) as browser:
            self.assertEqual(pair_page.open_page(self.settings, serve=False, **options), 0)
        return [call.args[0] for call in start.call_args_list], [call.args[0] for call in browser.call_args_list]

    def test_windows_shows_the_page_in_its_own_window(self):
        started, browser = self.open_page()
        self.assertEqual(started, [[str(self.root / 'msedge.exe'), '--app=' + self.url, '--window-size=1176,752']])
        self.assertEqual(browser, [])

    def test_a_larger_screen_gets_a_larger_window(self):
        for area, size in {(1024, 728): '1024,728', (1366, 720): '1176,720', (1536, 824): '1179,802', (1920, 1032): '1472,989',
                           (2560, 1392): '1872,1244', (3840, 2112): '1872,1244'}.items():
            self.assertEqual(self.open_page(area=area)[0][0][-1], '--window-size=' + size, area)

    def test_the_browser_takes_over_without_edge(self):
        self.assertEqual(self.open_page(edge=False), ([], [self.url]))
        started, browser = self.open_page(error=OSError)
        self.assertEqual((len(started), browser), (1, [self.url]))

    def test_a_website_opens_in_the_default_browser(self):
        guide = 'https://wowforeverlink.com/guide'
        self.assertEqual(self.open_page(destination=guide), ([], [guide]))

    def test_other_systems_keep_the_browser(self):
        self.assertEqual(self.open_page('darwin'), ([], [self.url]))


class ShortcutTests(Settings):
    @unittest.skipIf(pair_page.os.name == 'nt', 'requires POSIX socket bind semantics')
    def test_mac_reports_an_occupied_port_in_both_languages(self):
        with socket.socket() as other:
            other.bind((pair_page.HOST, 0))
            other.listen()
            port = other.getsockname()[1]
            for serve in (False, True):
                for lang, expected in (('en', 'restart your Mac'), ('zh', '重启 Mac')):
                    with self.subTest(serve=serve, lang=lang), \
                            patch.object(pair_page.sys, 'platform', 'darwin'), \
                            patch.object(pair_page, 'launch_url', return_value=None), \
                            patch.object(pair_page, 'mac_language', return_value=lang), \
                            patch.object(pair_page.webbrowser, 'open') as browser, redirect_stderr(io.StringIO()) as output:
                        self.assertEqual(pair_page.open_page(self.settings, port, serve=serve), pair_page.PORT_BUSY)
                        self.assertIn(expected, output.getvalue())
                        self.assertIn(str(port), output.getvalue())
                        self.assertNotIn('not running yet', output.getvalue())
                        browser.assert_not_called()

    def test_mac_reports_when_the_pairing_port_is_free(self):
        with patch.object(pair_page.sys, 'platform', 'darwin'), \
                patch.object(pair_page, 'launch_url', return_value=None), redirect_stderr(io.StringIO()) as output:
            self.assertEqual(pair_page.open_page(self.settings, port=0, serve=False), 1)
        self.assertIn('not running yet', output.getvalue())

    def test_shortcuts_launch_the_local_helper_without_embedding_the_key(self):
        with patch('pair_page.windows_shortcut', side_effect=lambda target, args: target.write_text(str(args))) as win:
            mac = pair_page.create_shortcut(self.settings, 'darwin', self.root)
            self.assertEqual(mac.name, 'ForeverLink.app')
            mac = mac / 'Contents/MacOS/ForeverLink'
            self.assertTrue(mac.read_bytes().startswith(b'#!/bin/sh'))
            self.assertIn('--pair-page', mac.read_text(encoding='utf-8'))
            windows = pair_page.create_shortcut(self.settings, 'win32', self.root)
            self.assertEqual(windows.name, 'ForeverLink.lnk')
            self.assertIn('--pair-page', win.call_args.args[1])
            linux = pair_page.create_shortcut(self.settings, 'linux', self.root)
            key = self.root / 'pair-launch.key'
            for shortcut in (mac, windows, linux):
                self.assertNotIn(key.read_bytes(), shortcut.read_bytes())
            self.assertIn(b'Type=Application', linux.read_bytes())
            self.assertIn('Name=ForeverLink', linux.read_text().splitlines())
            if pair_page.os.name != 'nt':
                self.assertEqual(key.stat().st_mode & 0o777, 0o600)
            self.assertIsNone(pair_page.create_shortcut(self.settings, 'darwin', self.root / 'missing'))

    def test_an_icon_that_went_with_its_program_comes_back(self):
        exe, target = self.root / 'ForeverLink.exe', self.root / 'ForeverLink.lnk'
        make = lambda **options: pair_page.create_shortcut(self.settings, 'win32', self.root, executable=exe, **options)
        with patch('pair_page.windows_shortcut', side_effect=lambda target, args: target.write_text(str(args))):
            self.assertEqual(make(), target)
            target.unlink()
            self.assertIs(make(), True)
            self.assertFalse(target.exists(), 'the player deleted only the icon')
            self.assertEqual(make(repair=True), target)
            self.assertTrue(target.exists())

    @unittest.skipIf(pair_page.os.name == 'nt', 'Mac app link')
    def test_a_missing_mac_icon_comes_back_with_every_setup(self):
        app = self.root / 'Applications/ForeverLink.app'
        app.mkdir(parents=True)
        desktop = self.root / 'Desktop'
        desktop.mkdir()
        for _ in range(2):
            link = pair_page.create_shortcut(self.settings, 'darwin', desktop, executable=app)
            self.assertEqual(link.resolve(), app.resolve())
            link.unlink()


if __name__ == '__main__':
    unittest.main()
