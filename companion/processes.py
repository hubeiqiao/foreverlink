"""Start console helpers (tasklist, whoami, icacls, schtasks, luajit, node) without opening a window.

The autostart task runs pythonw.exe, which has no console. On Windows every console program it
starts would otherwise get a console window of its own that flashes over the game.
"""
import os
import re
import subprocess

CREATE_NO_WINDOW = getattr(subprocess, 'CREATE_NO_WINDOW', 0x08000000)
SID = re.compile(rb'S-1-(?:\d+-)+\d+')


def hidden(options):
    if os.name != 'nt':
        return options
    return {**options, 'creationflags': options.get('creationflags', 0) | CREATE_NO_WINDOW}


def run(args, **options):
    return subprocess.run(args, **hidden(options))


def check_output(args, **options):
    return subprocess.check_output(args, **hidden(options))


def windows_sid():
    """The current account's SID from `whoami /user`, whatever the console code page or account name."""
    output = check_output(['whoami', '/user', '/fo', 'csv', '/nh'], stderr=subprocess.DEVNULL)
    # The SID is ASCII in every code page. Drop UTF-16 padding instead of guessing the encoding.
    found = SID.findall(output.replace(b'\0', b''))
    if not found:
        raise ValueError('Could not identify the Windows account for private settings.')
    return found[-1].decode('ascii')
