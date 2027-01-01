# Install ForeverLink with Microsoft Defender's real-time and behaviour protection on, and report every detection.
# For a throwaway GitHub runner only. It turns protection ON there; the image has it off and excludes its drives.
param(
  [Parameter(Mandatory)][string]$Path,
  [Parameter(Mandatory)][string]$Name,
  [string]$Upgrade,            # A second setup, started from a temporary folder as the updater does.
  [int]$Seconds = 120
)
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false
if ($env:GITHUB_ACTIONS -ne 'true') { throw 'This script changes Defender settings. Run it on a GitHub runner only.' }
function Say([string]$text) {
  Write-Host $text
  if ($env:GITHUB_STEP_SUMMARY) { "- $text" | Add-Content -Encoding utf8 $env:GITHUB_STEP_SUMMARY }
}

$agent = Join-Path (Get-Item $env:TEMP).FullName 'provjobd.exe*'
# The service restarts while it updates itself, and its commands fail until it is back.
function Retry([scriptblock]$action, [int]$times = 18) {
  for ($try = 1; ; $try++) {
    try { return & $action } catch { if ($try -ge $times) { throw }; Write-Host "Defender is not ready yet: $_"; Start-Sleep 10 }
  }
}
Retry { if ((Get-Service WinDefend).Status -ne 'Running') { Start-Service WinDefend -ErrorAction Stop } }
try { Update-MpSignature -ErrorAction Stop } catch { Write-Host "Update: $_" }
Start-Sleep 20
Retry {
  $old = Get-MpPreference -ErrorAction Stop
  foreach ($kind in 'ExclusionPath', 'ExclusionProcess', 'ExclusionExtension') {
    if ($old.$kind) { $set = @{ $kind = $old.$kind }; Remove-MpPreference @set -ErrorAction Stop }
  }
  # Cloud lookups on, as on a player's computer. Never submit samples.
  # Defender also removes a part of GitHub's own runner, and then the job never ends. Only that file is left out.
  Add-MpPreference -ExclusionPath $agent -ErrorAction Stop
  Set-MpPreference -DisableRealtimeMonitoring $false -DisableBehaviorMonitoring $false -DisableIOAVProtection $false `
    -DisableScriptScanning $false -DisableBlockAtFirstSeen $false -MAPSReporting Advanced -SubmitSamplesConsent NeverSend -ErrorAction Stop
}
$status = Retry {
  $now = Get-MpComputerStatus -ErrorAction Stop
  if (!$now.RealTimeProtectionEnabled -or !$now.BehaviorMonitorEnabled) { throw 'protection is still off' }
  $now
}
$prefs = Get-MpPreference
Say "$Name`: real-time $($status.RealTimeProtectionEnabled), behaviour $($status.BehaviorMonitorEnabled), engine $($status.AMEngineVersion), definitions $($status.AntivirusSignatureVersion), cloud $($prefs.MAPSReporting), exclusions '$($prefs.ExclusionPath -join ',')'"
if (!$status.RealTimeProtectionEnabled -or !$status.BehaviorMonitorEnabled -or @($prefs.ExclusionPath | Where-Object { $_ -ne $agent })) { throw 'Protection is not fully on, so a pass would mean nothing.' }
# The harmless EICAR test file must be stopped without a scan, or real-time protection does not work here. The filter
# can need a while after it was switched on, so write and read a new file each time.
$text = 'X5O!P%@AP[4\PZX54(P^)7CC)7}$' + 'EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*'
$works = $false
for ($try = 1; $try -le 18 -and !$works; $try++) {
  $test = Join-Path $env:LOCALAPPDATA "check-$try.com"
  try { [IO.File]::WriteAllText($test, $text); Start-Sleep 1; [void][IO.File]::ReadAllText($test) } catch { Write-Host "$($_.Exception.Message)"; $works = "$_" -match 'virus' }
  Start-Sleep 9
  $works = $works -or !(Test-Path $test) -or [bool](Get-WinEvent -FilterHashtable @{ LogName = 'Microsoft-Windows-Windows Defender/Operational'; Id = 1116 } -ErrorAction SilentlyContinue)
}
$status = Retry { Get-MpComputerStatus -ErrorAction Stop }
Say "$Name`: test file stopped $works after $($try - 1) tries, mode $($status.AMRunningMode), on-access $($status.OnAccessProtectionEnabled)"
if (!$works) {
  $status | Out-Host; Get-MpPreference | Out-Host; fltmc.exe filters | Out-Host
  throw 'Real-time protection did not react to the antivirus test file.'
}
Get-ChildItem $env:LOCALAPPDATA -Filter 'check-*.com' | Remove-Item -ErrorAction SilentlyContinue

$game = Join-Path $env:RUNNER_TEMP 'Fixture'
python tests/make_wow_fixture.py $game
$game = Join-Path $game 'World of Warcraft\_forever_'
$app = Join-Path $env:LOCALAPPDATA 'ForeverLink'
New-Item -ItemType Directory $app -Force | Out-Null
# A reserved address: nothing here may reach the real Cloud.
@{ wow_dir = $game; account = 'FIXTURE_ACCOUNT'; mode = 'cloud'; cloud_origin = 'https://cloud.example'; cloud_token = ('x' * 64) } |
  ConvertTo-Json | Set-Content -Encoding utf8NoBOM (Join-Path $app 'forever.config.json')

function Watch([string]$setup, [string]$what) {
  $since = Get-Date
  $run = Start-Process -PassThru -FilePath $setup -ArgumentList "--game ""$game"""
  if (!$run.WaitForExit(180000)) { Write-Host 'Setup is still open.' }
  Say "$what`: setup ended with $(if ($run.HasExited) { $run.ExitCode } else { 'no answer' })"
  $end = (Get-Date).AddSeconds($Seconds)
  do {
    Start-Sleep 5
    $found = @(Get-WinEvent -FilterHashtable @{ LogName = 'Microsoft-Windows-Windows Defender/Operational'; Id = 1116, 1117; StartTime = $since } -ErrorAction SilentlyContinue | Where-Object Message -NotMatch 'EICAR|provjobd')
  } while (!$found -and (Get-Date) -lt $end)
  Start-Sleep 20
  $exe = Test-Path (Join-Path $app 'ForeverLink.exe')
  schtasks.exe /Query /TN 'Forever MCP Companion' /FO LIST /V | Out-Host
  $task = $LASTEXITCODE -eq 0
  $running = @(Get-Process ForeverLink -ErrorAction SilentlyContinue).Count
  Get-ChildItem $app -ErrorAction SilentlyContinue | Format-Table Name, Length | Out-Host
  Say "$what`: watched $([int]((Get-Date) - $since).TotalSeconds) seconds, SHA-256 $((Get-FileHash $setup -ErrorAction SilentlyContinue).Hash)"
  Say "$what`: program $exe, task $task, processes $running, detections $($found.Count)"
  foreach ($event in $found) { Write-Host $event.Message; if ($event.Message -match '(?m)^\s*Name:\s*(.+)$') { Say "  $($event.Id) $($Matches[1].Trim())" } }
  # Without the task and a running program nothing was tested.
  return [bool]$found -or !$exe -or !$task -or !$running
}

$bad = Watch (Resolve-Path $Path).Path "$Name, started directly"
if ($Upgrade) {
  $folder = New-Item -ItemType Directory (Join-Path $env:TEMP "Update-$([guid]::NewGuid())")
  Copy-Item $Upgrade (Join-Path $folder 'ForeverLinkSetup.exe')
  $bad = (Watch (Join-Path $folder 'ForeverLinkSetup.exe') "$Name, then upgraded from a temporary folder") -or $bad
}
# The result is in the log. Stop the app and give the runner back as it was, so that the job can end.
Get-Process ForeverLink, wscript -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Set-MpPreference -DisableRealtimeMonitoring $true -ErrorAction SilentlyContinue
exit [int][bool]$bad
