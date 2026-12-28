"""Choose which of the two Cloud hosts this computer uses.

Some networks cut every connection to one of the names. Both hosts are the same Cloud and accept the same credential,
so the helper then uses the other one and looks back now and then. A saved address stays the account's own address in
receipts, scopes and settings. Only the way there changes, and only between these two hosts.
"""
import ssl
import sys
import threading
import time
import urllib.error
import urllib.request
from urllib.parse import urlsplit

from forever_config import DEFAULT_CLOUD_ORIGIN, LEGACY_CLOUD_ORIGIN
from state_files import NoRedirect, read_json, write_json

HOSTS = (DEFAULT_CLOUD_ORIGIN, LEGACY_CLOUD_ORIGIN)
FIRST_LOOK, LAST_LOOK = 1800, 6 * 3600
_lock = threading.RLock()
_answered = threading.local()
_path, _saved = None, {}


def remember(config_path):
    """Share the choice with the other helper processes and the next start, in a file beside the settings."""
    global _path, _saved
    path = config_path and config_path.with_name('cloud-route.json')
    with _lock:
        if path != _path:
            _path, _saved = path, {}
        _answered.__dict__.clear()


def _load():
    global _saved
    if _path:
        try:
            data = read_json(_path)
        except (OSError, ValueError):
            data = None
        # A file that could not be written is older than what this process knows.
        if isinstance(data, dict) and all(type(data.get(key, 0)) in (int, float) for key in ('at', 'until', 'wait', 'back', 'late', 'lateUploads')) and \
                data.get('at', 0) >= _saved.get('at', 0):
            _saved = data
    return _saved


def _store(**changes):
    global _saved
    _saved = {**_saved, **changes, 'at': time.time()}
    if _path:
        try:
            write_json(_path, _saved)
        except OSError:
            pass  # This process still knows.


def origin_of(url):
    parts = urlsplit(url)
    return f'{parts.scheme}://{parts.netloc}'


def hosts(origin):
    """Every host that may receive this account's credential, its own first."""
    return [origin, *(host for host in HOSTS if host != origin)] if origin in HOSTS else [origin]


def host(origin):
    with _lock:
        saved = _load()
        via = saved.get('via')
        return via if saved.get('origin') == origin and via in hosts(origin) else origin


def ways(origin, count='late'):
    """The hosts to try, in order. After two requests without an answer the other host is first, then in turn."""
    with _lock:
        first = host(origin)
        rest = [other for other in hosts(origin) if other != first]
        late = _saved.get(count, 0) if _saved.get('origin') == origin else 0
        return [*rest, first] if rest and late % 4 >= 2 else [first, *rest]


def answered(origin):
    """The host that gave this thread its last answer: the one to name in a page or link for the player."""
    last = getattr(_answered, 'host', None)
    return last if last in hosts(origin) else origin


def worked(origin, used, count='late'):
    """The host answered. Without a count, the answer says nothing about earlier requests that got none."""
    _answered.host = used
    with _lock:
        before = host(origin)
        if used == before:
            if count and _saved.get(count):
                _store(**{count: 0})
            return
        now = time.time()
        if used == origin:
            _store(origin=origin, via=used, back=now, late=0, lateUploads=0)
        else:
            recent = _saved.get('origin') == origin and 0 <= now - _saved.get('back', 0) < LAST_LOOK
            wait = min(LAST_LOOK, 2 * _saved.get('wait', FIRST_LOOK)) if recent else FIRST_LOOK
            _store(origin=origin, via=used, wait=wait, until=now + wait, late=0, lateUploads=0)
    print(f'Connections to {before} are cut. Using {used}, which is the same Cloud.', file=sys.stderr, flush=True)


def cut(error):
    """Whether the network ended this before any HTTP answer. A false certificate is not such a cut."""
    if isinstance(error, urllib.error.HTTPError):
        return False
    reason = error.reason if isinstance(error, urllib.error.URLError) else error
    return (isinstance(reason, OSError) and not isinstance(reason, ssl.SSLCertVerificationError)
            and not str(reason).startswith('Tunnel connection failed'))  # The proxy did answer.


def before_answer(error):
    # urllib wraps what fails while it connects and sends. Later failures arrive as they are.
    return isinstance(error, urllib.error.URLError)


def _late(origin, count):
    with _lock:
        host(origin)
        known = _saved if _saved.get('origin') == origin else {'via': origin, 'late': 0, 'lateUploads': 0}
        _store(**{**known, 'origin': origin, count: known.get(count, 0) + 1})


def _through(request, own, used):
    if used == own:
        return request
    return urllib.request.Request(used + request.full_url[len(own):], request.data, dict(request.headers),
                                  method=request.get_method())


def send(open_request, request, timeout):
    """Open a Cloud request through a host that can be reached. Any HTTP answer, also an error, is an answer."""
    own = origin_of(getattr(request, 'full_url', ''))
    if len(hosts(own)) == 1:
        return open_request(request, timeout=timeout)
    first = None
    # A network can swallow uploads and still pass small requests, so those must not hide the uploads that fail.
    upload = request.get_method() == 'PUT'
    count = 'lateUploads' if upload else 'late'
    for used in ways(own, count):
        try:
            response = open_request(_through(request, own, used), timeout=timeout)
        except urllib.error.HTTPError as error:
            worked(own, used, None if upload else count)  # A refusal can come before the upload was read.
            error.url = error.filename = request.full_url
            raise
        except OSError as error:
            first = first or error
            if not cut(error):
                raise
            if before_answer(error):
                continue
            # Cloud may have received it. A slow answer would come through the same Cloud on the other host too.
            if isinstance(error, TimeoutError):
                _late(own, count)
                raise
            if request.get_method() not in ('GET', 'PUT'):
                raise
        else:
            worked(own, used, count)
            return response
    raise first


def recheck(origin):
    """Try the account's own host again once in a while. Runs beside the capture and never carries the credential."""
    with _lock:
        if host(origin) == origin:
            return
        now, wait = time.time(), min(LAST_LOOK, max(FIRST_LOOK, _saved.get('wait', FIRST_LOOK)))
        if 0 < _saved.get('until', 0) - now <= LAST_LOOK:
            return
        _store(until=now + wait, wait=min(LAST_LOOK, 2 * wait))
    if reachable(origin + '/v1/pairing'):
        with _lock:
            if host(origin) != origin:
                _store(via=origin, back=time.time(), late=0, lateUploads=0)
                print(f'{origin} can be reached again.', file=sys.stderr, flush=True)


def reachable(url):
    request = urllib.request.Request(url, headers={'User-Agent': 'ForeverLink/1.0'})
    try:
        with urllib.request.build_opener(NoRedirect).open(request, timeout=5):
            return True
    except urllib.error.HTTPError as error:
        error.close()
        return True
    except (OSError, ValueError):
        return False
