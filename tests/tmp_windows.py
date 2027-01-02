"""Temporary: real Edge windows of the setup and home pages. Runner only."""
import ctypes, os, sys, threading, time, types, unittest
from ctypes import wintypes
from pathlib import Path
sys.path[:0] = [str(Path(__file__).parents[1] / 'companion'), str(Path(__file__).parents[1])]
from PIL import ImageGrab
from tests import test_pair_page as base
from installer import foreverlink_setup as setup, setup_page
pair_page, user = base.pair_page, ctypes.windll.user32
shots = Path(os.environ['RUNNER_TEMP']) / 'shots'; shots.mkdir(exist_ok=True)


def windows():
    found = []
    @ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
    def each(window, _):
        text, kind, rect = ctypes.create_unicode_buffer(256), ctypes.create_unicode_buffer(256), wintypes.RECT()
        user.GetWindowTextW(window, text, 256); user.GetClassNameW(window, kind, 256)
        if user.IsWindowVisible(window) and kind.value.startswith('Chrome_WidgetWin') and text.value:
            user.GetWindowRect(window, ctypes.byref(rect))
            found.append((text.value, rect.right - rect.left, rect.bottom - rect.top))
        return True
    user.EnumWindows(each, 0)
    return found


class Show(base.PairingPageTests):
    def runTest(self):
        summary = self.home_fixture()
        bad = []
        def look(name, wait=7):
            time.sleep(wait); now = windows(); ImageGrab.grab().save(shots / (name + '.png'))
            print(name, now, flush=True); return [w for w in now if w[0] == 'ForeverLink']
        def check(name, ok):
            print('ok' if ok else 'BAD', name, flush=True); ok or bad.append(name)
        home = lambda: pair_page.launch_url(self.settings, self.port)
        want = pair_page.home_page.window_size(*pair_page.processes.work_area())
        near = lambda window, size: abs(window[1] - size[0]) < 41 and abs(window[2] - size[1]) < 41
        print('work area', pair_page.processes.work_area(), 'home', want, flush=True)

        def setup_window():
            api = types.SimpleNamespace(**{k: getattr(setup, k) for k in dir(setup) if not k.startswith('__')})
            api.setup_kind, api.already_installed = (lambda: 'repair'), (lambda: False)
            api.configured_game = lambda: Path('C:/Games/World of Warcraft/_forever_')
            page = setup_page.Page(api, setup.TEXT['en'], remove=False)
            server = setup_page.Server(page, setup.PAYLOAD)
            threading.Thread(target=server.serve_forever, daemon=True).start()
            setup_page.open_window(server.url)
            return page
        with base.patch('cloud_client.cloud_request', return_value=summary):
            pair_page.open_window(home())
            seen = look('1-home', 15); check('home size', len(seen) == 1 and near(seen[0], want))
            page = setup_window()
            seen = look('2-setup-beside-home'); check('setup beside home', len(seen) == 2 and any(near(w, (820, 890)) for w in seen))
            page.go = home()
            seen = look('3-setup-became-home', 10); check('setup became home', len(seen) == 1 and near(seen[0], want))
            for index in range(3):
                pair_page.open_window(home()); seen = look(f'4-again-{index}'); check(f'again {index}', len(seen) == 1 and near(seen[0], want))
            for _ in range(3):
                pair_page.open_window(home())
            seen = look('5-three-at-once', 10); check('three at once', len(seen) == 1)
            pair_page.processes.launch_window([pair_page.edge(), '--new-window', home()])
            look('6-tab'); pair_page.open_window(home())
            now = (look('7-tab-and-window'), windows())[1]
            check('tab stays', len(now) == 2 and sum(w[0] == 'ForeverLink' for w in now) == 1)
        self.assertEqual(bad, [])


if __name__ == '__main__':
    unittest.TextTestRunner(verbosity=2).run(Show('runTest')).wasSuccessful() or sys.exit(1)
