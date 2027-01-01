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
$rounds = 4
for ($i = 1; $i -le $rounds; $i++) {
  Write-Host "===== $Mode round $i"
  Get-Process msedge -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  Get-AppxPackage PLACEHOLDER.ForeverLink | Remove-AppxPackage
  Install-Package
  New-Config "$data\forever.config.json"
  $null = [Packaged]::Start($id, '--companion')
  if (!(Wait-For 60 { Ping })) { Note 'NO HELPER'; continue }
  Start-Sleep 12
  $since = Get-Date
  if ($Mode -match '^edge') {
    $null = [Packaged]::Start($id, '')
    $null = Wait-For 40 { Get-Process msedge -ErrorAction SilentlyContinue }
    Start-Sleep 6
    Edges 'window open'
    Show-Container 'window open'
  }
  if ($Mode -eq 'edgekill') {
    Get-Process msedge -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
    Start-Sleep 20
    Edges 'Edge killed'
    Show-Container 'Edge killed'
  }
  if ($Mode -eq 'child') {
    Invoke-CommandInDesktopPackage -PackageFamilyName $app.PackageFamilyName -AppId App -Command "$env:SystemRoot\System32\PING.EXE" -Args '-n 45 127.0.0.1'
    Start-Sleep 2
    Show-Container 'child running'
  }
  Add-AppxPackage dist\ForeverLink-next.msix -DeferRegistrationWhenPackagesAreInUse
  Show 'update added'
  if ($Mode -eq 'timing') {
    $save = Get-ChildItem "$game\WTF\Account\FIXTURE_ACCOUNT\SavedVariables\ForeverLink.lua"
    Start-Sleep 20; $save.LastWriteTime = Get-Date
    $null = Wait-For 90 { (Get-New).Count -gt 2 }
    Start-Sleep -Milliseconds (250 * ($i - 1))
  } else { Start-Sleep 5 }
  # Everything that descends from the app, whatever its name.
  $all = @(Get-CimInstance Win32_Process); $ours = @((Get-New).ProcessId)
  do { $more = @($all | Where-Object { $ours -contains $_.ParentProcessId -and $ours -notcontains $_.ProcessId }); $ours += $more.ProcessId } while ($more.Count)
  $all | Where-Object { $ours -contains $_.ProcessId } | ForEach-Object { Note "    descendant $($_.ProcessId) parent $($_.ParentProcessId) $($_.Name)" }
  for ($start = 1; $start -le 4; $start++) {
    if ($start -eq 3) { Get-Process msedge, PING -ErrorAction SilentlyContinue | Stop-Process -Force; Note 'Edge and the child are ended' }
    Stop-New
    $stopped = Get-Date
    Show "stopped for start $start"
    $null = [Packaged]::Start($id, '--companion')
    Note "start $start returned $([int]((Get-Date) - $stopped).TotalMilliseconds) ms after the stop"
    $null = Wait-For 60 { Ping }
    $runs = Running
    Show "start $start"
    Write-Host "RESULT $Mode round $i start $start runs $runs"
    if ($runs -eq '1.4.9999.0') { break }
    Show-Container "start $start runs the old version"
    Start-Sleep 8
  }
  Show-Events $since
  Stop-New
}
Get-AppxPackage PLACEHOLDER.ForeverLink | Remove-AppxPackage
