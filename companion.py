"""Run snapshot refreshes and the live follower together."""
import argparse
from contextlib import redirect_stderr
import os
from pathlib import Path
import shutil
import subprocess
import sys
import threading
import time

from forever_config import DEFAULT_CONFIG, discover, load_config
import live
from state_files import file_lock
from sync import UPLOAD_ERRORS, refresh, upload_status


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
        self.stream.write(''.join(out))
        return len(text)

    def flush(self):
        self.stream.flush()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--config', type=Path, default=DEFAULT_CONFIG)
    parser.add_argument('--local', action='store_true', help='Skip all uploads, even with a Cloudflare configuration')
    parser.add_argument('--once', action='store_true', help='Capture one saved snapshot and one log batch')
    parser.add_argument('--autostart-log', type=Path, help=argparse.SUPPRESS)
    args = parser.parse_args()
    os.umask(0o077)
    if not args.autostart_log:
        if not sys.stderr.isatty():
            sys.stderr = Stamped(sys.stderr)
        return run(args)

    # Task Scheduler's Exec action has no environment or stderr settings.
    from launch_agent import autostart_path

    os.environ['PATH'] = autostart_path(sys.executable, sys.platform)
    args.autostart_log.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    with args.autostart_log.open('a', encoding='utf-8', buffering=1) as log, redirect_stderr(Stamped(log)):
        return run(args)


def news_loop(state_dir, region, node):
    script = Path(__file__).with_name('news-refresh.mjs')
    while True:
        try:
            subprocess.run([node, str(script), '--state-dir', str(state_dir), '--region', region or 'US'],
                           check=True, timeout=150, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        except (OSError, subprocess.SubprocessError) as error:
            print(f'Official news refresh failed ({type(error).__name__})', file=sys.stderr)
        time.sleep(1800)


def run(args):
    try:
        config = load_config(args.config, local=args.local)
    except (OSError, ValueError, TypeError) as error:
        message = str(error) if type(error) is ValueError else type(error).__name__
        print(f'Companion setup failed ({message})', file=sys.stderr)
        return 1
    with file_lock(config.state_dir / 'companion.lock', wait=False) as acquired:
        if not acquired:
            print('Companion is already running for this state directory.', file=sys.stderr)
            return 0
        while True:
            try:
                player = discover(config)
                break
            except ValueError as error:
                print(error, file=sys.stderr)
                if args.once:
                    return 1
                time.sleep(10)

        def snapshot_loop():
            while True:
                try:
                    refresh(config, player, attempts=3 if args.once else 1)
                    if args.once:
                        return True
                except (*UPLOAD_ERRORS, OSError, ValueError, subprocess.SubprocessError) as error:
                    print(f'Snapshot refresh failed ({upload_status(error)})', file=sys.stderr)
                    if args.once:
                        return False
                time.sleep(300)

        if args.once:
            if not snapshot_loop():
                return 1
        else:
            threading.Thread(target=snapshot_loop, daemon=True).start()
            if config.official_news and not config.origin:
                node = config.news_node or os.environ.get('FOREVER_NEWS_NODE') or shutil.which('node')
                if not node and sys.platform == 'win32':
                    candidate = Path(os.environ.get('ProgramFiles', 'C:/Program Files')) / 'nodejs/node.exe'
                    node = str(candidate) if candidate.is_file() else None
                if node:
                    threading.Thread(target=news_loop, args=(config.state_dir, config.region or player.region, node),
                                     daemon=True).start()
        try:
            live.run(config.game, config.origin, config.state_dir / 'live-state.json', once=args.once,
                     player=player, token=config.write_token, region=config.region)
        except (*UPLOAD_ERRORS, OSError, ValueError, subprocess.SubprocessError) as error:
            print(f'Live capture failed ({upload_status(error)})', file=sys.stderr)
            return 1
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
