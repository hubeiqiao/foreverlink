"""Extract the server of a pinned commit into a directory, for cross-version storage tests."""
import io
from pathlib import Path
import subprocess
import sys
import zipfile

from legacy_addon import pinned_repo

commit, root = sys.argv[1], Path(sys.argv[2])
archive = subprocess.check_output(['git', 'archive', '--format=zip', commit, 'server', 'data'], cwd=pinned_repo(commit, root))
with zipfile.ZipFile(io.BytesIO(archive)) as files:
    files.extractall(root)
