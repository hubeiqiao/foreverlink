"""Regression checks for hosted sync operations."""
import tempfile
import unittest
from pathlib import Path
from urllib.error import HTTPError

from sync import note_pause, paused_for


class OperationsTests(unittest.TestCase):
    def test_global_retry_after_survives_a_new_uploader(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'pause'
            error = HTTPError('https://fixture.invalid/live', 503, 'synthetic', {'Retry-After': '300'}, None)
            try:
                note_pause(path, error)
                self.assertGreaterEqual(paused_for(path), 299)
            finally:
                error.close()

    def test_http_date_deadline_is_never_retried_in_a_manual_upload(self):
        from contextlib import nullcontext
        from email.utils import formatdate
        import time
        from unittest.mock import Mock
        from urllib.request import Request
        from sync import send_upload

        with tempfile.TemporaryDirectory() as directory:
            pause = Path(directory) / 'pause'
            deadline = formatdate(time.time() + 900, usegmt=True)
            error = HTTPError('https://fixture.invalid/questdb', 503, 'synthetic', {'Retry-After': deadline}, None)
            opener = Mock(side_effect=[error, nullcontext(Mock(status=204))])
            try:
                with self.assertRaises(HTTPError):
                    send_upload(opener, Request(error.url, method='PUT'), 1, attempts=3, pause=pause)
                self.assertEqual(opener.call_count, 1)
                self.assertGreater(paused_for(pause), 899)
            finally:
                error.close()

    def test_socket_protocol_delivers_the_requested_document_and_acknowledges_history(self):
        from types import SimpleNamespace
        from unittest.mock import Mock, patch
        import json
        from live_socket import LiveSocket

        frames = SimpleNamespace(OPCODE_CLOSE=8, OPCODE_TEXT=1)
        session = LiveSocket('https://fixture.invalid', lambda: 'synthetic-token', None)
        session.running.set()
        messages = iter([(1, b'{"type":"pull","id":"capture"}'), (1, b'{"type":"ack","id":"capture","ok":true}'), (8, b'')])

        def receive(**_options):
            if not session.requests.empty():
                self.assertEqual(session.requested(), 'capture')
                session.responses.put(('capture', {'version': 1}, (('farm',), ())))
                raise Timeout
            return next(messages)

        class Timeout(Exception):
            pass

        socket = Mock()
        socket.recv_data.side_effect = receive
        with patch('live_socket.websocket', SimpleNamespace(ABNF=frames, WebSocketTimeoutException=Timeout)):
            session.session(socket)
        self.assertEqual(json.loads(socket.send.call_args.args[0]),
                         {'type': 'live', 'id': 'capture', 'doc': {'version': 1}})
        self.assertEqual(session.acks.get_nowait(), (('farm',), ()))
