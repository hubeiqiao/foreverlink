"""Atomic writes and process locks for private companion state."""
from contextlib import contextmanager
import json
import os
from pathlib import Path
import tempfile
import time
import urllib.request


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def write_json(path, data):
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    temp = None
    try:
        with tempfile.NamedTemporaryFile(mode='w', encoding='utf-8', dir=path.parent,
                                         prefix=path.name + '.', suffix='.tmp', delete=False) as output:
            temp = output.name
            json.dump(data, output, ensure_ascii=False, separators=(',', ':'))
        os.replace(temp, path)
    finally:
        if temp is not None:
            Path(temp).unlink(missing_ok=True)


def read_json(path):
    try:
        return json.loads(path.read_text(encoding='utf-8'))
    except FileNotFoundError:
        return None


@contextmanager
def file_lock(path, *, wait=True):
    """Yield whether this process owns the lock. The OS releases it on exit."""
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    with path.open('a+b') as stream:
        if os.name == 'nt':
            import msvcrt

            def acquire():
                stream.seek(0)
                msvcrt.locking(stream.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl

            def acquire():
                fcntl.flock(stream, fcntl.LOCK_EX | fcntl.LOCK_NB)

        while True:
            try:
                acquire()
                break
            except OSError as error:
                if not isinstance(error, BlockingIOError) and getattr(error, 'errno', None) != 13:
                    raise
                if not wait:
                    yield False
                    return
                time.sleep(0.1)
        yield True
