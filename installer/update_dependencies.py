"""Fetch native dependencies only at build time. Keep upstream notices with the binaries."""
import base64
import hashlib
import io
import os
from pathlib import Path
import subprocess
import sys
import zipfile

ARCHIVES = {
    'darwin': ('sparkle-project/Sparkle/releases/download/2.11.2/Sparkle-2.11.2.tar.xz',
               '5bf1bedbee125ed4de7fa2499969976ba5bd8e2a5bd0c2e3a6ad8757178ac528'),
    'win32': ('vslavik/winsparkle/releases/download/v0.9.4/WinSparkle-0.9.4.zip',
              '6037df37fc263bd1650a1c4949681a9d40ffe991d01f35892a406cb5d103c976'),
}


def verified(platform, data):
    if hashlib.sha256(data).hexdigest() != ARCHIVES[platform][1]:
        raise ValueError('Unexpected update dependency digest')
    return data


def prepare(platform, folder, public):
    if not public:
        return
    if len(base64.b64decode(public, validate=True)) != 32:
        raise ValueError('Expected an Ed25519 public key')
    folder.mkdir(parents=True, exist_ok=True)
    curl = '/usr/bin/curl' if platform == 'darwin' else str(Path(os.environ['SystemRoot']) / 'System32/curl.exe')
    data = verified(platform, subprocess.check_output([
        curl, '-q', '--proto', '=https', '--proto-redir', '=https', '--retry', '3', '-fsSL',
        'https://github.com/' + ARCHIVES[platform][0]]))
    if platform == 'win32':
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            for name in ('x64/Release/WinSparkle.dll', 'COPYING', 'COPYING.expat'):
                (folder / Path(name).name).write_bytes(archive.read('WinSparkle-0.9.4/' + name))
    else:
        subprocess.run(['/usr/bin/tar', '-xJf', '-', '-C', str(folder), './Sparkle.framework', './LICENSE'],
                       input=data, check=True)
    (folder / 'public.key').write_text(public, encoding='ascii')


if __name__ == '__main__':
    prepare(sys.platform, Path(os.environ['RUNNER_TEMP']) / 'native-update',
            os.environ.get('FOREVERLINK_UPDATE_PUBLIC_KEY'))
