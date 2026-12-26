from contextlib import nullcontext, redirect_stderr, redirect_stdout
import io
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import Mock, patch
from urllib.error import HTTPError, URLError
import urllib.request

from cloud_client import choose_cloud_origin, cloud_command
from companion import main
from forever_config import Config, DEFAULT_CLOUD_ORIGIN, LEGACY_CLOUD_ORIGIN, load_config
from live import CloudUploader
from sync import refresh

TOKEN = 'synthetic-upload-secret-'.ljust(64, 'x')


class CloudCompanionTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.settings = self.root / 'synthetic-settings.json'
        self.game = self.root / 'World of Warcraft/_forever_'
        self.game.joinpath('Interface/AddOns').mkdir(parents=True)

    def cloud(self, *blocked, seen=None):
        def respond(origin, path, method, token=None, **_):
            if seen is not None:
                seen.append((origin, path, method))
            if origin in blocked:
                raise URLError(ConnectionResetError('synthetic reset during the TLS handshake'))
            if token is None and path == '/v1/pairing':
                raise HTTPError(origin + path, 401, 'fixture', {}, None)
            if path == '/v1/accounts':
                return {'upload_token': TOKEN, 'live_interval_seconds': 60}
            return {'pairing_code': 'ABCD2345'}
        return patch('cloud_client.cloud_request', side_effect=respond)

    def test_new_registration_uses_the_original_host_when_the_network_cuts_the_custom_domain(self):
        self.settings.write_text(json.dumps({'wow_dir': str(self.game), 'mode': 'cloud'}))
        output, seen = io.StringIO(), []
        with self.cloud(DEFAULT_CLOUD_ORIGIN, seen=seen), redirect_stdout(output):
            self.assertEqual(cloud_command(self.settings, 'register'), 0)
        self.assertIn((LEGACY_CLOUD_ORIGIN, '/v1/accounts', 'POST'), seen)
        self.assertEqual(load_config(self.settings).origin, LEGACY_CLOUD_ORIGIN)
        self.assertIn(f'Add {LEGACY_CLOUD_ORIGIN}/mcp as a custom connector', output.getvalue())

    def test_cloud_host_is_only_chosen_once_and_only_when_the_other_one_answers(self):
        both = (DEFAULT_CLOUD_ORIGIN, LEGACY_CLOUD_ORIGIN)
        for data, blocked, wanted, probes in (
                ({}, (), None, 1), ({}, both, None, 2), ({}, both[:1], LEGACY_CLOUD_ORIGIN, 2),
                ({'cloud_origin': DEFAULT_CLOUD_ORIGIN}, both[:1], DEFAULT_CLOUD_ORIGIN, 0),
                ({'cloud_token': TOKEN}, both[:1], None, 0),
                ({'cloud_identities': {'fixture': {'cloud_token': TOKEN}}}, both[:1], None, 0),
                ({'cloud_connect_enrollment': {'cloud_token': TOKEN}}, both[:1], None, 0)):
            with self.subTest(data=list(data), blocked=blocked):
                data, seen = dict(data), []
                with self.cloud(*blocked, seen=seen):
                    choose_cloud_origin(self.settings, data)
                self.assertEqual((data.get('cloud_origin'), len(seen)), (wanted, probes))

    def test_saved_origin_is_kept_and_named_in_pairing_instructions(self):
        legacy = 'https://foreverlink-cloud.hubeiqiao.workers.dev'
        self.settings.write_text(json.dumps({'wow_dir': str(self.game), 'mode': 'cloud', 'cloud_origin': legacy,
                                             'cloud_token': TOKEN}))
        output = io.StringIO()
        with patch('cloud_client.cloud_request', side_effect=[{'pairing_code': 'ABCD2345', 'active_connections': 1}]) as remote, \
                redirect_stdout(output):
            self.assertEqual(cloud_command(self.settings, 'pair'), 0)
        self.assertEqual(remote.call_args.args[0], legacy)
        self.assertEqual(load_config(self.settings).origin, legacy)
        self.assertIn(f'Add {legacy}/mcp as a custom connector', output.getvalue())

    def test_registration_pairing_deletion_and_credential_file(self):
        self.settings.write_text(json.dumps({'wow_dir': str(self.game), 'mode': 'cloudflare',
                                             'worker_origin': 'https://self-host.example'}))
        created = {'account_id': 'synthetic-id', 'upload_token': TOKEN, 'live_interval_seconds': 60}
        initial = {'pairing_code': 'ABCD2345'}
        paired = {'pairing_code': 'EFGH6789', 'active_connections': 2}
        output = io.StringIO()
        with patch('cloud_client.origin_answers', return_value=True), \
                patch('cloud_client.cloud_request', side_effect=[created, initial, paired, None]) as remote, redirect_stdout(output):
            self.assertEqual(cloud_command(self.settings, 'register'), 0)
            config = load_config(self.settings)
            self.assertTrue(config.cloud)
            self.assertEqual(config.origin, DEFAULT_CLOUD_ORIGIN)
            self.assertEqual(DEFAULT_CLOUD_ORIGIN, 'https://mcp.wowforeverlink.com')
            self.assertEqual(config.cloud_live_interval, 60)
            self.assertTrue(config.write_token == TOKEN)
            self.assertNotIn(TOKEN, repr(config))
            self.assertIsNone(load_config(self.settings, local=True).origin)
            if os.name == 'posix':
                self.assertEqual(self.settings.stat().st_mode & 0o777, 0o600)
            self.assertEqual(cloud_command(self.settings, 'pair'), 0)
            self.assertEqual(cloud_command(self.settings, 'delete'), 0)
        self.assertEqual([call.args[1:3] for call in remote.call_args_list],
                         [('/v1/accounts', 'POST'), ('/v1/pairing', 'POST'),
                          ('/v1/pairing', 'POST'), ('/v1/accounts/me', 'DELETE')])
        self.assertIn('Pairing code: ABCD2345', output.getvalue())
        self.assertIn('Pairing code: EFGH6789', output.getvalue())
        self.assertIn('Active connections: 2', output.getvalue())
        self.assertIn('Add https://mcp.wowforeverlink.com/mcp as a custom connector in your AI app',
                      output.getvalue())
        self.assertIn('ForeverLink Pairing desktop shortcut', output.getvalue())
        self.assertNotIn(TOKEN, output.getvalue())
        after = json.loads(self.settings.read_text())
        self.assertNotIn('cloud_token', after)
        self.assertEqual(after['mode'], 'local')
        self.assertEqual(after['worker_origin'], 'https://self-host.example')

    def test_failed_deletion_keeps_local_credential_and_omits_remote_detail(self):
        previous = json.dumps({'mode': 'cloud', 'cloud_token': TOKEN})
        self.settings.write_text(previous)
        remote_error = HTTPError(DEFAULT_CLOUD_ORIGIN, 503, 'untrusted-fixture-detail', {}, None)
        errors = io.StringIO()
        with patch('cloud_client.cloud_request', side_effect=remote_error), redirect_stderr(errors):
            self.assertEqual(cloud_command(self.settings, 'delete'), 1)
        self.assertEqual(self.settings.read_text(), previous)
        self.assertIn('HTTP 503', errors.getvalue())
        self.assertNotIn('untrusted-fixture-detail', errors.getvalue())

    def test_account_id_cli_reads_only_the_id_from_current_or_legacy_settings(self):
        account = 'a' * 22
        signature = 's' * 43
        for version in ('v1.', ''):
            token = f"u.{account}.-.{'n' * 43}.{version}{signature}"
            saved = json.dumps({'cloud_token': token})
            self.settings.write_text(saved)
            output = io.StringIO()
            with patch('sys.argv', ['companion.py', '--config', str(self.settings), '--cloud-account-id']), \
                    patch('cloud_client.cloud_request') as remote, redirect_stdout(output):
                self.assertEqual(main(), 0)
            remote.assert_not_called()
            self.assertTrue(output.getvalue() == account + '\n', 'stdout contains only the account ID')
            self.assertTrue(self.settings.read_text() == saved, 'settings were read without modifying them')
        self.settings.write_text(json.dumps({'cloud_token': TOKEN}))
        output, errors = io.StringIO(), io.StringIO()
        with redirect_stdout(output), redirect_stderr(errors):
            self.assertEqual(cloud_command(self.settings, 'account-id'), 1)
        self.assertEqual(output.getvalue(), '')
        self.assertTrue(TOKEN not in errors.getvalue(), 'errors omit the saved credential')

    def test_rotation_cli_recovers_a_lost_response_without_exposing_a_token(self):
        self.settings.write_text(json.dumps({'mode': 'cloud', 'cloud_token': TOKEN}))
        next_token = 'synthetic-upload-replacement-'.ljust(64, 's')
        output = io.StringIO()
        errors = io.StringIO()
        with patch('sys.argv', ['companion.py', '--config', str(self.settings), '--rotate-cloud-token']), \
                patch('cloud_client.cloud_request', side_effect=[TimeoutError(), {'upload_token': next_token}]) as remote, \
                redirect_stdout(output), redirect_stderr(errors):
            self.assertEqual(main(), 1)
            self.assertEqual(main(), 0)
        self.assertEqual([call.args[1:3] for call in remote.call_args_list],
                         [('/v1/accounts/me/rotate', 'POST')] * 2)
        ids = [call.kwargs['idempotency_key'] for call in remote.call_args_list]
        self.assertTrue(ids[0] and ids[0] == ids[1])
        settings = json.loads(self.settings.read_text())
        self.assertTrue(settings['cloud_token'] == next_token)
        self.assertNotIn('cloud_rotation_id', settings)
        self.assertNotIn(TOKEN, output.getvalue() + errors.getvalue())
        self.assertNotIn(next_token, output.getvalue() + errors.getvalue())
        self.assertIn('Restart', output.getvalue())

    def test_cloud_live_interval_retries_and_closing_update(self):
        uploader = CloudUploader(DEFAULT_CLOUD_ORIGIN, lambda: TOKEN, self.root / 'market.sent', 30)
        requests = []
        def put(req, **_opts):
            requests.append(req.selector)
            if len(requests) == 3:
                raise HTTPError(req.full_url, 429, 'synthetic', {'Retry-After': '120'}, None)
            return nullcontext(Mock(status=204, headers={'X-ForeverLink-Live-Interval': '45'}))

        active = {'heartbeat': {'gameRunning': True}}
        closing = {'heartbeat': {'gameRunning': False}}
        uploader.open = put
        with patch('live.time.monotonic', return_value=100) as clock:
            self.assertIsNone(uploader.send(closing, b'{}', 'same'))
            self.assertTrue(uploader.send(active, b'{}', 'same'))
            self.assertEqual(requests, ['/live', '/live/market'])
            clock.return_value = 130
            self.assertFalse(uploader.send(closing, b'{}', 'same'))
            clock.return_value = 145
            with self.assertRaises(HTTPError) as rejected:
                uploader.send(closing, b'{}', 'same')
            rejected.exception.close()
            clock.return_value = 200
            self.assertFalse(uploader.send(closing, b'{}', 'same'))
            clock.return_value = 265
            self.assertTrue(uploader.send(closing, b'{}', 'same'))
            clock.return_value = 320
            self.assertIsNone(uploader.send(closing, b'{}', 'same'))
            self.assertEqual(requests, ['/live', '/live/market', '/live', '/live'])

    def test_cloud_snapshot_checks_changes_and_receipts_are_account_scoped(self):
        target = self.root / 'state'
        docs = [{'characters': [{'id': 'fixture', 'level': 1}], 'markets': {}}]
        requests = []
        def post(req, **_opts):
            requests.append(req.selector)
            return nullcontext(Mock(status=204))

        first = Config(game=self.game, state_dir=target, origin=DEFAULT_CLOUD_ORIGIN, write_token=TOKEN, cloud=True)
        second = Config(game=self.game, state_dir=target, origin=DEFAULT_CLOUD_ORIGIN, write_token=TOKEN + '2', cloud=True)
        with patch('sync.snapshot', side_effect=lambda *_args: docs[0]), patch('sync.questdb.build', return_value=None), \
                patch.object(urllib.request, 'build_opener', return_value=Mock(open=post)):
            refresh(first, None)
            refresh(first, None)
            refresh(second, None)
            docs[0]['characters'][0]['level'] += 1
            refresh(first, None)
        self.assertEqual(requests, ['/snapshot', '/snapshot', '/snapshot'])
