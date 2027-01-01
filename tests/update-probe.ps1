# Temporary: when does Windows register an update that waits? GitHub's Windows runner only, with synthetic data.
param([string]$Mode)
. "$PSScriptRoot\store-common.ps1"
$clock = [Diagnostics.Stopwatch]::StartNew()
function Note([string]$text) { Write-Host ("{0:HH:mm:ss.fff} {1}" -f (Get-Date), $text) }
function Registered { (Get-AppxPackage PLACEHOLDER.ForeverLink).Version }
function Show([string]$when) {
  Note "$when | registered $(Registered)"
  foreach ($p in Get-New) { Note "    pid $($p.ProcessId) parent $($p.ParentProcessId) born $($p.CreationDate.ToString('HH:mm:ss.fff')) $(($p.ExecutablePath -split '\\')[3] -replace '_x64.*') | $(($p.CommandLine -replace '^("[^"]*"|\S+)\s*').Substring(0, [Math]::Min(150, ($p.CommandLine -replace '^("[^"]*"|\S+)\s*').Length)))" }
}
function Stop-New { Get-New | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }; $null = Wait-For 15 { !(Get-New).Count } }
function Running { $p = @(Get-New); if ($p.Count) { ($p[0].ExecutablePath -split '_')[1] } else { 'nothing' } }
function Show-Events($since) {
  foreach ($log in 'Microsoft-Windows-AppXDeploymentServer/Operational', 'Microsoft-Windows-AppModel-Runtime/Admin', 'Microsoft-Windows-AppXDeployment/Operational') {
    Get-WinEvent -FilterHashtable @{ LogName = $log; StartTime = $since } -ErrorAction SilentlyContinue | Sort-Object TimeCreated |
      Where-Object { $_.Message -match 'ForeverLink' -or $_.Message -match 'defer|in use|0x80073D' } | ForEach-Object {
        $m = ($_.Message -replace '\s+', ' '); Note "    event $($_.TimeCreated.ToString('HH:mm:ss.fff')) $($_.Id) $($m.Substring(0, [Math]::Min(330, $m.Length)))" }
  }
}
$python = (Get-Command python).Source
function Show-Container([string]$when) {
  $out = "$work\job.json"; Remove-Item $out -ErrorAction SilentlyContinue
  try { Invoke-CommandInDesktopPackage -PackageFamilyName $app.PackageFamilyName -AppId App -Command $python -Args """$PWD\tests\job_probe.py"" ""$out""" } catch { Note "container unreadable: $_"; return }
  if (!(Wait-For 20 { Test-Path $out })) { Note "container unreadable"; return }
  $job = Get-Content -Raw $out | ConvertFrom-Json
  Note "container, $when | ok $($job.ok) error $($job.error)"
  foreach ($one in $job.pids | Where-Object { $_ -notin $job.self, $job.parent }) {
    $p = Get-CimInstance Win32_Process -Filter "ProcessId=$one"
    Note "    in container: pid $one parent $($p.ParentProcessId) $($p.Name) $([Packaged]::Identity($one)) | $("$($p.CommandLine)".Substring(0, [Math]::Min(190, "$($p.CommandLine)".Length)))"
  }
  Start-Sleep 1
}
function Edges([string]$when) {
  $e = @(Get-CimInstance Win32_Process | Where-Object { $_.Name -match 'edge|identity_helper' })
  Note "$when | Edge processes $($e.Count)"
}
function Prepare {
  Get-Process msedge -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  Get-AppxPackage PLACEHOLDER.ForeverLink | Remove-AppxPackage
  Install-Package
  New-Config "$data\forever.config.json"
  $null = [Packaged]::Start($id, '--companion')
  if (!(Wait-For 60 { Ping })) { throw 'NO HELPER' }
}
function All-Events($since) {
  foreach ($log in 'Microsoft-Windows-AppXDeploymentServer/Operational', 'Microsoft-Windows-AppModel-Runtime/Admin') {
    Get-WinEvent -FilterHashtable @{ LogName = $log; StartTime = $since } -ErrorAction SilentlyContinue | Sort-Object TimeCreated |
      Where-Object { $_.Id -notin 5507, 10002, 607, 854, 613 } | ForEach-Object {
        $m = ($_.Message -replace '\s+', ' ' -replace 'PLACEHOLDER.ForeverLink', 'FL' -replace 'S-1-5-21-[\d-]+', 'SID'); Write-Host "    event $($_.TimeCreated.ToString('HH:mm:ss.fff')) $($_.Id) $($_.LevelDisplayName) $($m.Substring(0, [Math]::Min(420, $m.Length)))" }
  }
}
function Start-And-See([string]$what) {
  $null = [Packaged]::Start($id, '--companion'); $null = Wait-For 60 { Ping }
  Write-Host "RESULT $Mode round $i $what runs $(Running)"
  return (Running)
}
$shown = 0
for ($i = 1; $i -le 9; $i++) {
  Write-Host "===== $Mode round $i"
  Prepare
  Start-Sleep 4
  $since = Get-Date
  Add-AppxPackage dist\ForeverLink-next.msix -DeferRegistrationWhenPackagesAreInUse
  if ($Mode -like 'worker*') {
    $save = Get-ChildItem "$game\WTF\Account\FIXTURE_ACCOUNT\SavedVariables\ForeverLink.lua"
    Start-Sleep 20; $save.LastWriteTime = Get-Date
    $known = @(Get-Process ForeverLink | ForEach-Object Id); $limit = (Get-Date).AddSeconds(40)
    do { $worker = Get-Process ForeverLink | Where-Object { $known -notcontains $_.Id } } while (!$worker -and (Get-Date) -lt $limit)
  } else { Start-Sleep 3 }
  Get-Process ForeverLink | Stop-Process -Force
  if ($Mode -like '*later') { Start-Sleep 5 }
  Note 'stopped'
  $runs = Start-And-See 'first start'
  if ($runs -eq '1.4.86.0') {
    Start-Sleep 4; Stop-New; Start-Sleep 5
    $runs = Start-And-See 'start after 5 s without processes'
  }
  if ($runs -eq '1.4.86.0') {
    Stop-New; Start-Sleep 45
    $runs = Start-And-See 'start after 45 s without processes'
    if ($shown++ -lt 2) { All-Events $since }
    Note 'adding the same update again'
    try { Add-AppxPackage dist\ForeverLink-next.msix -DeferRegistrationWhenPackagesAreInUse } catch { Note "$_" }
    Stop-New; Start-Sleep 5
    $runs = Start-And-See 'after the update was added again'
  }
  Stop-New
}
Get-AppxPackage PLACEHOLDER.ForeverLink | Remove-AppxPackage
