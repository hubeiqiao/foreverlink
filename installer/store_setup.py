"""Set up the Microsoft Store build. Windows has already installed the program, so this adds the addon and settings,
takes over from a helper that ForeverLinkSetup.exe installed, and removes that one's startup only when this one runs."""
from contextlib import ExitStack, suppress
import json
from pathlib import Path
import shutil
import subprocess

import launch_agent
import pair_page
import processes
import store_app
from cloud_client import write_private_config
from forever_config import validate_save_folders
from setup_step import missing_step
from state_files import file_lock

STATE = '.forever-state'


def configured(setup):
    """Set up completely. A setup that was cut off leaves its pause mark and has to run again, as does a lost addon."""
    home = setup.permanent_home()
    if not (home / setup.CONFIG).is_file() or (home / launch_agent.TASK_PAUSED).is_file():
        return False
    game = setup.configured_game()
    return bool(game) and missing_step(game) != 'addon'  # Only the setup window can put the addon back.


def open_home(setup):
    if not setup.home_url(0):
        store_app.start()
    return pair_page.open_page(setup.permanent_home() / setup.CONFIG, wait=30, serve=False, report_errors=False)


def resume_own(home):
    (home / processes.STOP_REQUEST).unlink(missing_ok=True)


def pause_own(home, recovery, *, wait=20):
    """Stop this build's helper. Its watcher starts it again when the request is gone."""
    lock = home / STATE / 'companion.lock'
    if not lock.is_file():
        return
    recovery.callback(resume_own, home)
    (home / processes.STOP_REQUEST).write_text('ForeverLink Setup asks the running helper to stop.\n', encoding='ascii')
    with file_lock(lock, timeout=wait) as stopped:
        if not stopped:
            raise launch_agent.InstallError('The helper of this app did not stop')


def pause_downloaded(setup, home, recovery):
    """Stop the downloaded helper and switch its startup task off. Return whether it has such a task.

    Windows may keep files that a packaged app creates in AppData private, so its stop request can go unheard. Then the
    Windows Restart Manager ends it, as it ends any program that an installer replaces. The pause mark stays in our home."""
    program = launch_agent.downloaded_home() / launch_agent.helper_program('win32')
    task = launch_agent.windows_task_exists(setup.task_call)

    def resume():
        launch_agent.resume_windows_task(setup.task_call, home)
        with suppress(launch_agent.InstallError):
            setup.task_call('/Run')

    if task:
        if launch_agent.pause_windows_task(setup.task_call, home):
            recovery.callback(resume)
        launch_agent.stop_windows_helper(setup.task_call, program)
    else:
        try:
            processes.end_program(program)
        except processes.ProgramRunning as error:
            raise launch_agent.HelperRunning from error
    return task


def import_settings(setup, source, config):
    """Copy the settings and history of the downloaded helper, so that its characters and AI apps stay linked.
    The originals stay where they are."""
    data = setup.read_owned_config(source)
    if data.get('wow_dir'):
        data['wow_dir'] = str(source.parent / Path(data['wow_dir']).expanduser())
    state = Path(data.pop('state_dir', None) or STATE).expanduser()
    state = (source.parent / state).resolve()
    home = config.parent
    if state.is_dir():
        shutil.rmtree(home / STATE, ignore_errors=True)
        shutil.copytree(state, home / STATE, ignore=shutil.ignore_patterns('*.lock', '*.tmp'))
    for name in ('goals.json', 'cloud-route.json', 'language'):
        with suppress(FileNotFoundError):
            shutil.copyfile(source.with_name(name), home / name)
    write_private_config(config, data)  # Last, so that a copy that was cut off starts over.


def retire_downloaded(setup, home, task):
    """This helper answers. Remove the old startup task, unless nothing would start ForeverLink at sign-in then."""
    with suppress(OSError, ValueError, subprocess.SubprocessError):
        pair_page.remove_shortcut(launch_agent.downloaded_home() / setup.CONFIG, 'win32')
    if task and store_app.startup_state() in store_app.STARTS:
        with suppress(launch_agent.InstallError):
            launch_agent.remove_windows_task(launch_agent.WINDOWS_TASK, launch_agent.downloaded_home() /
                                             launch_agent.helper_program('win32'), call=setup.task_call)
    (home / launch_agent.TASK_PAUSED).unlink(missing_ok=True)


def install(setup, game, show, *, choose=False):
    """Return whether existing settings were kept. Raises what setup already reports."""
    home = setup.permanent_home()
    config, source = home / setup.CONFIG, launch_agent.downloaded_home() / setup.CONFIG
    home.mkdir(parents=True, exist_ok=True)
    with file_lock(home / 'setup.lock', wait=False) as acquired, ExitStack() as recovery:
        if not acquired:
            raise launch_agent.InstallError('busy')
        validate_save_folders(game)
        show('addon')
        setup.install_addon(setup.PAYLOAD / 'addon' / setup.ADDON, game)
        show('config')
        pause_own(home, recovery)
        task = pause_downloaded(setup, home, recovery)
        if not config.exists():
            recovery.callback(config.unlink, missing_ok=True)
            if source.is_file():
                import_settings(setup, source, config)
        with file_lock(config.with_name(config.name + '.lock'), timeout=5) as locked:
            if not locked:
                raise launch_agent.InstallError('busy')
            kept = setup.prepare_config(config, game, choose, recovery)
        show('start')
        recovery.callback(pause_own, home, ExitStack())  # A helper that never answered must not run beside the old one.
        resume_own(home)
        store_app.start()
        if not setup.home_url(60):
            raise launch_agent.InstallError('The new helper did not answer')
        recovery.pop_all()
        retire_downloaded(setup, home, task)
        return kept
