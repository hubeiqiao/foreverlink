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
if ($Mode -like 'race*') {
  for ($i = 1; $i -le 14; $i++) {
    Write-Host "===== $Mode round $i"
    Prepare
    Start-Sleep 4
    $since = Get-Date
    Add-AppxPackage dist\ForeverLink-next.msix -DeferRegistrationWhenPackagesAreInUse
    $save = Get-ChildItem "$game\WTF\Account\FIXTURE_ACCOUNT\SavedVariables\ForeverLink.lua"
    Start-Sleep 20; $save.LastWriteTime = Get-Date
    $known = @(Get-Process ForeverLink | ForEach-Object Id)
    $limit = (Get-Date).AddSeconds(40)
    do { $worker = Get-Process ForeverLink | Where-Object { $known -notcontains $_.Id } } while (!$worker -and (Get-Date) -lt $limit)
    if ($Mode -like 'race-exact*') { Stop-New } else { Get-Process ForeverLink | Stop-Process -Force }
    $stopped = Get-Date
    $null = [Packaged]::Start($id, '--companion')
    $took = [int]((Get-Date) - $stopped).TotalMilliseconds
    $null = Wait-For 60 { Ping }
    Write-Host "RESULT $Mode round $i worker $([bool]$worker) start returned after $took ms, runs $(Running)"
    $old = (Running) -eq '1.4.86.0'
    if ($old) {
      Show 'old version again'
      Start-Sleep 5
      Stop-New; Start-Sleep 3
      $null = [Packaged]::Start($id, '--companion'); $null = Wait-For 60 { Ping }
      Write-Host "RESULT $Mode round $i a later start runs $(Running)"
    }
    Get-WinEvent -FilterHashtable @{ LogName = 'Microsoft-Windows-AppModel-Runtime/Admin'; StartTime = $since } -ErrorAction SilentlyContinue | Sort-Object TimeCreated |
      Where-Object { $_.Id -in 210, 211, 217 -and $_.Message -match 'ForeverLink' } | ForEach-Object { Note "    event $($_.TimeCreated.ToString('HH:mm:ss.fff')) $($_.Id) $(($_.Message -replace '\s+', ' ').Substring(0, 120))" }
    Note "stopped at $($stopped.ToString('HH:mm:ss.fff'))"
    Stop-New
  }
} else {
  for ($i = 1; $i -le 4; $i++) {
    Write-Host "===== $Mode round $i"
    Prepare
    Start-Sleep 8
    $since = Get-Date
    Add-AppxPackage dist\ForeverLink-next.msix -DeferRegistrationWhenPackagesAreInUse
    $state = "HKCU:\Software\Classes\Local Settings\Software\Microsoft\Windows\CurrentVersion\AppModel\SystemAppData\$($app.PackageFamilyName)\ForeverLinkStartup"
    Note "startup task state $((Get-ItemProperty $state -ErrorAction SilentlyContinue).State)"
    Stop-New; Start-Sleep 3
    Show 'stopped'
    if ($Mode -eq 'startmenu') {
      Start-Process explorer.exe "shell:AppsFolder\$id"
    } else {
      # What Explorer does once per sign-in: forget that it did, and start it again.
      $session = (Get-Process -Id $PID).SessionId
      $info = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\SessionInfo\$session"
      Note "session $session, keys: $((Get-ChildItem $info -ErrorAction SilentlyContinue | ForEach-Object PSChildName) -join ', ')"
      Get-Process explorer | Where-Object SessionId -eq $session | Stop-Process -Force
      Remove-Item "$info\RunStuffHasBeenRun" -Recurse -Force -ErrorAction SilentlyContinue
      Start-Sleep 3
      if (!(Get-Process explorer -ErrorAction SilentlyContinue)) { Start-Process explorer.exe }
    }
    $came = Wait-For 120 { (Get-New).Count }
    Start-Sleep 3
    Show "$Mode started it: $came"
    Write-Host "RESULT $Mode round $i runs $(Running)"
    Show-Events $since
    Stop-New
  }
}
Get-AppxPackage PLACEHOLDER.ForeverLink | Remove-AppxPackage
