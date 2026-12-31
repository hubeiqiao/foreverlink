"""Launch an interactive update check only in response to the local Update button."""
import base64
import ctypes
import json
import os
from pathlib import Path
import platform
import plistlib
import secrets
import select
import subprocess
import sys
import threading

import launch_agent
import processes

_lock = threading.Lock()
_window = None


def _settings():
    if not getattr(sys, 'frozen', False) or sys.platform not in ('win32', 'darwin'):
        return None
    program = Path(sys.executable)
    if sys.platform == 'win32':
        if program != launch_agent.windows_home() / 'ForeverLink.exe':
            return None
        folder = Path(sys._MEIPASS) / 'native-update'
        key = (folder / 'public.key').read_bytes()
        driver = folder / 'WinSparkle.dll'
    else:
        app = Path.home() / 'Applications/ForeverLink.app'
        if program != app / 'Contents/MacOS/ForeverLink' or int(platform.mac_ver()[0].split('.')[0]) < 12:
            return None
        info = plistlib.loads((app / 'Contents/Info.plist').read_bytes())
        key = info.get('SUPublicEDKey', '').encode('ascii')
        driver = program.with_name('ForeverLinkUpdate')
        if not key or not driver.is_file():
            return None
        # The build only adds a key to an operator-signed app. Reject ad-hoc or modified copies too.
        requirement = 'anchor apple generic and certificate leaf[field.1.2.840.113635.100.6.1.13] exists'
        processes.run(['/usr/bin/codesign', '--verify', '--strict', '-R=' + requirement, str(app)],
                       capture_output=True, timeout=8, check=True)
    if len(base64.b64decode(key, validate=True)) != 32 or not driver.is_file():
        return None
    return driver, key


def available():
    try:
        return _settings() is not None
    except (OSError, ValueError, AttributeError, plistlib.InvalidFileException, subprocess.SubprocessError):
        return False


def start():
    global _window
    try:
        with _lock:
            if _window and _window.poll() is None:
                return True
            settings = _settings()
            if not settings:
                return False
            if sys.platform == 'win32':
                _window = _start_windows()
            else:
                child = processes.launch_window([str(settings[0])], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
                with child.stdout as ready:
                    if not select.select([ready], [], [], 8)[0] or ready.read(1) != b'1':
                        child.terminate()
                        return False
                _window = child
            return _window is not None
    except (OSError, ValueError, AttributeError, plistlib.InvalidFileException, subprocess.SubprocessError):
        return False


def _start_windows():
    # A windowed onefile has no standard streams. A per-click event confirms native initialization.
    from ctypes import wintypes
    kernel = ctypes.WinDLL('kernel32')
    kernel.CreateEventW.restype = wintypes.HANDLE
    name = 'Local\\ForeverLinkUpdate-' + secrets.token_hex(16)
    handle = wintypes.HANDLE(kernel.CreateEventW(None, True, False, name))
    if not handle:
        return None
    try:
        child = processes.launch_window([sys.executable, '--check-update', name],
                                 env={**os.environ, 'PYINSTALLER_RESET_ENVIRONMENT': '1'})
        for _ in range(150):
            if kernel.WaitForSingleObject(handle, 100) == 0:
                return child
            if child.poll() is not None:
                return None
        child.terminate()
        return None
    finally:
        kernel.CloseHandle(handle)


def configure_windows(api, key, version):
    api.win_sparkle_set_app_details.argtypes = [ctypes.c_wchar_p] * 3
    api.win_sparkle_set_app_details('ForeverLink', 'ForeverLink', version)
    if api.win_sparkle_set_eddsa_public_key(key) != 1:
        raise ValueError('Invalid update key')
    api.win_sparkle_set_appcast_url(f'https://wowforeverlink.com/updates/windows/{version}.xml'.encode())
    api.win_sparkle_set_automatic_check_for_updates(0)
    if api.win_sparkle_get_automatic_check_for_updates() != 0:
        raise ValueError('Cannot disable scheduled checks')
    api.win_sparkle_init()
    api.win_sparkle_check_update_with_ui()


def windows_main(event):
    from ctypes import wintypes
    import re
    if not re.fullmatch(r'Local\\ForeverLinkUpdate-[0-9a-f]{32}', event):
        return 1
    driver, key = _settings()
    version = json.loads((Path(sys._MEIPASS) / 'data/helper-release.json').read_bytes())['version']
    kernel = ctypes.WinDLL('kernel32')
    kernel.OpenEventW.restype = wintypes.HANDLE
    handle = wintypes.HANDLE(kernel.OpenEventW(2, False, event))
    if not handle:
        return 1
    # WinSparkle is cdecl and calls into the application on its own UI thread.
    api = ctypes.CDLL(str(driver))
    done = threading.Event()
    close = ctypes.CFUNCTYPE(None)(done.set)

    @ctypes.CFUNCTYPE(ctypes.c_int, ctypes.c_wchar_p)
    def install(path):
        try:
            if Path(path).suffix.lower() != '.exe':
                return -1
            processes.launch_window([path, '--update'], env={**os.environ, 'PYINSTALLER_RESET_ENVIRONMENT': '1'})
            return 1
        except (ValueError, OSError):
            return -1

    api.win_sparkle_set_user_run_installer_callback(install)
    api.win_sparkle_set_update_dismissed_callback(close)
    api.win_sparkle_set_shutdown_request_callback(close)
    configure_windows(api, key, version)
    kernel.SetEvent(handle)
    kernel.CloseHandle(handle)
    done.wait()
    api.win_sparkle_cleanup()
    return 0
