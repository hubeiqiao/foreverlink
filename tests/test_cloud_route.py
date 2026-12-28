"""A network that cuts the custom domain must not take a registered helper offline. Both hosts are the same Cloud."""
from contextlib import nullcontext, redirect_stderr, redirect_stdout
import io
import json
import os
from pathlib import Path
import socket
import ssl
import struct
import tempfile
import threading
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch
from urllib.error import HTTPError, URLError
import urllib.request

import cloud_client
import cloud_route
from forever_config import DEFAULT_CLOUD_ORIGIN as MAIN, LEGACY_CLOUD_ORIGIN as LEGACY, Config
import live
from live_socket import LiveSocket
import pair_page
import sync

TOKEN = 'u.' + 'A' * 22 + '.-.' + 'B' * 43 + '.k1.' + 'C' * 43
RESET = ConnectionResetError(54, 'synthetic reset')


class Net:
    """Both hosts. A blocked host fails before any answer, like a TLS handshake that is cut."""

    def __init__(self, *blocked, error=None, status=204):
        self.blocked, self.error, self.status, self.calls = set(blocked), error, status, []

    def open(self, request, timeout=None):
        origin = cloud_route.origin_of(request.full_url)
        self.calls.append((origin, request.get_method(), request.selector, request.get_header('Authorization')))
        if origin in self.blocked:
            raise self.error or URLError(RESET)
        if self.status >= 400:
            raise HTTPError(request.full_url, self.status, 'fixture', {}, io.BytesIO(b'{"error":"fixture"}'))
        body = b'{"due":false}' if request.selector == '/live/status' else b'{}'
        return nullcontext(SimpleNamespace(status=self.status, headers={}, read=lambda *_: body))

    @property
    def hosts(self):
        return [call[0] for call in self.calls]


class Fixture(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.now, self.errors = 1_796_400_000.0, io.StringIO()
        cloud_route.remember(self.root / 'forever.config.json')
        self.addCleanup(cloud_route.remember, None)
        for fake in (patch.object(cloud_route.time, 'time', side_effect=lambda: self.now), redirect_stderr(self.errors)):
            self.enterContext(fake)

    def request(self, origin=MAIN, method='PUT', path='/live'):
        return urllib.request.Request(origin + path, b'x' if method in ('PUT', 'POST') else None,
                                      {'Authorization': 'Bearer ' + TOKEN}, method=method)

    def send(self, net, **options):
        with cloud_route.send(net.open, self.request(**options), timeout=1) as response:
            return response.status


class RouteTest(Fixture):
    def test_a_cut_main_host_is_replaced_at_once_and_then_directly(self):
        net = Net(MAIN)
        for error in (URLError(RESET), URLError(ssl.SSLError(1, 'unexpected eof')), URLError(TimeoutError()),
                      URLError(socket.gaierror(8, 'unknown name')), RESET, TimeoutError()):
            with self.subTest(error=repr(error)):
                cloud_route.remember(self.root / f'{type(error).__name__}{id(error)}' / 'config.json')
                net = Net(MAIN, error=error)
                late = isinstance(error, TimeoutError)
                if late:  # The request may have arrived. Two in a row are needed, and nothing is sent twice at once.
                    for _ in range(2):
                        with self.assertRaises(TimeoutError):
                            self.send(net)
                self.assertEqual(self.send(net), 204)
                self.assertEqual(self.send(net), 204)
                self.assertEqual(net.hosts, [MAIN, MAIN, LEGACY, LEGACY] if late else [MAIN, LEGACY, LEGACY])
        self.assertNotIn(TOKEN, self.errors.getvalue())

    def swallow(self, *methods):
        """The main host takes these requests and never answers. Returns the network and a way to ask it."""
        net = Net()

        def open_request(request, timeout=None):
            net.blocked = {MAIN} if request.get_method() in methods else set()
            net.error = TimeoutError()
            return Net.open(net, request, timeout)

        def ask(method):
            try:
                with cloud_route.send(open_request, self.request(method=method), timeout=1):
                    return True
            except TimeoutError:
                return False
        return net, ask

    def test_the_third_upload_uses_the_other_host_although_small_requests_pass(self):
        net, ask = self.swallow('PUT')
        module = SimpleNamespace(create_connection=Mock(), WebSocketException=OSError, WebSocketBadStatusException=OSError)
        for sent in (False, False, True, True):
            self.assertIs(ask('PUT'), sent)
            self.assertTrue(ask('GET'))
            with patch('live_socket.websocket', module):
                LiveSocket(MAIN, lambda: TOKEN, None).connect({})
        self.assertEqual([call[0] for call in net.calls if call[1] == 'PUT'], [MAIN, MAIN, LEGACY, LEGACY])

    def test_only_an_accepted_upload_ends_the_count_of_failed_uploads(self):
        net, ask = self.swallow('PUT')
        self.assertFalse(ask('PUT'))
        with self.assertRaises(HTTPError) as refused:
            self.send(Net(status=503))
        refused.exception.close()
        self.assertFalse(ask('PUT'))
        self.assertTrue(ask('PUT'))
        cloud_route.remember(self.root / 'accepted' / 'config.json')
        self.assertFalse(ask('PUT'))
        self.assertEqual(self.send(Net()), 204)
        self.assertFalse(ask('PUT'))
        self.assertFalse(ask('PUT'))
        self.assertTrue(ask('PUT'))

    def test_uploads_return_to_the_first_host_when_the_other_one_never_answers_either(self):
        net = Net(MAIN, LEGACY, error=TimeoutError())
        for _ in range(6):
            with self.assertRaises(TimeoutError):
                self.send(net)
        self.assertEqual(net.hosts, [MAIN, MAIN, LEGACY, LEGACY, MAIN, MAIN])

    def test_an_http_answer_or_a_false_certificate_never_changes_the_host(self):
        for status in (401, 403, 429, 500, 503):
            net = Net(status=status)
            with self.subTest(status=status), self.assertRaises(HTTPError) as failed:
                self.send(net)
            failed.exception.close()
            self.assertEqual(net.hosts, [MAIN])
        for error in (URLError(ssl.SSLCertVerificationError(1, 'fixture')), URLError('no host given'),
                      URLError(OSError('Tunnel connection failed: 403 Forbidden')), ValueError('fixture')):
            net = Net(MAIN, error=error)
            with self.subTest(error=repr(error)), self.assertRaises(type(error)):
                self.send(net)
            self.assertEqual(net.hosts, [MAIN])
        self.assertEqual(cloud_route.host(MAIN), MAIN)

    def test_a_computer_without_any_network_stays_on_its_host(self):
        net = Net(MAIN, LEGACY)
        for _ in range(3):
            with self.assertRaises(URLError):
                self.send(net)
        self.assertEqual(cloud_route.host(MAIN), MAIN)
        self.assertFalse((self.root / 'cloud-route.json').exists())

    def test_the_credential_never_goes_to_a_third_host(self):
        for origin in ('https://self-host.example', 'https://mcp.wowforeverlink.com.evil.example'):
            net = Net(origin)
            with self.assertRaises(URLError):
                self.send(net, origin=origin)
            self.assertEqual(net.hosts, [origin])
        (self.root / 'cloud-route.json').write_text(json.dumps(
            {'origin': MAIN, 'via': 'https://evil.example', 'until': self.now + 900, 'wait': 1800, 'at': self.now}))
        self.assertEqual(cloud_route.ways(MAIN), [MAIN, LEGACY])

    def test_a_request_that_may_have_been_carried_out_is_not_repeated(self):
        for method in ('POST', 'DELETE'):
            net = Net(MAIN, error=RESET)
            with self.assertRaises(ConnectionResetError):
                self.send(net, method=method)
            self.assertEqual(net.hosts, [MAIN])
            self.assertEqual(self.send(Net(MAIN), method=method), 204)
            cloud_route.remember(self.root / method / 'config.json')

    def test_an_error_answer_of_the_second_host_names_the_usual_address(self):
        net = Net(MAIN, status=409)
        with self.assertRaises(HTTPError) as failed:
            self.send(net)
        self.assertEqual((failed.exception.code, failed.exception.url), (409, MAIN + '/live'))
        failed.exception.close()
        self.assertEqual(cloud_route.host(MAIN), LEGACY)

    def test_a_saved_original_host_falls_back_to_the_custom_domain(self):
        net = Net(LEGACY)
        self.assertEqual(self.send(net, origin=LEGACY), 204)
        self.assertEqual(net.hosts, [LEGACY, MAIN])

    def test_every_process_and_a_restart_share_the_choice(self):
        self.send(Net(MAIN))
        cloud_route.remember(None)
        self.assertEqual(cloud_route.host(MAIN), MAIN)
        cloud_route.remember(self.root / 'forever.config.json')
        self.assertEqual(cloud_route.host(MAIN), LEGACY)

    def recheck(self, net):
        with patch.object(cloud_route.urllib.request, 'build_opener', return_value=net):
            cloud_route.recheck(MAIN)

    def test_the_main_host_is_tried_again_rarely_without_the_credential_and_without_flapping(self):
        self.send(Net(MAIN))
        probes, blocked = [], Net(MAIN)
        for minute in range(24 * 60 // 5):
            self.now += 300
            before = len(blocked.calls)
            self.recheck(blocked)
            probes += [minute * 5] * (len(blocked.calls) - before)
        self.assertLess(len(probes), 10)
        self.assertEqual({call[3] for call in blocked.calls}, {None})
        self.assertEqual(cloud_route.host(MAIN), LEGACY)
        self.now += 7 * 3600
        self.recheck(Net(status=401))
        self.assertEqual(cloud_route.host(MAIN), MAIN)
        # Cut again soon after: the next look back takes longer than the first one did.
        self.now += 60
        self.send(Net(MAIN))
        soon = Net(status=401)
        self.now += 1900
        self.recheck(soon)
        self.assertEqual(soon.calls, [])

    def test_no_look_back_while_the_main_host_works(self):
        net = Net()
        self.recheck(net)
        self.assertEqual(net.calls, [])

    def test_a_clock_that_was_set_back_does_not_pin_the_second_host(self):
        self.now += 400 * 86400
        self.send(Net(MAIN))
        self.now -= 400 * 86400
        self.recheck(Net(status=401))
        self.assertEqual(cloud_route.host(MAIN), MAIN)

    def test_real_cuts_are_recognized(self):
        listener = socket.create_server(('127.0.0.1', 0))
        self.addCleanup(listener.close)

        def reset():
            connection, _ = listener.accept()
            connection.recv(1)
            connection.setsockopt(socket.SOL_SOCKET, socket.SO_LINGER, struct.pack('hh' if os.name == 'nt' else 'ii', 1, 0))
            connection.close()
        threading.Thread(target=reset, daemon=True).start()
        port = listener.getsockname()[1]
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        with self.assertRaises(OSError) as failed:
            opener.open(f'https://127.0.0.1:{port}/', timeout=5)
        self.assertTrue(cloud_route.cut(failed.exception), failed.exception)
        self.assertTrue(cloud_route.before_answer(failed.exception))
        with self.assertRaises(OSError) as failed:
            opener.open('https://fixture.invalid/', timeout=5)
        self.assertTrue(cloud_route.cut(failed.exception), failed.exception)


class CallersTest(Fixture):
    def test_snapshot_live_and_status_requests_reach_the_second_host(self):
        net = Net(MAIN)
        with patch.object(sync.urllib.request, 'build_opener', return_value=net):
            self.assertTrue(sync.publish(MAIN, self.root / 'receipt', lambda: TOKEN, net, build=lambda: {'version': 1}))
        uploader = live.CloudUploader(MAIN, lambda: TOKEN, self.root / 'market', 30, socket=Mock(connected=False))
        uploader.open = net.open
        uploader.put('/live', b'{}')
        uploader.poll_due(1000.0)
        self.assertEqual([(call[0], call[2]) for call in net.calls],
                         [(MAIN, '/snapshot'), (LEGACY, '/snapshot'), (LEGACY, '/live'), (LEGACY, '/live/status')])
        # The receipt belongs to the account's own address, so changing the way there does not upload again.
        self.assertFalse(sync.publish(MAIN, self.root / 'receipt', lambda: TOKEN, net, build=lambda: {'version': 1}))

    def socket_module(self, blocked, status=None):
        class BadStatus(Exception):
            status_code, resp_headers = status, {}
        opened = []

        def connect(url, **_options):
            opened.append(url)
            if url.startswith(blocked.replace('https', 'wss')):
                raise RESET
            if status:
                raise BadStatus
            return Mock(getstatus=lambda: 101, getheaders=lambda: {})
        module = SimpleNamespace(create_connection=connect, WebSocketException=OSError, WebSocketBadStatusException=BadStatus)
        return module, opened

    def test_the_socket_connects_through_the_second_host(self):
        module, opened = self.socket_module(MAIN)
        live_socket = LiveSocket(MAIN, lambda: TOKEN, None)
        with patch('live_socket.websocket', module):
            live_socket.connect({})
            live_socket.connect({})
        self.assertEqual(opened, [origin.replace('https', 'wss') + '/live/socket' for origin in (MAIN, LEGACY, LEGACY)])

    def test_a_refused_handshake_is_an_answer(self):
        module, opened = self.socket_module('https://none.example', status=503)
        with patch('live_socket.websocket', module), self.assertRaises(module.WebSocketBadStatusException):
            LiveSocket(MAIN, lambda: TOKEN, None).connect({})
        self.assertEqual(len(opened), 1)

    def config(self):
        path = self.root / 'forever.config.json'
        path.write_text(json.dumps({'mode': 'cloud', 'cloud_token': TOKEN}))
        return path

    def cloud(self, *blocked):
        """Answers like the Worker, which names the host it was asked on."""
        net = Net(*blocked)

        def answer(request, timeout=None):
            origin = cloud_route.origin_of(request.full_url)
            net.calls.append((origin, request.get_method(), request.selector, None))
            if origin in net.blocked:
                raise URLError(RESET)
            body = {'/v1/links': {'link_url': origin + '/link?t=synthetic.link'},
                    '/v1/pairing': {'pairing_code': 'ABCD2345'}}[request.selector]
            return nullcontext(SimpleNamespace(status=201, headers={}, read=lambda *_: json.dumps(body).encode()))
        net.open = answer
        return net, patch.object(cloud_client.urllib.request, 'build_opener', return_value=net)

    def test_pairing_and_browser_links_name_the_host_that_answered(self):
        net, opener = self.cloud(MAIN)
        with opener:
            found = cloud_client.pairing(self.config())
            self.assertEqual((found['code'], found['origin']), ('ABCD2345', LEGACY))
            self.assertEqual(cloud_client.link_browser(self.config()), LEGACY + '/link?t=synthetic.link')
        saved = json.loads((self.root / 'forever.config.json').read_text())
        self.assertNotIn('cloud_origin', saved)

    def test_a_browser_link_to_any_other_host_is_refused(self):
        with patch.object(cloud_client, 'cloud_request', return_value={'link_url': 'https://evil.example/link?t=x'}), \
                self.assertRaises(ValueError):
            cloud_client.request_browser_link(MAIN, TOKEN)

    def test_a_connection_without_a_finish_address_ends_where_cloud_answered(self):
        config = Config(self.root, self.root, origin=MAIN, cloud=True, account='FixtureA')
        cloud_route.send(Net(MAIN).open, self.request(), timeout=1)
        self.assertEqual(pair_page.finish_origin({}, config), LEGACY)
        self.assertEqual(pair_page.finish_origin({'finish_origin': MAIN}, config), MAIN)
        with self.assertRaises(ValueError):
            pair_page.finish_origin({'finish_origin': 'https://evil.example'}, config)


if __name__ == '__main__':
    unittest.main()
