# Install or upgrade ForeverLink on a throwaway GitHub runner and check how Windows starts it.
param(
  [Parameter(Mandatory)][string]$New,
  [string]$Old
)
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false
if ($env:GITHUB_ACTIONS -ne 'true') { throw 'This script installs ForeverLink. Run it on a GitHub runner only.' }
$task = 'Forever MCP Companion'
$app = Join-Path $env:LOCALAPPDATA 'ForeverLink'
$exe = Join-Path $app 'ForeverLink.exe'
$pause = Join-Path $app 'setup-paused-startup'
$failed = @()
function Check([string]$what, $ok) {
  $line = "$(if ($ok) { 'ok  ' } else { 'FAIL' }) $what"
  Write-Host $line
  if ($env:GITHUB_STEP_SUMMARY) { "- $line" | Add-Content -Encoding utf8 $env:GITHUB_STEP_SUMMARY }
  if (!$ok) { $script:failed += $what }
}
function Running { @(Get-Process ForeverLink -ErrorAction SilentlyContinue | Where-Object Path -EQ $exe).Count -gt 0 }
function Serves { (& "$env:SystemRoot\System32\curl.exe" --silent --noproxy '*' --output NUL --write-out '%{http_code}' --max-time 2 http://127.0.0.1:47615/ping) -eq '204' }
function Wait-Until([scriptblock]$what, [int]$seconds = 60) {
  $end = (Get-Date).AddSeconds($seconds)
  while ((Get-Date) -lt $end) { if (& $what) { return $true }; Start-Sleep 2 }
  return [bool](& $what)
}
function Stop-App { Get-Process ForeverLink -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue; Start-Sleep 3 }
function Install([string]$setup) {
  $run = Start-Process -PassThru -FilePath $setup -ArgumentList "--game ""$game"""
  if (!$run.WaitForExit(180000)) { throw 'Setup did not end.' }
  Write-Host "Setup ended with $($run.ExitCode)"
}
function Consoles { @(Get-CimInstance Win32_Process | Where-Object { $_.Name -in 'conhost.exe', 'wscript.exe', 'cscript.exe', 'powershell.exe' -and $_.ParentProcessId -in @(Get-Process ForeverLink -ErrorAction SilentlyContinue).Id }) }

$root = Join-Path $env:RUNNER_TEMP 'Startup Fixture'
python tests/make_wow_fixture.py $root
$game = Join-Path $root 'World of Warcraft\_forever_'
New-Item -ItemType Directory $app -Force | Out-Null
# A reserved address: nothing here may reach the real Cloud.
@{ wow_dir = $game; account = 'FIXTURE_ACCOUNT'; mode = 'cloud'; cloud_origin = 'https://cloud.example'; cloud_token = ('x' * 64) } |
  ConvertTo-Json | Set-Content -Encoding utf8NoBOM (Join-Path $app 'forever.config.json')

if ($Old) {
  Install $Old
  Check 'the old version is installed and runs' ((Test-Path $exe) -and (Wait-Until { Serves }))
  Check 'the old version has its launcher script' (Test-Path (Join-Path $app 'ForeverLink-start.js'))
}
Install $New
Check 'the program is the new one' ((Get-FileHash $exe).Hash -eq (Get-FileHash $New).Hash)
Check 'the app runs and serves its page' (Wait-Until { Serves })
$info = Get-ScheduledTask $task
Check 'the task starts ForeverLink.exe itself' ($info.Actions.Count -eq 1 -and $info.Actions[0].Execute -eq $exe)
Check 'the task is enabled' ($info.State -ne 'Disabled')
Check 'the old launcher script is gone' (!(Test-Path (Join-Path $app 'ForeverLink-start.js')))
Check 'no script host or console belongs to the app' (!(Consoles))
Check 'no window belongs to the app' (!(Get-Process ForeverLink | Where-Object MainWindowHandle -NE 0))
Check 'no pause is left behind' (!(Test-Path $pause))
$link = Get-ChildItem ([Environment]::GetFolderPath('DesktopDirectory')) -Filter '*ForeverLink*.lnk' | Select-Object -First 1
Check 'the desktop shortcut exists' $link

$before = (Get-ScheduledTask $task | Export-ScheduledTask)
$written = $link.LastWriteTimeUtc
Install $New
Check 'a second setup leaves the task alone' ((Get-ScheduledTask $task | Export-ScheduledTask) -eq $before)
Check 'a second setup leaves the shortcut alone' ((Get-Item $link.FullName).LastWriteTimeUtc -eq $written)
Check 'the app runs after a second setup' (Wait-Until { Serves })

# Setup was cut off: the icon has to bring the app and the task back.
Disable-ScheduledTask $task | Out-Null
New-Item $pause -ItemType File -Force | Out-Null
Stop-App
Start-Process $link.FullName
Check 'cut-off update: the icon starts the app' (Wait-Until { Serves })
Check 'cut-off update: the icon enables the task' ((Get-ScheduledTask $task).State -ne 'Disabled')
Check 'cut-off update: the pause is gone' (!(Test-Path $pause))

# The player switched startup off: the icon runs the app and leaves that choice alone.
Stop-App
Disable-ScheduledTask $task | Out-Null
Start-Process $link.FullName
Check 'switched off by the player: the icon starts the app' (Wait-Until { Serves })
Check 'switched off by the player: the task stays off' ((Get-ScheduledTask $task).State -eq 'Disabled')
Enable-ScheduledTask $task | Out-Null

# The ten-minute check is the only thing that brings a stopped app back here.
Stop-App
Check 'the app is stopped' (!(Running))
$start = Get-Date
Check 'the app comes back by itself after it was ended' (Wait-Until { Serves } 720)
Write-Host "Back after $([int]((Get-Date) - $start).TotalSeconds) seconds"

$removed = Start-Process -Wait -PassThru -FilePath $New -ArgumentList '--uninstall'
Check 'uninstall ends well' ($removed.ExitCode -eq 0)
Check 'uninstall removes the task' (!(Get-ScheduledTask $task -ErrorAction SilentlyContinue))
Start-Sleep 5
Check 'nothing runs after uninstall' (!(Running))
if ($failed) { Get-ChildItem "$env:LOCALAPPDATA\forever-mcp" -ErrorAction SilentlyContinue | Out-Host; Get-Content "$env:LOCALAPPDATA\forever-mcp\*.log" -Tail 30 -ErrorAction SilentlyContinue | Out-Host; exit 1 }
