"""Keep the addon's installed marker up to date under a pinned AddOns directory."""
from contextlib import ExitStack
import os
import secrets
import stat

from wow_paths import addon_folders, redirected, UnsafeLink

MARK = 'ForeverLinkHelper = { installed = true }\n'
FILENAME = 'Helper.lua'


def require_type(info, predicate):
    if redirected(info) or not predicate(info.st_mode):
        raise UnsafeLink('ForeverLink/Helper.lua')


def write_marker(directory=None, fd=None):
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
                if stream.read(len(MARK) + 1) == MARK.encode():
                    return False
    except FileNotFoundError:
        pass
    temp = entry('.Helper.' + secrets.token_hex(12) + '.tmp')
    output = os.open(temp, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o644, dir_fd=fd)
    try:
        with os.fdopen(output, 'wb') as stream:
            stream.write(MARK.encode())
        os.replace(temp, entry(FILENAME), src_dir_fd=fd, dst_dir_fd=fd)
    finally:
        try:
            os.unlink(temp, dir_fd=fd)
        except FileNotFoundError:
            pass
    return True


def mark_helper(game):
    with ExitStack() as stack:
        try:
            _, addons = addon_folders(stack, game)
            folder = addons.child(stack, 'ForeverLink', 'ForeverLink')
            return write_marker(directory=folder.path if folder.fd is None else None, fd=folder.fd)
        except FileNotFoundError:
            return False
