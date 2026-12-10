"""ForeverLink Pairing: code reuse, the local page's host and origin checks, and the desktop shortcut."""
from contextlib import redirect_stdout
import http.client
import io
import json
from pathlib import Path
import re
import tempfile
import threading
import time
import unittest
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.parse import urlencode, urlsplit

from cloud_client import cloud_command, pairing
from forever_config import first_player, load_config
import pair_page

TOKEN = 'synthetic-upload-secret-'.ljust(64, 'x')
MINTED = {'pairing_code': 'ABCD2345', 'pairing_id': 'synthetic-pair01', 'expires_in': 1800, 'uses_left': 6,
          'active_connections': 0}


def status(pairing_id='synthetic-pair01', uses=4, expires=1500, connections=2):
    return {'pairing_id': pairing_id, 'uses_left': uses, 'expires_in': expires, 'active_connections': connections}


class Settings(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.settings = self.root / 'synthetic-settings.json'
        self.settings.write_text(json.dumps({'mode': 'cloud', 'cloud_token': TOKEN}))


class PairingReuseTests(Settings):
    def test_current_code_is_reused_while_cloud_still_accepts_it(self):
        with patch('cloud_client.cloud_request', side_effect=[MINTED, status()]) as remote:
            first = pairing(self.settings)
            second = pairing(self.settings)
        self.assertEqual([call.args[1:3] for call in remote.call_args_list],
                         [('/v1/pairing', 'POST'), ('/v1/pairing', 'GET')])
        self.assertEqual(first['code'], 'ABCD2345')
        self.assertEqual((second['code'], second['uses_left'], second['active_connections']), ('ABCD2345', 4, 2))
        saved = json.loads(self.settings.read_text())['cloud_pairing']
        self.assertEqual(saved['id'], 'synthetic-pair01')

    def test_spent_replaced_or_expired_codes_are_not_shown(self):
        with patch('cloud_client.cloud_request', return_value=MINTED):
            pairing(self.settings)
        for reply in (status(uses=0), status(pairing_id=None, uses=0, expires=0), status(pairing_id='synthetic-pair02')):
            with patch('cloud_client.cloud_request', return_value=reply):
                self.assertIsNone(pairing(self.settings, mint=False))
        data = json.loads(self.settings.read_text())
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
        self.assertNotIn('cloud_pairing', json.loads(self.settings.read_text()))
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
        self.assertNotIn('cloud_pairing', json.loads(self.settings.read_text()))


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

    def call(self, method, path, headers=None, host=None, body=b''):
        connection = http.client.HTTPConnection('127.0.0.1', self.port, timeout=5)
        self.addCleanup(connection.close)
        connection.putrequest(method, path, skip_host=True)
        connection.putheader('Host', host or f'127.0.0.1:{self.port}')
        session = {'Cookie': self.cookie} if getattr(self, 'cookie', None) else {}
        for key, value in {**session, **(headers or {})}.items():
            connection.putheader(key, value)
        connection.putheader('Content-Length', str(len(body)))
        connection.endheaders(body)
        response = connection.getresponse()
        return response, response.read().decode()

    def press(self, path='/code', headers=None):
        own = {'Origin': f'http://127.0.0.1:{self.port}', 'Sec-Fetch-Site': 'same-origin'}
        return self.call('POST', path, {**own, **(headers or {})})

    def test_pending_choice_needs_a_local_session_and_only_binds_the_selected_folder(self):
        game = self.root / '_forever_'
        home = game / 'WTF/Account'
        for folder in ('Fixture & A', 'FixtureB'):
            (home / folder / 'SavedVariables').mkdir(parents=True)
        settings = json.loads(self.settings.read_text())
        self.settings.write_text(json.dumps({**settings, 'wow_dir': str(game), 'account_pending': 'choice'}))
        origin = f'http://127.0.0.1:{self.port}'
        body = urlencode({'account': 'Fixture & A'}).encode()
        self.assertNotIn('Fixture', self.call('GET', '/')[1])
        self.assertEqual(self.call('POST', '/account', {'Origin': origin}, body=body)[0].status, 403)
        self.authorize()
        with patch('pair_page.pairing', return_value=None):
            _, page = self.call('GET', '/', {'Accept-Language': 'zh'})
            self.assertIn('选择你的魔兽账号文件夹', page)
            self.assertIn('<option value="Fixture &amp; A">Fixture &amp; A</option>', page)
            self.assertIn('<option value="" selected disabled>', page)
            self.assertEqual(self.call('POST', '/account', {'Origin': 'https://other.example'}, body=body)[0].status, 403)
            bad = self.call('POST', '/account', {'Origin': origin}, body=b'account=..%2FInjected')[0]
            self.assertIn('Could not save', self.call('GET', bad.getheader('Location'))[1])
            self.assertEqual(self.call('POST', '/account', {'Origin': origin}, body=body)[0].getheader('Location'), '/')
            self.assertIn('Waiting for your first save', self.call('GET', '/')[1])
        settings = json.loads(self.settings.read_text())
        self.assertEqual(settings['account'], 'Fixture & A')
        self.assertNotIn('cloud_token', settings)

        def save(account, name):
            player = json.dumps({'name': name, 'realm': 'SyntheticGroup'})
            (home / account / 'SavedVariables/ForeverLink.lua').write_text(
                'ForeverLinkDB = { last = { player = { t = 100, body = %s } } }' % json.dumps(player))

        save('FixtureB', 'FixtureOther')
        with self.assertRaisesRegex(ValueError, 'Waiting for the first save'):
            first_player(load_config(self.settings))
        save('Fixture & A', 'FixtureChosen')
        with self.assertRaisesRegex(ValueError, 'Approve'):
            first_player(load_config(self.settings))
        _, review = self.call('GET', '/')
        self.assertIn('WoW account folder: Fixture &amp; A. Character: FixtureChosen.', review)
        self.assertNotIn('Link this browser', review)
        ticket = re.search(r'name="preview" value="([^"]+)"', review)[1]
        approval = urlencode({'preview': ticket}).encode()
        self.assertEqual(self.call('POST', '/approve', {'Origin': origin}, body=approval)[0].getheader('Location'), '/')
        config, player = first_player(load_config(self.settings))
        self.assertEqual((config.account, player.name), ('Fixture & A', 'FixtureChosen'))

    def test_button_mints_a_code_and_the_page_shows_it_with_copy(self):
        self.authorize()
        with patch('cloud_client.cloud_request', return_value=MINTED):
            empty, page = self.call('GET', '/')
            self.assertEqual(empty.status, 200)
            self.assertIn('Link this browser', page)
            self.assertIn('Use a pairing code instead', page)
            self.assertIn("form-action 'self' https://mcp.wowforeverlink.com;", empty.getheader('Content-Security-Policy'))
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
            _, again = self.call('GET', '/', {'Accept-Language': 'zh-CN,zh;q=0.9'})
        self.assertIn('ABCD2345', again)
        self.assertIn('还可以连接 4 个应用', again)
        self.assertIn('已连接的应用：2', again)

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
            self.assertNotIn('Use a pairing code instead', self.call('GET', '/')[1])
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
        self.assertNotIn('cloud_pairing', json.loads(self.settings.read_text()))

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
        _, page = self.call('GET', '/')
        self.assertIn('Run ForeverLink setup and choose ForeverLink Cloud', page)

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


class ShortcutTests(Settings):
    def test_shortcuts_launch_the_local_helper_without_embedding_the_key(self):
        with patch('pair_page.windows_shortcut', side_effect=lambda target, args: target.write_text(str(args))) as win:
            mac = pair_page.create_shortcut(self.settings, 'darwin', self.root)
            self.assertEqual(mac.name, 'ForeverLink Pairing.command')
            self.assertTrue(mac.read_bytes().startswith(b'#!/bin/sh'))
            self.assertIn('--pair-page', mac.read_text())
            windows = pair_page.create_shortcut(self.settings, 'win32', self.root)
            self.assertEqual(windows.name, 'ForeverLink Pairing.lnk')
            self.assertIn('--pair-page', win.call_args.args[1])
            linux = pair_page.create_shortcut(self.settings, 'linux', self.root)
            key = self.root / 'pair-launch.key'
            for shortcut in (mac, windows, linux):
                self.assertNotIn(key.read_bytes(), shortcut.read_bytes())
            self.assertIn(b'Type=Application', linux.read_bytes())
            if pair_page.os.name != 'nt':
                self.assertEqual(key.stat().st_mode & 0o777, 0o600)
            self.assertIsNone(pair_page.create_shortcut(self.settings, 'darwin', self.root / 'missing'))


if __name__ == '__main__':
    unittest.main()
