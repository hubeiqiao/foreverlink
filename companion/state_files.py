"""Atomic writes and process locks for private companion state."""
from contextlib import contextmanager, suppress
import gzip
import io
import json
import os
from pathlib import Path, PureWindowsPath
import sqlite3
import sys
import tempfile
import time
import urllib.request


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


# Windows refuses to replace or open a file while another handle is on it: antivirus, an indexer, a
# backup or our own snapshot worker. Such a hold lasts milliseconds, so wait up to about a second.
SHARING_TRIES = 20 if os.name == 'nt' else 1


def retry_sharing(action, *args):
    for left in range(SHARING_TRIES - 1, -1, -1):
        try:
            return action(*args)
        except PermissionError:
            if not left:
                raise
            time.sleep(0.05)


faults = {}


def log_fault(error, path=None):
    """Log a local failure that will be retried, once until it has stayed away for an hour."""
    path = path or getattr(error, 'filename2', None) or getattr(error, 'filename', None)
    # The full path holds the user name and the account folder.
    name = PureWindowsPath(str(path)).name if path else 'local history queue' if isinstance(error, sqlite3.Error) else 'a local file'
    code = getattr(error, 'winerror', None) or getattr(error, 'errno', None) or getattr(error, 'sqlite_errorname', None)
    detail = f'{type(error).__name__} {code}' if code else type(error).__name__
    now = time.monotonic()
    if now - faults.get((name, detail), float('-inf')) > 3600:
        print(f'Could not use {name} ({detail}). The helper keeps running and tries again.', file=sys.stderr, flush=True)
    faults[name, detail] = now


def write_json(path, data, *, compressed=False):
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    temp = None
    try:
        with tempfile.NamedTemporaryFile(dir=path.parent,
                                         prefix=path.name + '.', suffix='.tmp', delete=False) as output:
            temp = output.name
            stream = gzip.open(output, 'wt', encoding='utf-8', compresslevel=3) if compressed else io.TextIOWrapper(output, encoding='utf-8')
            with stream:
                json.dump(data, stream, ensure_ascii=False, separators=(',', ':'))
        retry_sharing(os.replace, temp, path)
    except OSError as error:
        error.filename, error.filename2 = str(path), None  # Name the file, not its random temporary copy.
        raise
    finally:
        if temp is not None:
            with suppress(OSError):
                Path(temp).unlink(missing_ok=True)


def read_json(path, *, compressed=False):
    try:
        raw = retry_sharing(path.read_bytes)
        return json.loads((gzip.decompress(raw) if compressed else raw).decode('utf-8'))
    except FileNotFoundError:
        return None


@contextmanager
def file_lock(path, *, wait=True, timeout=None, on_wait=None, interval=0.1):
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

        deadline = None if timeout is None else time.monotonic() + timeout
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
                if on_wait is not None:
                    on_wait()
                    on_wait = None
                remaining = interval if deadline is None else deadline - time.monotonic()
                if remaining <= 0:
                    yield False
                    return
                time.sleep(min(interval, remaining))
        yield True
