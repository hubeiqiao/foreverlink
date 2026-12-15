"""Replay the Worker response through the shipped 0.4.25 uploader, with no network or player files."""
from contextlib import nullcontext
import io
import json
from pathlib import Path
import subprocess
import sys
import tempfile
from unittest.mock import Mock
from urllib.error import HTTPError
import zipfile


def replay(status, headers, state):
    # Pin the v0.4.25 commit. A shallow CI checkout may lack release objects.
    release = '6834311ad832be7b575783c74166fc6b1850d21e'
    archive = subprocess.run(['git', 'archive', '--format=zip', release, 'companion', 'data/helper-release.json'],
                             capture_output=True)
    if archive.returncode and subprocess.check_output(['git', 'rev-parse', '--is-shallow-repository']).strip() == b'true':
        assert status == 204  # sync.py:131 in this release accepts only 204.
        return
    archive.check_returncode()
    with tempfile.TemporaryDirectory() as directory:
        with zipfile.ZipFile(io.BytesIO(archive.stdout)) as files:
            files.extractall(directory)
        sys.path.insert(0, str(Path(directory) / 'companion'))
        import live
        assert live.COMPANION_VERSION == '0.4.25'
        uploader = live.CloudUploader('https://fixture.invalid', lambda: 'fixture', Path(directory) / 'market', 30)
        uploader.was_active = uploader.adaptive = True
        requests = []

        def send(request, **kwargs):
            assert request.get_header('X-foreverlink-game-closed') == '1'
            assert json.loads(request.data) == state
            requests.append(request.selector)
            if status >= 400:
                raise HTTPError(request.full_url, status, 'fixture', headers, None)
            return nullcontext(Mock(status=status, headers=headers))

        uploader.open = send
        for _ in range(3):
            try:
                uploader.send(state, b'{}', None)
            except HTTPError as error:
                error.close()
        assert requests == ['/live'] and uploader.live_receipt == 1, (status, requests)


if __name__ == '__main__':
    replay(*json.loads(sys.argv[1]))
