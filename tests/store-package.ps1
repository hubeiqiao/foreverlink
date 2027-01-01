# Sign dist\ForeverLink.msix with a throwaway certificate and try it on this computer: GitHub's Windows runner only.
# It installs the released app, takes over from it, updates and uninstalls. Everything uses synthetic data.
# Needs Windows PowerShell 5.1, which has the Appx commands.
param([string]$OldVersion = '0.4.86')
$ErrorActionPreference = 'Stop'
if (!$env:GITHUB_ACTIONS) { throw 'This trusts a test certificate and replaces an installed ForeverLink. Run it on a runner.' }

$work = (New-Item -ItemType Directory -Force (Join-Path $env:RUNNER_TEMP 'store')).FullName
$script:failed = @()
function Say([string]$text) { Write-Output $text; "- $text" | Add-Content -Encoding utf8 $env:GITHUB_STEP_SUMMARY }
function Check([string]$name, $ok, [string]$detail = '') {
  if ($ok) { Say "PASS $name $detail" } else { Say "**FAIL** $name $detail"; $script:failed += $name }
}
function Wait-For([int]$seconds, [scriptblock]$test) {
  $deadline = (Get-Date).AddSeconds($seconds)
  do { if (& $test) { return $true }; Start-Sleep -Milliseconds 500 } while ((Get-Date) -lt $deadline)
  return $false
}
function Write-Json([string]$path, $value) { [IO.File]::WriteAllText($path, ($value | ConvertTo-Json)) }
function Ping { (& "$env:SystemRoot\System32\curl.exe" --silent --noproxy '*' --output NUL --write-out '%{http_code}' --max-time 2 http://127.0.0.1:47615/ping) -eq '204' }

Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices; using System.Text;
[ComImport, Guid("2e941141-7f97-4756-ba1d-9decde894a3d"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IApplicationActivationManager {
  int ActivateApplication([MarshalAs(UnmanagedType.LPWStr)] string id, [MarshalAs(UnmanagedType.LPWStr)] string arguments, int options, out uint pid);
}
[ComImport, Guid("45BA127D-10A8-46EA-8AB7-56EA9078943C")] class ApplicationActivationManager {}
public static class Packaged {
  [DllImport("kernel32")] static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
  [DllImport("kernel32")] static extern bool CloseHandle(IntPtr handle);
  [DllImport("kernel32", CharSet = CharSet.Unicode)] static extern int GetPackageFullName(IntPtr process, ref uint length, StringBuilder name);
  public static uint Start(string id, string arguments) {
    uint pid; int result = ((IApplicationActivationManager)new ApplicationActivationManager()).ActivateApplication(id, arguments, 2, out pid);
    if (result != 0) Marshal.ThrowExceptionForHR(result);
    return pid;
  }
  [DllImport("kernel32", CharSet = CharSet.Unicode)] static extern int GetApplicationRestartSettings(IntPtr process, StringBuilder line, ref uint size, out uint flags);
  public static string Restart(uint pid) {
    IntPtr handle = OpenProcess(0x410, false, pid); if (handle == IntPtr.Zero) return "unreadable";
    try { uint size = 1024, flags; var line = new StringBuilder(1024); int result = GetApplicationRestartSettings(handle, line, ref size, out flags);
      return String.Format("result 0x{0:x8}, command line '{1}', flags {2}", result, line, flags); }
    finally { CloseHandle(handle); }
  }
  public static string Identity(uint pid) {
    IntPtr handle = OpenProcess(0x1000, false, pid); if (handle == IntPtr.Zero) return "unreadable";
    try { uint size = 512; var name = new StringBuilder(512); return GetPackageFullName(handle, ref size, name) == 0 ? name.ToString() : "none"; }
    finally { CloseHandle(handle); }
  }
}
'@

# 1. Sign with a certificate that exists and is trusted on this runner only.
$sdk = Get-ChildItem "${env:ProgramFiles(x86)}\Windows Kits\10\bin\10.*\x64\signtool.exe" |
  Sort-Object { [version]$_.Directory.Parent.Name } | Select-Object -Last 1 -ExpandProperty FullName
$certificate = New-SelfSignedCertificate -Type Custom -Subject 'CN=PLACEHOLDER' -KeyUsage DigitalSignature -CertStoreLocation Cert:\CurrentUser\My `
  -FriendlyName 'ForeverLink runner test' -NotAfter (Get-Date).AddDays(1) -TextExtension '2.5.29.37={text}1.3.6.1.5.5.7.3.3', '2.5.29.19={text}'
Export-Certificate -Cert $certificate -FilePath "$work\test.cer" | Out-Null
Import-Certificate -FilePath "$work\test.cer" -CertStoreLocation Cert:\LocalMachine\TrustedPeople | Out-Null
foreach ($package in 'dist\ForeverLink.msix', 'dist\ForeverLink-next.msix') {
  & $sdk sign /fd SHA256 /sha1 $certificate.Thumbprint $package
  if ($LASTEXITCODE) { throw "signtool failed for $package" }
}

# 2. A player who uses the released download, with a linked account.
python tests/make_wow_fixture.py "$work\fixture"
if ($LASTEXITCODE) { throw 'Fixture creation failed.' }
$game = "$work\fixture\World of Warcraft\_forever_"
$release = "https://github.com/hubeiqiao/foreverlink/releases/download/v$OldVersion"
$setup = "$work\ForeverLinkSetup.exe"
& "$env:SystemRoot\System32\curl.exe" -fsSL --retry 3 -o $setup "$release/ForeverLinkSetup.exe"
& "$env:SystemRoot\System32\curl.exe" -fsSL --retry 3 -o "$work\sums.txt" "$release/SHA256SUMS.txt"
$hash = (Get-FileHash $setup -Algorithm SHA256).Hash.ToLower()
if ((Get-Content "$work\sums.txt") -notcontains "$hash  ForeverLinkSetup.exe") { throw 'The release does not match its checksum.' }
$oldHome = "$env:LOCALAPPDATA\ForeverLink"
$oldConfig, $oldProgram = "$oldHome\forever.config.json", "$oldHome\ForeverLink.exe"
New-Item -ItemType Directory -Force $oldHome | Out-Null
Write-Json $oldConfig @{ wow_dir = $game; mode = 'cloud'; account = 'FIXTURE_ACCOUNT'; cloud_origin = 'https://cloud.example'; cloud_token = ('x' * 40) }
$user = whoami.exe
icacls.exe $oldConfig /grant "${user}:(F)" | Out-Null
icacls.exe $oldConfig /setowner $user | Out-Null
$env:BROWSER = "$work\browser.cmd"
'@exit /b 0' | Set-Content $env:BROWSER
$process = Start-Process $setup -ArgumentList "--game ""$game""" -PassThru
$null = $process.Handle
if (!$process.WaitForExit(180000) -or $process.ExitCode) { throw "The released setup failed ($($process.ExitCode))." }
function Get-Old { @(Get-CimInstance Win32_Process -Filter "Name='ForeverLink.exe'" | Where-Object ExecutablePath -eq $oldProgram) }
function Get-New { @(Get-CimInstance Win32_Process -Filter "Name='ForeverLink.exe'" | Where-Object ExecutablePath -like '*\WindowsApps\*') }
Check 'the released app runs first' ((Wait-For 60 { Ping }) -and (Get-Old).Count) "$((Get-Old).Count) processes"
$before = Get-Content -Raw $oldConfig
$desktop = [Environment]::GetFolderPath('DesktopDirectory')
Say "Before: task $([bool](Get-ScheduledTask 'Forever MCP Companion' -ErrorAction SilentlyContinue)), desktop shortcut $(Test-Path "$desktop\ForeverLink.lnk")"

# 3. Install the package.
Add-AppxPackage dist\ForeverLink.msix
$app = Get-AppxPackage PLACEHOLDER.ForeverLink
Check 'installed' $app "$($app.PackageFullName), signature $($app.SignatureKind)"
$id, $data = "$($app.PackageFamilyName)!App", "$env:LOCALAPPDATA\Packages\$($app.PackageFamilyName)\LocalState\ForeverLink"
$state = "HKCU:\Software\Classes\Local Settings\Software\Microsoft\Windows\CurrentVersion\AppModel\SystemAppData\$($app.PackageFamilyName)\ForeverLinkStartup"
function Start-App([string]$arguments, [int]$seconds = 120) {
  $started = [Packaged]::Start($id, $arguments)
  try { $process = Get-Process -Id $started } catch { return 'ended before it could be read' }
  $null = $process.Handle
  if (!$process.WaitForExit($seconds * 1000)) { return 'still running' }
  return $process.ExitCode
}
$code = Start-App '--companion' 60
Check 'the startup command does nothing before setup' (($code -eq 0) -and !(Test-Path "$data\forever.config.json") -and (Get-Old).Count) "exit $code"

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
Check 'the addon is installed' (Test-Path "$game\Interface\AddOns\ForeverLink\ForeverLink.toc")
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

# 9. An update closes the running app. The watcher has run for more than the 60 seconds that Windows asks for.
Start-Sleep 30
$watcher = Get-New | Where-Object { $_.CommandLine -notmatch '--config|multiprocessing' } | Select-Object -First 1
Say "Before the update the watcher ran for $([int]((Get-Date) - $watcher.CreationDate).TotalSeconds) s. Restart registration: $([Packaged]::Restart($watcher.ProcessId))"
Add-AppxPackage dist\ForeverLink-next.msix -ForceApplicationShutdown
Say "Updated to $((Get-AppxPackage PLACEHOLDER.ForeverLink).Version). Settings kept: $(Test-Path "$data\forever.config.json")"
Say "The app came back by itself after the update: $(Wait-For 90 { Ping })"
if (!(Ping)) {
  $null = [Packaged]::Start($id, '--companion')
  Check 'the updated app starts with its settings' (Wait-For 60 { Ping })
}
$startup = Get-ItemProperty $state -ErrorAction SilentlyContinue
Check 'the startup task is still on' ($startup.State -eq 2) "State $($startup.State)"
$watcher = Get-New | Where-Object { $_.CommandLine -notmatch '--config|multiprocessing' } | Select-Object -First 1
if ($watcher) { Stop-Process -Id $watcher.ProcessId -Force }
Check 'ending the watcher ends the helper' (Wait-For 15 { !(Get-New).Count })

# 10. Uninstall, with the app running.
$null = [Packaged]::Start($id, '--companion')
$null = Wait-For 60 { Ping }
Get-AppxPackage PLACEHOLDER.ForeverLink | Remove-AppxPackage
Check 'uninstalled while running' (!(Get-AppxPackage PLACEHOLDER.ForeverLink) -and (Wait-For 30 { !(Get-New).Count }))
Say "Left behind: package data $(Test-Path $data), addon $(Test-Path "$game\Interface\AddOns\ForeverLink"), old settings $(Test-Path $oldConfig), startup task $(Test-Path $state)"

Remove-Item "Cert:\LocalMachine\TrustedPeople\$($certificate.Thumbprint)", "Cert:\CurrentUser\My\$($certificate.Thumbprint)"
if ($script:failed) { throw "Failed: $($script:failed -join '; ')" }
