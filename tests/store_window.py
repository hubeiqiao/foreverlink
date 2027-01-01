"""Show the plain setup window with the words of the Store build. tests/store-screens.ps1 takes its picture."""
import ctypes
from pathlib import Path
import sys
import tkinter as tk

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT), str(ROOT / 'companion')]

import processes

processes.package_family = lambda: 'PLACEHOLDER'

from installer import foreverlink_setup as setup, setup_window

language, scale, game = sys.argv[1], int(sys.argv[2]), Path(sys.argv[3])
ctypes.windll.user32.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))  # As program.manifest does for the package.
setup.configured_game = lambda: game


class Display(tk.Tk):
    def __init__(self):
        super().__init__()
        self.tk.call('tk', 'scaling', 96 * scale / 100 / 72)  # What Tk reads from a display at this scale.


tk.Tk = Display
setup_window.show(setup, setup.TEXT['zh-CN' if language == 'zh' else 'en'])
