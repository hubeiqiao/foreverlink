"""Run snapshot refreshes and the live follower together."""
import argparse
from contextlib import ExitStack, redirect_stderr, suppress
import faulthandler
import io
import multiprocessing
import os
from pathlib import Path
import shutil
import signal
import sqlite3
import subprocess
import sys
import threading
import time

from forever_config import DEFAULT_CONFIG, REPO_ROOT, GameNotFound, NoCharacterSave, first_player, load_config
from feedback import pull_feedback
import cloud_route
import launch_agent
import live
import processes
from setup_step import waiting_step
from state_files import file_lock, log_fault
import store_app
from sync import NetworkStartup, StartupRetry, UPLOAD_ERRORS, http_detail, network_error, refresh, upload_status
from wow_paths import UnsafeLink


class Stamped:
    """Prefixes each stderr line with local time, so background logs show when a failure happened."""

    def __init__(self, stream):
        self.stream, self.fresh = stream, True

    def write(self, text):
        out = []
        for part in text.splitlines(keepends=True):
            if self.fresh:
                out.append(time.strftime('%Y-%m-%d %H:%M:%S '))
            out.append(part)
            self.fresh = part.endswith('\n')
        with suppress(OSError):  # A full disk must not stop the thread that reports it.
            self.stream.write(''.join(out))
        return len(text)

    def flush(self):
        with suppress(OSError):
            self.stream.flush()


MARKER_CHECK = 5  # Seconds between looks at the addon marker and the game's save.
SAVE_GAP = 30  # Shortest wait between two reads of the saves, for a player who types /reload again and again.


def waiting_status(error, path=None):
    """Name why no character is selected yet; a bare class name says nothing to the player."""
    if path and isinstance(error, (NoCharacterSave, GameNotFound)):
        try:
            return waiting_step(path)
        except (OSError, ValueError, TypeError, subprocess.SubprocessError):
            pass
    return str(error) if isinstance(error, ValueError) and str(error) else upload_status(error)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--config', type=Path, default=DEFAULT_CONFIG)
    parser.add_argument('--local', action='store_true', help='Skip all uploads, even with a Cloudflare configuration')
    parser.add_argument('--once', action='store_true', help='Capture one saved snapshot and one log batch')
    parser.add_argument('--autostart-log', type=Path, help=argparse.SUPPRESS)
    cloud = parser.add_mutually_exclusive_group()
    cloud.add_argument('--register-cloud', action='store_const', const='register', dest='cloud_action',
                       help='Set up ForeverLink Cloud and display a pairing code')
    cloud.add_argument('--pair', action='store_const', const='pair', dest='cloud_action',
                       help='Display a fresh ForeverLink Cloud pairing code and the active connection count')
    cloud.add_argument('--pair-page', action='store_const', const='page', dest='cloud_action',
                       help='Open ForeverLink on this computer. Click Connect another AI if shown, then Get pairing code')
    cloud.add_argument('--link-browser', action='store_const', const='link', dest='cloud_action',
                       help='Link your default browser, so AI apps connect there with one Allow and no code')
    cloud.add_argument('--pairing-shortcut', action='store_const', const='shortcut', dest='cloud_action',
                       help=argparse.SUPPRESS)
    parser.add_argument('--open-only', action='store_true', help=argparse.SUPPRESS)
    cloud.add_argument('--rotate-cloud-token', action='store_const', const='rotate', dest='cloud_action',
                       help='Replace the ForeverLink Cloud upload token')
    cloud.add_argument('--cloud-account-id', action='store_const', const='account-id', dest='cloud_action',
                       help='Read the ForeverLink Cloud account ID from the private local settings')
    cloud.add_argument('--recover-cloud-account', action='store_const', const='recover', dest='cloud_action',
                       help='Recover the existing Cloud account during an owner-enabled recovery window')
    cloud.add_argument('--delete-cloud-account', action='store_const', const='delete', dest='cloud_action',
                       help='Erase your hosted account and unlink this companion')
    args = parser.parse_args()
    os.umask(0o077)
    if args.cloud_action == 'link':
        import webbrowser
        from cloud_client import link_browser
        from sync import UPLOAD_ERRORS, upload_status

        try:
            url = link_browser(args.config)
        except (*UPLOAD_ERRORS, OSError, ValueError, TypeError) as error:
            print(f'Could not link the browser ({error if type(error) is ValueError else upload_status(error)}).', file=sys.stderr)
            return 1
        # The URL is a one-time secret, so it goes to the browser and never to the terminal.
        if not webbrowser.open(url):
            print('Could not open a browser. To connect an AI app, start in the app or double-click ForeverLink (formerly ForeverLink Pairing) on the desktop. Click Connect another AI if shown, then Get pairing code.', file=sys.stderr)
            return 1
        print('ForeverLink opened in your browser to link it. Then, in ChatGPT, Claude or another AI app, choose Connect and Allow read access.')
        return 0
    if args.cloud_action in ('page', 'shortcut'):
        import pair_page

        if args.cloud_action == 'page':
            # Setup waits for the companion it just started and never serves the page itself.
            if args.open_only:
                return pair_page.open_page(args.config, wait=20, serve=False)
            from launch_agent import start_helper
            started = getattr(sys, 'frozen', False) and not pair_page.launch_url(args.config, pair_page.PORT) and start_helper(args.config)
            return pair_page.open_page(args.config, wait=20 if started else 3)
        try:
            made = pair_page.create_shortcut(args.config, executable=sys.executable if getattr(sys, "frozen", False) else None)
        except (OSError, subprocess.SubprocessError) as error:
            print(f'Could not create the ForeverLink shortcut ({type(error).__name__})', file=sys.stderr)
            return 1
        print(f'ForeverLink shortcut: {made}' if made else 'No desktop folder for the ForeverLink shortcut.')
        return 0
    if args.cloud_action:
        from cloud_client import cloud_command

        return cloud_command(args.config, args.cloud_action)
    if not args.autostart_log:
        if not sys.stderr.isatty():
            sys.stderr = Stamped(sys.stderr)
        return run(args)

    # Task Scheduler's Exec action has no environment or stderr settings.
    from launch_agent import autostart_path

    os.environ['PATH'] = autostart_path(sys.executable, sys.platform)
    try:
        args.autostart_log.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        log = args.autostart_log.open('a', encoding='utf-8', buffering=1)
    except OSError:
        log = open(os.devnull, 'w', encoding='utf-8')  # Working without a log beats not working.
    with log, redirect_stderr(Stamped(log)):
        return run(args)


def news_loop(state_dir, region, node):
    script = REPO_ROOT / 'server/news-refresh.mjs'
    while True:
        try:
            processes.run([node, str(script), '--state-dir', str(state_dir), '--region', region or 'US'],
                          check=True, timeout=150, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        except (OSError, subprocess.SubprocessError) as error:
            print(f'Official news refresh failed ({type(error).__name__})', file=sys.stderr)
        threading.Event().wait(1800)  # Not time.sleep, which tests replace for every thread at once.


def register_stack_dump(stack):
    if os.name != 'posix' or not hasattr(signal, 'SIGUSR1'):
        return
    from launch_agent import log_file, stack_log

    path = stack_log(log_file(sys.platform, Path.home()))
    try:
        path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        log = stack.enter_context(path.open('a', encoding='utf-8'))
        faulthandler.register(signal.SIGUSR1, file=log, all_threads=True)
    except (OSError, RuntimeError) as error:
        print(f'Could not register companion stack dumps ({type(error).__name__})', file=sys.stderr)
    else:
        stack.callback(faulthandler.unregister, signal.SIGUSR1)


def bundle_paths():
    """Everything the one-file build unpacked into the temporary folder at this start."""
    root = getattr(sys, '_MEIPASS', None) if getattr(sys, 'frozen', False) and os.name == 'posix' else None
    if not root:
        return []
    # os.walk lists linked folders without entering them.
    return [root, *(os.path.join(folder, name) for folder, folders, files in os.walk(root) for name in (*folders, *files))]


def keep_bundle(paths):
    """Mark the unpacked files as in use and return whether all of them still exist.

    macOS deletes files in the temporary folder that nobody used for three days. Each snapshot
    worker loads its modules and data from there, so a long-running helper would stop saving.
    """
    complete = True
    for path in paths:
        try:
            os.utime(path, follow_symlinks=False)
        except FileNotFoundError:
            complete = False
        except OSError:
            pass
    return complete


def clear_old_bundles(current):
    """Delete what earlier starts of this program unpacked and a forced end, such as in Task Manager, left behind.

    Every helper process has its Python library loaded, and Windows refuses to delete a loaded library. So that file
    goes first, and a copy in use loses nothing. Renaming the folder proves nothing: Windows allows it.
    """
    current = Path(current)
    for folder in current.parent.glob('_MEI*'):
        with suppress(OSError):
            # Other programs unpack into folders with the same name. A new one may still be filling.
            if (folder == current or folder.is_symlink() or folder.is_junction()
                    or not (folder / 'data/helper-release.json').is_file() or not (folder / 'addon/ForeverLink').is_dir()
                    or time.time() - folder.stat().st_mtime < 600):
                continue
            for library in folder.glob('python3[0-9]*.dll'):  # Not python3.dll, which a helper may leave unloaded.
                library.unlink()
            shutil.rmtree(folder)


def snapshot_worker(config, player, attempts, result, quiet_until):
    with result, redirect_stderr(io.StringIO()) as log:
        failure = None
        transport = False
        cloud_route.remember(config.config_path)
        if config.cloud and config.origin:
            cloud_route.recheck(config.origin)  # Here a slow look back cannot hold up the live capture.
        try:
            refresh(config, player, attempts=attempts, quiet_until=quiet_until)
        except (*UPLOAD_ERRORS, OSError, ValueError, subprocess.SubprocessError) as error:
            failure = http_detail(error)
            transport = network_error(error)
        result.send((failure, log.getvalue(), transport))


def save_stamp(config):
    """Changes when the game writes the addon's save."""
    if not config.account:
        return None
    try:
        info = (config.game / 'WTF/Account' / config.account / 'SavedVariables/ForeverLink.lua').lstat()
        return info.st_size, info.st_mtime_ns
    except OSError:
        return None


def refresh_snapshot(config, player, *, attempts=1, retry=None):
    started = time.monotonic()
    context = multiprocessing.get_context('spawn')
    receiver, sender = context.Pipe(duplex=False)
    transport = False
    worker = context.Process(target=snapshot_worker, daemon=True,
                             args=(config, player, attempts, sender, retry.until if retry else None))
    try:
        with receiver, sender:
            worker.start()
            sender.close()
            try:
                failure, log, transport = receiver.recv()
                if log:
                    sys.stderr.write(log)
            except EOFError:
                failure = 'worker exited without a result'
            finally:
                worker.join()
            if worker.exitcode:
                transport = False
                failure = f'worker exit status {worker.exitcode}'
    except OSError as error:
        failure = upload_status(error)
    finally:
        if worker.pid is None or worker.exitcode is not None:
            worker.close()
        elapsed = time.monotonic() - started
    if retry:
        if transport:
            if retry.defer():
                return False
        else:
            retry.reset()
    if elapsed > 10:
        sys.stderr.write(f'Snapshot refresh took {elapsed:.1f}s\n')
    if failure is not None:
        sys.stderr.write(f'Snapshot refresh failed ({failure})\n')
    sys.stderr.flush()
    return failure is None


def run(args):
    startup = NetworkStartup() if not args.once else None
    bundle, bundle_lost = bundle_paths() if not args.once else [], threading.Event()
    if sys.platform == 'win32' and getattr(sys, 'frozen', False) and not args.once:
        packaged = processes.package_family()
        # The program folder of the Store app is read-only.
        processes.obey_stop_requests(launch_agent.windows_home() if packaged else Path(sys.executable).parent)
        if packaged and (parent := os.environ.pop(store_app.WATCHER, '')).isdecimal():
            processes.end_with(int(parent))
    # Nobody sees a start at sign-in fail. The game drive may appear later, and settings can be busy for a moment.
    background = bool(args.autostart_log) and not args.once
    logged = None
    while True:
        try:
            config = load_config(args.config, local=args.local)
            break
        except (OSError, ValueError, TypeError) as error:
            message = str(error) if type(error) is ValueError else upload_status(error)
            if message != logged:
                print(f'Companion setup failed ({message})', file=sys.stderr)
                logged = message
            if not background:
                return 1
            time.sleep(10)
    cloud_route.remember(args.config.expanduser().resolve())

    def busy():
        print('Companion is already running for this state directory.', file=sys.stderr)

    other = ExitStack()
    if sys.platform == 'win32' and getattr(sys, 'frozen', False) and not args.once and not processes.package_family():
        other.enter_context(store_app.store_helper_excluded(on_wait=busy))
    with other, file_lock(config.state_dir / 'companion.lock', wait=background, on_wait=busy, interval=10) as acquired, ExitStack() as stack:
        if not acquired:
            busy()
            return 0
        if processes.package_family() and not args.once:
            stack.enter_context(store_app.downloaded_helper_excluded(config.state_dir, on_wait=busy))
        if sys.platform == 'win32' and getattr(sys, 'frozen', False) and not args.once:
            threading.Thread(target=clear_old_bundles, args=(sys._MEIPASS,), daemon=True, name='old-bundles').start()
        register_stack_dump(stack)
        if config.cloud and not args.once:
            from pair_page import serve_in_background

            serve_in_background(args.config)
        def wait_for_player():
            logged = None
            while True:
                try:
                    return first_player(load_config(args.config, local=args.local))
                except (*UPLOAD_ERRORS, OSError, ValueError, subprocess.SubprocessError) as error:
                    status = waiting_status(error, args.config if config.cloud else None)
                    if status != logged:
                        print(status, file=sys.stderr)
                        logged = status
                    if args.once:
                        return None, None
                    time.sleep(10)

        config, player = wait_for_player()
        if config is None:
            return 1

        def account_changed():
            nonlocal settings_revision
            try:
                revision = config.config_path.stat().st_mtime_ns
                if revision != settings_revision:
                    updated = load_config(config.config_path)
                    settings_revision = revision
                    return (not updated.account_pending and updated.write_token and
                            (updated.game, updated.account, updated.origin) != (config.game, config.account, config.origin))
            except (OSError, ValueError):
                pass  # The settings may be replaced while polling.
            return False

        def snapshot_loop(current, stop):
            from helper_mark import mark_helper, mark_stamp

            marked = None

            def mark():
                nonlocal marked
                try:
                    mark_helper(config.game, config.state_dir)
                except OSError as error:
                    print(f'Could not update the addon marker ({upload_status(error)})', file=sys.stderr)
                marked = mark_stamp(config.game)

            retry = StartupRetry(startup)
            while not stop.is_set():
                saved = save_stamp(config)
                if not keep_bundle(bundle):
                    # The Mac can sleep past the cleanup age. Only a new start unpacks the files again.
                    print('Some of the helper\'s temporary files were removed. Stopping so it can restart with a fresh copy.',
                          file=sys.stderr, flush=True)
                    bundle_lost.set()
                    return
                if refresh_snapshot(config, current, retry=retry) and config.cloud:
                    mark()
                if not retry.delay:
                    sync_feedback()
                # The game reads the marker only at login, often seconds after an addon update replaced it.
                ended = time.monotonic()
                again, seen = ended + (retry.delay or 300), saved
                while (left := again - time.monotonic()) > 0 and not stop.wait(min(MARKER_CHECK, left)):
                    if marked and mark_stamp(config.game) not in (marked, None):
                        mark()
                    # The game saves at /reload and logout, one addon after the other. Read it once that has settled.
                    now = save_stamp(config)
                    if now not in (saved, None) and now == seen and not retry.delay and time.monotonic() - ended >= SAVE_GAP:
                        break
                    seen = now

        def stop_capture():
            return bundle_lost.is_set() or bool(config.cloud and account_changed())

        def sync_feedback():
            try:
                pull_feedback(config)
            except (*UPLOAD_ERRORS, OSError, ValueError, KeyError, TypeError):
                pass  # The Worker holds unacknowledged reports for the next pull.

        if args.once:
            if not refresh_snapshot(config, player, attempts=3):
                return 1
            sync_feedback()
        else:
            if config.official_news and not config.origin:
                node = config.news_node or os.environ.get('FOREVER_NEWS_NODE') or shutil.which('node')
                if not node and sys.platform == 'win32':
                    candidate = Path(os.environ.get('ProgramFiles', 'C:/Program Files')) / 'nodejs/node.exe'
                    node = str(candidate) if candidate.is_file() else None
                if node:
                    threading.Thread(target=news_loop, args=(config.state_dir, config.region or player.region, node),
                                     daemon=True).start()
        delay = 0
        try:
            while True:
                cloud = {'cloud_interval': config.cloud_live_interval, 'config_path': config.config_path} if config.cloud else {}
                settings_revision = None
                stop = threading.Event()
                worker = None
                if not args.once:
                    worker = threading.Thread(target=snapshot_loop, args=(player, stop), daemon=True)
                    worker.start()
                started, fault = time.monotonic(), None
                try:
                    if args.once:
                        live.run(config.game, config.origin, config.state_dir / 'live-state.json', once=True,
                                 player=player, token=config.write_token, region=config.region, **cloud)
                        break
                    player = live.run(config.game, config.origin, config.state_dir / 'live-state.json',
                                      player=player, token=config.write_token, region=config.region,
                                      config=config, startup=startup,
                                      stop_capture=stop_capture, **cloud)
                except (OSError, sqlite3.OperationalError) as error:
                    if args.once or isinstance(error, UnsafeLink):
                        raise
                    fault = error
                finally:
                    stop.set()
                    if worker:
                        worker.join()
                if bundle_lost.is_set():
                    return 1  # launchd and systemd start the helper again after any exit.
                if fault is not None:
                    # A locked file or a full disk passes. Capture resumes from its last checkpoint.
                    log_fault(fault)
                    delay = min(300, 2 * delay or 5) if time.monotonic() - started < 600 else 5
                    time.sleep(delay)
                    continue
                if player is None:
                    if not config.cloud:
                        break
                    config, player = wait_for_player()
        except (*UPLOAD_ERRORS, OSError, ValueError, sqlite3.Error, subprocess.SubprocessError) as error:
            print(f'Live capture failed ({upload_status(error)})', file=sys.stderr)
            return 1
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
