# ForeverLinkSetup.exe after the Store app, where no older install was. Never two helpers. Runner only: see store-common.ps1.
. "$PSScriptRoot\store-common.ps1"

if (Test-Path $oldHome) { throw 'This test needs a computer without an older install.' }
Install-Package
New-Config "$data\forever.config.json"
$code = Start-App "--game ""$game""" 180
Check 'the Store app runs alone' (($code -eq 0) -and (Get-Owner) -eq 'new' -and !(Test-Path $oldHome)) "exit $code"
Start-Sleep 5

# The setup of this branch refuses, and its helper waits even when somebody starts it directly.
$process = Start-Process dist\ForeverLinkSetup.exe -ArgumentList "--game ""$game""" -PassThru
$null = $process.Handle
$null = $process.WaitForExit(120000)
Check 'the new setup refuses beside the Store app' (($process.ExitCode -eq 1) -and !(Test-Path $oldProgram) -and (Get-Owner) -eq 'new') "exit $($process.ExitCode)"
New-Config "$work\direct\forever.config.json"
$direct = Start-Process dist\ForeverLinkSetup.exe -ArgumentList "--companion --config ""$work\direct\forever.config.json"" --autostart-log ""$work\direct.log""" -PassThru
Start-Sleep 20
Check 'the new downloaded helper waits for the Store helper' (((Get-Content -Raw "$work\direct.log" -ErrorAction SilentlyContinue) -match 'already running') -and (Get-Owner) -eq 'new')
Get-Process ForeverLinkSetup -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue

# The released setup knows nothing of the Store app. Watch who works from another process, every half second.
New-Config $oldConfig
$watch = Start-Job -ArgumentList $oldProgram {
  param($old)
  while ($true) {
    $all = @(Get-CimInstance Win32_Process -Filter "Name='ForeverLink.exe'" | Where-Object CommandLine -match '--config')
    $a = @($all | Where-Object ExecutablePath -eq $old).Count; $b = @($all | Where-Object ExecutablePath -like '*\WindowsApps\*').Count
    "$((Get-Date).ToString('HH:mm:ss.f')) old=$a store=$b"
    Start-Sleep -Milliseconds 500
  }
}
$code = Install-Released
Say "The released $OldVersion setup beside the Store app: exit $code"
$null = Wait-For 90 { (Get-Owner) -eq 'old' }
Start-Sleep 45
Stop-Job $watch
$rows = @(Receive-Job $watch); $last = ''
foreach ($row in $rows) { $state = $row.Substring($row.IndexOf(' ') + 1); if ($state -ne $last) { Write-Output $row; $last = $state } }
$storeLog = "$data\..\forever-mcp\companion.log"
Get-Content $storeLog | Select-Object -Last 8 | Out-Host
Check 'the released helper works and the Store helper gave way' ((Get-Owner) -eq 'old' -and ((Get-Content -Raw $storeLog) -match 'installed from a download'))
Check 'the Store helper only waits now' ((Get-Content $storeLog | Select-Object -Last 1) -match 'already running') "$(Get-Content $storeLog | Select-Object -Last 1)"

# The player removes the download again, its local data too. The Store helper holds a lock file in that folder.
$code = Uninstall-Old -Data
Check 'the old uninstaller can delete its data while the Store app runs' (($code -eq 0) -and !(Test-Path $oldConfig) -and !(Test-Path "$oldHome\.forever-state")) "exit $code, left: $((Get-ChildItem -Force $oldHome -ErrorAction SilentlyContinue | ForEach-Object Name) -join ', ')"
Check 'the Store helper takes over again with its own settings and the addon' ((Wait-For 60 { (Get-Owner) -eq 'new' }) -and (Test-Path "$data\forever.config.json") -and (Test-Path "$addon\ForeverLink.toc"))

Get-AppxPackage PLACEHOLDER.ForeverLink | Remove-AppxPackage
Complete-Test
