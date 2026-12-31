# Build dist\ForeverLinkSetup.exe. This file is an input of the program: see tools/helper-release.mjs.
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$env:PYINSTALLER_COMPILE_BOOTLOADER = '1'
$env:PYINSTALLER_BOOTLOADER_WAF_ARGS = '--check-c-compiler=msvc'
$venv = Join-Path $env:RUNNER_TEMP 'foreverlink-build'
python -m venv $venv
$python = Join-Path $venv 'Scripts\python.exe'
& $python -m pip install --require-hashes -r installer/requirements-build-backend.txt
$log = Join-Path $env:RUNNER_TEMP 'foreverlink-bootloader-build.log'
& $python -m pip install --require-hashes -r installer/requirements-build.txt `
  --no-build-isolation --no-cache-dir --no-binary=pyinstaller --verbose 2>&1 | Tee-Object -FilePath $log
if (!(Select-String -Path $log -Pattern 'Linking .*\breleasew[\\/]runw\.exe\b' -Quiet)) {
  throw 'The PyInstaller build did not link the Windows release windowed bootloader.'
}
& $python installer/update_dependencies.py
& $python -m PyInstaller --noconfirm installer/ForeverLink.spec
