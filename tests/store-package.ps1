# Take over from the released app, update, and uninstall both. GitHub's Windows runner only: see store-common.ps1.
. "$PSScriptRoot\store-common.ps1"

# 2. A player who uses the released download, with a linked account.
New-Config $oldConfig
$code = Install-Released
if ($code) { throw "The released setup failed ($code)." }
Check 'the released app runs first' ((Wait-For 60 { Ping }) -and (Get-Old).Count) "$((Get-Old).Count) processes"
$before = Get-Content -Raw $oldConfig
$desktop = [Environment]::GetFolderPath('DesktopDirectory')
Say "Before: task $([bool](Get-ScheduledTask 'Forever MCP Companion' -ErrorAction SilentlyContinue)), desktop shortcut $(Test-Path "$desktop\ForeverLink.lnk")"

# 3. Install the package.
Install-Package
Check 'installed' $app "$($app.PackageFullName), signature $($app.SignatureKind)"
$state = "HKCU:\Software\Classes\Local Settings\Software\Microsoft\Windows\CurrentVersion\AppModel\SystemAppData\$($app.PackageFamilyName)\ForeverLinkStartup"
$code = Start-App '--companion' 60
Check 'the startup command does nothing before setup' (($code -eq 0) -and !(Test-Path "$data\forever.config.json") -and (Get-Old).Count) "exit $code"

# A helper that ends while it starts a worker leaves the worker alone. An error box would keep it, and hold up an update.
$alone = '--multiprocessing-fork parent_pid=4294967292 pipe_handle=8'
$worker = Start-Process $oldProgram -ArgumentList $alone -PassThru
$null = $worker.Handle
if ($worker.WaitForExit(20000)) { Say "A worker alone, released app: exit $($worker.ExitCode)" }
else { $worker.Refresh(); Say "A worker alone, released app: stays open, window '$($worker.MainWindowTitle)'"; Stop-Process -Id $worker.Id -Force }
$code = Start-App $alone 20
Check 'a worker alone ends by itself' ($code -eq 1) "exit $code"

# 4. What Windows redirects. A copy of these rules in our code would only be a guess without this.
$probe = "$env:LOCALAPPDATA\ForeverLinkProbe"
New-Item -ItemType Directory $probe | Out-Null
foreach ($name in 'edited.txt', 'replaced.json', 'deleted.txt') { [IO.File]::WriteAllText("$probe\$name", 'outside') }
$python = (Get-Command python).Source
Invoke-CommandInDesktopPackage -PackageFamilyName $app.PackageFamilyName -AppId App -Command $python `
  -Args """$PWD\tests\store_probe.py"" ""$work\probe.json"""
Check 'the probe ran inside the package' (Wait-For 60 { Test-Path "$work\probe.json" })
if (Test-Path "$work\probe.json") {
  Start-Sleep 1
  Get-Content -Raw "$work\probe.json" | Out-Host
  $seen = Get-Content -Raw "$work\probe.json" | ConvertFrom-Json
  Say "Inside the package: family $($seen.family), startup state $($seen.startup_state), child $($seen.child | ConvertTo-Json -Compress), sees $($seen.sees | ConvertTo-Json -Compress)"
  $outside = Get-ChildItem $probe | ForEach-Object { "$($_.Name)=$(Get-Content -Raw $_.FullName)" }
  $fresh = "$env:LOCALAPPDATA\ForeverLinkProbeNew"
  $windows = Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion'
  Say "Windows: $($windows.ProductName) $($windows.CurrentBuild).$($windows.UBR), elevated $(([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole('Administrators'))"
  Say "Outside, a folder that the package created: exists $(Test-Path $fresh), file exists $(Test-Path "$fresh\new.txt")"
  Say "Outside, the same folder: $($outside -join ', '); HKCU value visible: $(Test-Path HKCU:\Software\ForeverLinkProbe)"
  $private = Get-ChildItem -Recurse -File "$env:LOCALAPPDATA\Packages\$($app.PackageFamilyName)\LocalCache" -ErrorAction SilentlyContinue | ForEach-Object Name
  Say "Private copies: $($private -join ', ')"
}

# 5. Read a WoW folder and write state.
$snapshot = "$data\..\snapshot"
New-Item -ItemType Directory -Force $snapshot | Out-Null
Write-Json "$snapshot\forever.config.json" @{ wow_dir = $game }
[IO.File]::WriteAllText("$snapshot\goals.json", '{"raid_dates":[]}')
$code = Start-App "--companion --config ""$snapshot\forever.config.json"" --local --once --autostart-log ""$snapshot\companion.log"""
$latest = "$snapshot\.forever-state\latest.json"
Check 'reads the synthetic character and writes its state' (($code -eq 0) -and (Test-Path $latest) -and ((Get-Content -Raw $latest) -match 'FixtureHunter')) "exit $code"
Get-Content "$snapshot\companion.log" -ErrorAction SilentlyContinue | Out-Host

# 6. Take over from the released app.
Remove-Item -Recurse -Force "$game\Interface\AddOns\ForeverLink"
$code = Start-App "--game ""$game""" 180
Check 'setup takes over' ($code -eq 0) "exit $code"
Get-Content "$data\..\forever-mcp\companion.log" -ErrorAction SilentlyContinue | Out-Host
$new = Get-New
Check 'the packaged helper answers' (Ping) "$($new.Count) processes: $(($new | ForEach-Object { [Packaged]::Identity($_.ProcessId) } | Select-Object -Unique) -join ', ')"
Check 'the released helper is gone' ((Get-Old).Count -eq 0)
Check 'the old task is gone' (!(Get-ScheduledTask 'Forever MCP Companion' -ErrorAction SilentlyContinue))
Check 'the old shortcut is gone' (!(Test-Path "$desktop\ForeverLink.lnk"))
Check 'the addon is installed' (Test-Path "$addon\ForeverLink.toc")
$config = if (Test-Path "$data\forever.config.json") { Get-Content -Raw "$data\forever.config.json" | ConvertFrom-Json }
Check 'the account stays linked' ($config.cloud_token -eq ('x' * 40) -and $config.account -eq 'FIXTURE_ACCOUNT')
Check 'the old settings are unchanged' ((Get-Content -Raw $oldConfig) -ceq $before)
$startup = Get-ItemProperty $state -ErrorAction SilentlyContinue
Check 'Windows has the startup task switched on' ($startup.State -eq 2) "State $($startup.State)"

# 7. Never two helpers. Somebody starts the old program by hand.
$old = Start-Process $oldProgram -ArgumentList "--companion --config ""$oldConfig"" --autostart-log ""$work\old.log""" -PassThru
Start-Sleep 20
$log = Get-Content -Raw "$work\old.log" -ErrorAction SilentlyContinue
Check 'the old helper waits while the packaged one runs' ($log -match 'already running') "log: $log"
Get-Old | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }

# 8. Coming back.
$watcher = Get-New | Where-Object { $_.CommandLine -notmatch '--config|multiprocessing' } | Select-Object -First 1
$helper = Get-New | Where-Object { $_.CommandLine -match '--config' } | Select-Object -First 1
Get-New | Select-Object ProcessId, ParentProcessId, CommandLine | Format-List | Out-Host
Stop-Process -Id $helper.ProcessId -Force
$back = (Wait-For 10 { !(Ping) }) -and (Wait-For 60 { Ping })
Check 'an ended helper comes back' $back
$code = Start-App '' 60
Check 'opening the app shows the home page' ($code -eq 0) "exit $code"
$edge = Get-Process msedge -ErrorAction SilentlyContinue | ForEach-Object { [Packaged]::Identity($_.Id) } | Group-Object | ForEach-Object { "$($_.Name) x$($_.Count)" }
Say "Identity of the Edge processes: $($edge -join ', ')"
Get-Process msedge -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue

# 9. The old entry in Settings, Apps. First as it opens, with nothing ticked.
$code = Uninstall-Old
$kept = if (Test-Path "$data\forever.config.json") { Get-Content -Raw "$data\forever.config.json" | ConvertFrom-Json }
Check 'the old uninstaller removes the old program' (($code -eq 0) -and !(Test-Path $oldProgram) -and !(Test-Path HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\ForeverLink)) "exit $code"
Check 'it leaves the addon, the settings and the running Store app alone' ((Test-Path "$addon\ForeverLink.toc") -and $kept.cloud_token -eq ('x' * 40) -and (Get-Owner) -eq 'new')
Say "Old folder afterwards: $((Get-ChildItem -Force $oldHome -ErrorAction SilentlyContinue | ForEach-Object Name) -join ', ')"

# 10. An update while the app runs. This Windows has UpdateWhileInUse: a forced update is refused, and one that may
# wait is kept for the next start. The Store itself cannot be tried here.
# The watcher and the helper have to stay. The helper also starts a worker for each snapshot, which ends by itself.
function Get-Lasting { @(Get-New | Where-Object CommandLine -notmatch '--multiprocessing-fork' | ForEach-Object ProcessId | Sort-Object) }
$since, $before = (Get-Date), (Get-Lasting)
Show-App 'before the update'
$refused = ''
try { Add-AppxPackage dist\ForeverLink-next.msix -ForceApplicationShutdown } catch { $refused = $_.Exception.Message }
Check 'a forced update does not end the app' ($refused -match '0x80073D02' -and (Ping))
Add-AppxPackage dist\ForeverLink-next.msix -DeferRegistrationWhenPackagesAreInUse
Show-App 'update added'
Start-Sleep 20
Show-App '20 seconds later'
$all, $after = (Get-New), (Get-Lasting)
$others = @($all | Where-Object { $after -notcontains $_.ProcessId -and $after -notcontains $_.ParentProcessId })
Check 'the app keeps running through an update' ($before.Count -eq 2 -and ($before -join ' ') -eq ($after -join ' ') -and !$others.Count -and (Ping)) "processes $before, then $after, workers $($all.Count - $after.Count)"
Say "Registered while it runs: $((Get-AppxPackage PLACEHOLDER.ForeverLink).Version)"
Get-New | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Check 'all of the app ended' (Wait-For 15 { !(Get-New).Count })
Show-App 'stopped'
# As at the next sign-in. A start within milliseconds of the end is different: Windows is still clearing up, fails with
# 0x80073D0F, repairs the old version and forgets the update until something adds it again.
Start-Sleep 5
Check 'no worker stays behind' (Wait-For 30 { !(Get-New).Count })
Show-App 'before the next start'
$null = [Packaged]::Start($id, '--companion')
$back = Wait-For 90 { Ping }
Show-App 'started'
$new = $back -and (Get-New)[0].ExecutablePath -match '_1\.4\.9999\.0_'
Check 'the next start runs the new version with its settings' $new "$((Get-New)[0].ExecutablePath)"
if (!$new) { Show-Deployment $since }
$startup = Get-ItemProperty $state -ErrorAction SilentlyContinue
Check 'the startup task is still on' ($startup.State -eq 2) "State $($startup.State)"
$watcher = Get-New | Where-Object { $_.CommandLine -notmatch '--config|multiprocessing' } | Select-Object -First 1
if ($watcher) { Stop-Process -Id $watcher.ProcessId -Force }
Check 'ending the watcher ends the helper' (Wait-For 15 { !(Get-New).Count })

# 11. Uninstall, with the app running.
$null = [Packaged]::Start($id, '--companion')
$null = Wait-For 60 { Ping }
Get-AppxPackage PLACEHOLDER.ForeverLink | Remove-AppxPackage
Check 'uninstalled while running' (!(Get-AppxPackage PLACEHOLDER.ForeverLink) -and (Wait-For 30 { !(Get-New).Count }))
Say "Left behind: package data $(Test-Path $data), addon $(Test-Path "$game\Interface\AddOns\ForeverLink"), old settings $(Test-Path $oldConfig), startup task $(Test-Path $state)"

Complete-Test
