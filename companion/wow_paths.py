"""Resolve only supported WoW sync folders. Never trust individual file links."""
from contextlib import ExitStack, contextmanager
import ctypes
import errno
from functools import cache
import os
from pathlib import Path, PureWindowsPath
import stat
import subprocess
import sys
import tempfile

import processes


class FolderCheckFailed(PermissionError):
    """A specific check name safe to include in the local UI and logs."""


def failure_detail(error):
    # Keep the operation and OS diagnostics, never account names, paths or command lines.
    if isinstance(error, FolderCheckFailed):
        detail = str(error)
    elif getattr(error, 'winerror', None) is not None:
        detail = f'{type(error).__name__} [WinError {error.winerror}] {error.strerror}'
    elif isinstance(error, OSError) and error.errno is not None:
        detail = f'{type(error).__name__} [Errno {error.errno}] {os.strerror(error.errno)}'
    else:
        detail = type(error).__name__
    if error.__cause__:
        detail += f' ({failure_detail(error.__cause__)})'
    return detail


class UnsafeLink(PermissionError):
    def __init__(self, section, reason='links are not supported at this location'):
        self.section = section
        self.reason = reason
        super().__init__(f'Unsafe {section} link ({reason}). Use a writable local folder you own or restore a normal '
                         'folder. Avoid system folders and other user profiles. Keep individual files unlinked and rerun setup.')


def redirected(info):
    return stat.S_ISLNK(info.st_mode) or bool(
        getattr(info, 'st_file_attributes', 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT)


@cache
def current_sid():
    return processes.windows_sid()


def windows_owned(handle, *, allow_admin=False):
    from ctypes import wintypes

    security = ctypes.WinDLL('advapi32', use_last_error=True)
    free = ctypes.WinDLL('kernel32').LocalFree
    free.argtypes = [wintypes.HLOCAL]
    free.restype = wintypes.HLOCAL
    handle = wintypes.HANDLE(handle)
    owner, descriptor = ctypes.c_void_p(), ctypes.c_void_p()
    # SE_FILE_OBJECT and OWNER_SECURITY_INFORMATION, on the same handle we read from.
    status = security.GetSecurityInfo(handle, 1, 1, ctypes.byref(owner), None, None, None, ctypes.byref(descriptor))
    if status:
        # GetSecurityInfo returns the error code directly, unlike the BOOL APIs below.
        raise FolderCheckFailed('GetSecurityInfo could not read the owner') from ctypes.WinError(status)
    try:
        sid = ctypes.c_wchar_p()
        if not security.ConvertSidToStringSidW(owner, ctypes.byref(sid)):
            raise FolderCheckFailed('owner SID conversion failed') from ctypes.WinError(ctypes.get_last_error())
        try:
            if allow_admin and sid.value == 'S-1-5-32-544':  # BUILTIN\Administrators
                # The descriptor owns this binary SID. Check it before LocalFree. A filtered
                # UAC token with a deny-only Administrators SID does not qualify.
                member = wintypes.BOOL()
                if not security.CheckTokenMembership(None, owner, ctypes.byref(member)):
                    raise FolderCheckFailed('CheckTokenMembership failed') from ctypes.WinError(ctypes.get_last_error())
                if not member.value:
                    raise FolderCheckFailed('Administrators membership is not enabled in the current token')
                return True
            return sid.value == current_sid()
        finally:
            free(ctypes.cast(sid, ctypes.c_void_p))
    finally:
        free(descriptor)


def open_regular_file(name, flags):
    if os.name != 'nt':
        return os.open(name, flags | os.O_NOFOLLOW | os.O_NONBLOCK)

    import msvcrt
    from ctypes import wintypes

    kernel = ctypes.WinDLL('kernel32', use_last_error=True)
    create = kernel.CreateFileW
    create.argtypes = [wintypes.LPCWSTR, wintypes.DWORD, wintypes.DWORD, wintypes.LPVOID,
                       wintypes.DWORD, wintypes.DWORD, wintypes.HANDLE]
    create.restype = wintypes.HANDLE
    kernel.CloseHandle.argtypes = [wintypes.HANDLE]
    # GENERIC_READ, share read/write/delete, OPEN_EXISTING, FILE_FLAG_OPEN_REPARSE_POINT.
    handle = create(name, 0x80000000, 7, None, 3, 0x00200000, None)
    if handle == ctypes.c_void_p(-1).value:
        raise ctypes.WinError(ctypes.get_last_error())
    try:
        return msvcrt.open_osfhandle(handle, flags | os.O_BINARY)
    except OSError:
        kernel.CloseHandle(handle)
        raise


def local_drive(path, drive_type):
    # Reject UNC, device namespaces, mapped network drives and unknown media.
    return len(path.drive) == 2 and path.is_absolute() and drive_type(path.anchor) in (2, 3)


def windows_link_target(parent, link):
    # readlink returns the Windows substitution path for a junction, e.g. \\?\D:\Sync.
    if link.startswith('\\\\?\\'):
        target = PureWindowsPath(link[4:])
        return target  # Extended UNC and volume names must not become relative local paths.
    return parent / link


def check_windows_location(path, home, env, drive_type):
    if not local_drive(path, drive_type):
        raise FolderCheckFailed('network, UNC or unavailable drive')
    if len(path.parts) < 2:
        raise FolderCheckFailed('drive root')
    first = path.parts[1].casefold()
    if first in ('windows', 'system volume information', '$recycle.bin') or any(
            env.get(k) and path.is_relative_to(PureWindowsPath(env[k])) for k in ('SystemRoot', 'windir')):
        raise FolderCheckFailed('Windows system folder')
    # Game and sync subdirectories are valid. The shared installation roots themselves are not.
    roots = ('ProgramFiles', 'ProgramFiles(x86)', 'ProgramW6432', 'ProgramData')
    if (len(path.parts) == 2 and first in ('program files', 'program files (x86)', 'programdata')
            or any(env.get(k) and path == PureWindowsPath(env[k]) for k in roots)):
        raise FolderCheckFailed('Program Files or ProgramData root')
    custom_profiles = home.parent != home.parent.parent and path.is_relative_to(home.parent)
    if (first == 'users' or custom_profiles) and not path.is_relative_to(home):
        raise FolderCheckFailed('another user profile')


class MacStatFS(ctypes.Structure):
    # Darwin sys/mount.h, struct statfs64 through f_flags, with space for the trailing names.
    _fields_ = [('sizes', ctypes.c_uint32 * 2), ('counts', ctypes.c_uint64 * 5),
                ('fsid', ctypes.c_int32 * 2), ('owner', ctypes.c_uint32), ('type', ctypes.c_uint32),
                ('flags', ctypes.c_uint32), ('tail', ctypes.c_char * 4096)]


def mac_local(fd):
    info = MacStatFS()
    return ctypes.CDLL(None).fstatfs64(fd, ctypes.byref(info)) == 0 and bool(info.flags & 0x1000)  # MNT_LOCAL


def posix_location(path, fd):
    if os.fstat(fd).st_uid != os.getuid() or path == Path('/'):
        return False
    if sys.platform == 'darwin' and not mac_local(fd):
        return False
    if path.parts[1].lower() in ('users', 'home'):
        return path.is_relative_to(Path.home().resolve())
    normalized = Path(str(path).casefold())
    return not any(normalized.is_relative_to(Path(root)) for root in (
        '/system', '/library', '/usr', '/bin', '/sbin', '/dev', '/proc', '/sys', '/etc', '/private/etc',
        '/private/var/root', '/private/var/db', '/root'))


@contextmanager
def windows_folder(path, *, owned=False):
    """Deny delete sharing until all operations on children have finished."""
    from ctypes import wintypes

    kernel = ctypes.WinDLL('kernel32', use_last_error=True)
    create = kernel.CreateFileW
    create.argtypes = [wintypes.LPCWSTR, wintypes.DWORD, wintypes.DWORD, wintypes.LPVOID,
                       wintypes.DWORD, wintypes.DWORD, wintypes.HANDLE]
    create.restype = wintypes.HANDLE
    kernel.CloseHandle.argtypes = [wintypes.HANDLE]
    # FILE_READ_ATTRIBUTES (+ READ_CONTROL for GetSecurityInfo), BACKUP_SEMANTICS | OPEN_REPARSE_POINT.
    handle = create(str(path), 0x20080 if owned else 0x80, 3, None, 3, 0x02200000, None)
    if handle == ctypes.c_void_p(-1).value:
        error = ctypes.WinError(ctypes.get_last_error())
        if owned:
            raise FolderCheckFailed('cannot open the target for owner and attribute checks') from error
        raise error
    try:
        attrs = (wintypes.DWORD * 2)()
        # FileAttributeTagInfo on the *opened handle*, including junctions and unknown reparse tags.
        if not kernel.GetFileInformationByHandleEx(wintypes.HANDLE(handle), 9, ctypes.byref(attrs), ctypes.sizeof(attrs)):
            raise FolderCheckFailed('directory attribute check failed') from ctypes.WinError(ctypes.get_last_error())
        if not attrs[0] & stat.FILE_ATTRIBUTE_DIRECTORY or attrs[0] & stat.FILE_ATTRIBUTE_REPARSE_POINT:
            raise FolderCheckFailed('expected a directory without a reparse point')
        if owned:
            if not windows_owned(handle, allow_admin=True):
                raise FolderCheckFailed('target owner is neither the current user nor Administrators')
            # ReOpenFile can deny FILE_ADD_FILE on a writable directory. Test a real
            # exclusive create with delete-on-close while the resolved path is pinned.
            try:
                with tempfile.NamedTemporaryFile(dir=path, prefix='.foreverlink-', suffix='.tmp'):
                    pass
            except OSError as error:
                raise FolderCheckFailed('target write check failed creating or removing a temporary file') from error
        yield
    finally:
        kernel.CloseHandle(handle)


class Directory:
    """Use relative operations on POSIX, and paths under pinned handles on Windows."""
    def __init__(self, stack, path, *, parent=None, linked=False):
        self.path = path
        self.linked = linked
        self.fd = None
        if os.name == 'nt':
            stack.enter_context(windows_folder(path, owned=linked))
        else:
            flags = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW
            self.fd = os.open(path.name if parent else path, flags, dir_fd=parent.fd if parent else None)
            stack.callback(os.close, self.fd)
            if linked and not posix_location(path, self.fd):
                raise FolderCheckFailed('target owner, profile or local volume check failed')

    def entry(self, name):
        return self.path / name if self.fd is None else name

    def info(self, name):
        return os.stat(self.entry(name), dir_fd=self.fd, follow_symlinks=False)

    def names(self):
        return os.listdir(self.path if self.fd is None else self.fd)

    def child(self, stack, name, section, *, allow_link=False, create=False):
        path = self.path / name
        if create:
            try:
                os.mkdir(self.entry(name), dir_fd=self.fd)
            except FileExistsError:
                pass
        info = self.info(name)
        if not redirected(info):
            if not stat.S_ISDIR(info.st_mode):
                raise NotADirectoryError
            return Directory(stack, path, parent=self)
        if not allow_link:
            raise UnsafeLink(section)
        try:
            if os.name == 'nt':
                if getattr(info, 'st_reparse_tag', None) not in (
                        stat.IO_REPARSE_TAG_SYMLINK, stat.IO_REPARSE_TAG_MOUNT_POINT):
                    raise FolderCheckFailed('unsupported reparse tag')
                # Screen the immediate destination before asking Windows to resolve the chain.
                target = windows_link_target(path.parent, os.readlink(path))
                if not local_drive(target, ctypes.windll.kernel32.GetDriveTypeW):
                    raise FolderCheckFailed('network, UNC or unavailable drive')
            real = path.resolve(strict=True)
            if os.name == 'nt':
                check_windows_location(real, Path.home().resolve(), os.environ, ctypes.windll.kernel32.GetDriveTypeW)
            if real == real.parent or real in path.parents:
                raise FolderCheckFailed('drive root or link to a parent directory')
            # Reopen each canonical component without following links. A swap must not bypass the owner check.
            folder = Directory(stack, Path(real.anchor))
            for part in real.parts[1:]:
                current = folder.path / part
                folder = Directory(stack, current, parent=folder, linked=current == real)
            return folder
        except (OSError, ValueError, RuntimeError, subprocess.SubprocessError) as error:
            reason = failure_detail(error)
            if isinstance(error, FileNotFoundError):
                reason = f'target is missing, {reason}'
            elif (isinstance(error, RuntimeError) or getattr(error, 'errno', None) == errno.ELOOP
                  or getattr(error, 'winerror', None) in (1142, 1921)):
                reason = f'link loop, {reason}'
            elif not isinstance(error, FolderCheckFailed):
                reason = f'target resolution or directory access failed, {reason}'
            raise UnsafeLink(section, reason) from error

    def regular_info(self, name, section):
        info = self.info(name)
        if redirected(info) or not stat.S_ISREG(info.st_mode):
            raise UnsafeLink(section)
        return info

    def read(self, name, section):
        self.regular_info(name, section)
        if self.fd is None:
            stream = open(self.entry(name), 'rb', opener=open_regular_file)
        else:
            fd = os.open(name, os.O_RDONLY | os.O_NONBLOCK | os.O_NOFOLLOW, dir_fd=self.fd)
            stream = os.fdopen(fd, 'rb')
        with stream:
            info = os.fstat(stream.fileno())
            if redirected(info) or not stat.S_ISREG(info.st_mode):
                raise UnsafeLink(section)
            return stream.read()


def addon_folders(stack, game, *, create=False):
    base = Directory(stack, Path(game))
    interface = base.child(stack, 'Interface', 'Interface', create=create)
    addons = interface.child(stack, 'AddOns', 'AddOns', allow_link=True, create=create)
    return interface, addons


def addons_path(game):
    with ExitStack() as stack:
        try:
            return addon_folders(stack, game)[1].path
        except FileNotFoundError:
            return game / 'Interface/AddOns'


def save_folder(stack, folder):
    # Keep the logical path for account selection and hashing, resolve only for I/O.
    # An account or character can itself be named WTF. Match the whole prefix.
    parts = folder.parts
    index = next((i for i in range(len(parts) - 1)
                  if parts[i:i + 2] == ('WTF', 'Account')), None)
    if index is None:
        if folder.name != 'WTF':
            return Directory(stack, folder)
        index = len(parts) - 1
    directory = Directory(stack, Path(*parts[:index]))
    for i, part in enumerate(parts[index:]):
        if part in ('.', '..'):
            raise UnsafeLink('SavedVariables')
        section = ('WTF', 'Account', 'account folder')[i] if i < 3 else 'SavedVariables'
        allow = i < 3 or i in (3, 5) and part == 'SavedVariables'
        directory = directory.child(stack, part, section, allow_link=allow)
    return directory


def save_info(path):
    with ExitStack() as stack:
        return save_folder(stack, path.parent).regular_info(path.name, 'SavedVariables')


def read_save_bytes(path):
    with ExitStack() as stack:
        return save_folder(stack, path.parent).read(path.name, 'SavedVariables')
