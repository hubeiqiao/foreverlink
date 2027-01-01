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
$rounds = 6
for ($i = 1; $i -le $rounds; $i++) {
  Write-Host "===== $Mode round $i"
  Get-AppxPackage PLACEHOLDER.ForeverLink | Remove-AppxPackage
  Install-Package
  New-Config "$data\forever.config.json"
  $null = [Packaged]::Start($id, '--companion')
  if (!(Wait-For 60 { Ping })) { Note 'NO HELPER'; Get-Content "$data\*.log" -ErrorAction SilentlyContinue; continue }
  Start-Sleep 12
  $since = Get-Date
  Add-AppxPackage dist\ForeverLink-next.msix -DeferRegistrationWhenPackagesAreInUse
  Show 'update added'
  if ($Mode -eq 'worker') {
    # A save of the game makes the helper start its snapshot worker.
    $save = Get-ChildItem "$game\WTF\Account\FIXTURE_ACCOUNT\SavedVariables\ForeverLink.lua"
    Start-Sleep 20; $save.LastWriteTime = Get-Date
    $seen = Wait-For 90 { (Get-New).Count -gt 2 }
    Note "worker seen: $seen"
    Show 'with worker'
  } else { Start-Sleep 5 }
  if ($Mode -eq 'window') { $r = [Packaged]::Start($id, '--companion'); Start-Sleep 5; Show 'started again while it runs' }
  Stop-New
  $stopped = Get-Date
  Show 'stopped'
  if ($Mode -eq 'wait') {
    $null = Wait-For 45 { (Registered) -ne '1.4.86.0' }
    Show "without a start, after $([int]((Get-Date) - $stopped).TotalSeconds) s"
  }
  for ($start = 1; $start -le 3; $start++) {
    $began = Get-Date
    $null = [Packaged]::Start($id, '--companion')
    Note "start $start returned after $([int]((Get-Date) - $began).TotalMilliseconds) ms, $([int]($began - $stopped).TotalMilliseconds) ms after the stop"
    $null = Wait-For 60 { Ping }
    $runs = Running
    Show "start $start"
    Write-Host "RESULT $Mode round $i start $start runs $runs"
    if ($runs -eq '1.4.9999.0') { break }
    Start-Sleep 10
    Show '10 s later'
    Stop-New
    $stopped = Get-Date
    Start-Sleep $(if ($start -eq 2) { 20 } else { 0 })
  }
  Show-Events $since
  Stop-New
}
Get-AppxPackage PLACEHOLDER.ForeverLink | Remove-AppxPackage
