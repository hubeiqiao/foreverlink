"""Keep the addon's installed marker up to date under a pinned AddOns directory."""
from contextlib import ExitStack
import json
import os
import re
import secrets
import stat
import time

from live import COMPANION_VERSION
from wow_paths import addon_folders, redirected, UnsafeLink

VERSION = re.compile(r'[0-9]{1,6}\.[0-9]{1,6}\.[0-9]{1,6}')
MAX_AGE = 7 * 86400


def marker(state_dir=None):
    # Helper.lua is executable. Only emit bounded numeric triples, even from local files.
    fields = ['installed = true']
    if VERSION.fullmatch(COMPANION_VERSION):
        fields.append(f'helper = "{COMPANION_VERSION}"')
    if state_dir is not None:
        try:
            path = state_dir / 'latest-versions.json'
            info = path.lstat()
            if not redirected(info) and stat.S_ISREG(info.st_mode) and info.st_size <= 1024:
                with path.open('rb') as stream:
                    data = json.loads(stream.read(1025))
                at = data.get('at') if isinstance(data, dict) else None
                if type(at) in (int, float) and 0 <= time.time() - at <= MAX_AGE:
                    for key, field in (('helper', 'latestHelper'), ('addon', 'latestAddon')):
                        value = data.get(key)
                        if isinstance(value, str) and VERSION.fullmatch(value):
                            fields.append(f'{field} = "{value}"')
        except (OSError, ValueError, OverflowError, RecursionError):
            pass  # An unavailable summary must not prevent the installation marker.
    return 'ForeverLinkHelper = { ' + ', '.join(fields) + ' }\n'


MARK = marker()
FILENAME = 'Helper.lua'


def require_type(info, predicate):
    if redirected(info) or not predicate(info.st_mode):
        raise UnsafeLink('ForeverLink/Helper.lua')


def write_marker(directory=None, fd=None, content=MARK):
    def entry(name):
        return directory / name if directory is not None else name

    try:
        info = os.stat(entry(FILENAME), dir_fd=fd, follow_symlinks=False)
        require_type(info, stat.S_ISREG)
        # Do not open an existing attacker-controlled file on Windows.
        if fd is not None:
            source = os.open(FILENAME, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=fd)
            with os.fdopen(source, 'rb') as stream:
                require_type(os.fstat(stream.fileno()), stat.S_ISREG)
                if stream.read(len(content) + 1) == content.encode():
                    return False
    except FileNotFoundError:
        pass
    temp = entry('.Helper.' + secrets.token_hex(12) + '.tmp')
    output = os.open(temp, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o644, dir_fd=fd)
    try:
        with os.fdopen(output, 'wb') as stream:
            stream.write(content.encode())
        os.replace(temp, entry(FILENAME), src_dir_fd=fd, dst_dir_fd=fd)
    finally:
        try:
            os.unlink(temp, dir_fd=fd)
        except FileNotFoundError:
            pass
    return True


def mark_stamp(game):
    """Changes when anything else writes the marker, such as an addon update that brings its own empty copy."""
    try:
        info = (game / 'Interface/AddOns/ForeverLink' / FILENAME).lstat()
        return info.st_size, info.st_mtime_ns
    except OSError:
        return None


def mark_helper(game, state_dir=None):
    with ExitStack() as stack:
        try:
            _, addons = addon_folders(stack, game)
            folder = addons.child(stack, 'ForeverLink', 'ForeverLink')
            return write_marker(directory=folder.path if folder.fd is None else None, fd=folder.fd,
                                content=marker(state_dir))
        except FileNotFoundError:
            return False
