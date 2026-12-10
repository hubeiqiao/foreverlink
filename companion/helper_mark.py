"""Keep the addon's installed marker up to date without following filesystem redirects."""
from contextlib import ExitStack, contextmanager
import os
from pathlib import Path
import secrets
import stat

MARK = 'ForeverLinkHelper = { installed = true }\n'
FOLDERS = ('Interface', 'AddOns', 'ForeverLink')
FILENAME = 'Helper.lua'


def redirected(info):
    return stat.S_ISLNK(info.st_mode) or bool(
        getattr(info, 'st_file_attributes', 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT)


def require_type(info, predicate):
    if redirected(info) or not predicate(info.st_mode):
        raise PermissionError('The addon marker path contains a link or an unexpected file type.')


@contextmanager
def windows_folder(path):
    """Pin each validated directory against rename/deletion while updating its child."""
    import ctypes
    from ctypes import wintypes

    kernel = ctypes.WinDLL('kernel32', use_last_error=True)
    create = kernel.CreateFileW
    create.argtypes = [wintypes.LPCWSTR, wintypes.DWORD, wintypes.DWORD, wintypes.LPVOID,
                       wintypes.DWORD, wintypes.DWORD, wintypes.HANDLE]
    create.restype = wintypes.HANDLE
    kernel.CloseHandle.argtypes = [wintypes.HANDLE]
    # Read attributes, share read/write only, open the directory itself even if it is a reparse point.
    handle = create(str(path), 0x80, 0x3, None, 3, 0x02200000, None)
    if handle == ctypes.c_void_p(-1).value:
        raise ctypes.WinError(ctypes.get_last_error())
    try:
        require_type(path.lstat(), stat.S_ISDIR)
        yield
    finally:
        kernel.CloseHandle(handle)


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
            if os.name == 'nt':
                folder = Path(game)
                stack.enter_context(windows_folder(folder))
                for name in FOLDERS:
                    folder /= name
                    require_type(folder.lstat(), stat.S_ISDIR)
                    stack.enter_context(windows_folder(folder))
                return write_marker(directory=folder)

            flags = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW
            fd = os.open(game, flags)
            stack.callback(os.close, fd)
            for name in FOLDERS:
                fd = os.open(name, flags, dir_fd=fd)
                stack.callback(os.close, fd)
            return write_marker(fd=fd)
        except FileNotFoundError:
            return False
