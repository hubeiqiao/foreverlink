# Shared by the tests of the Store package: GitHub's Windows runner only, with synthetic data.
# Signs dist\*.msix with a throwaway certificate. Needs Windows PowerShell 5.1, which has the Appx commands.
param([string]$OldVersion = '0.4.86')
$ErrorActionPreference = 'Stop'
if (!$env:GITHUB_ACTIONS) { throw 'This trusts a test certificate and replaces an installed ForeverLink. Run it on a runner.' }

$work = (New-Item -ItemType Directory -Force (Join-Path $env:RUNNER_TEMP 'store')).FullName
$script:failed = @()
function Say([string]$text) { Write-Host $text; "- $text" | Add-Content -Encoding utf8 $env:GITHUB_STEP_SUMMARY }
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
foreach ($package in Get-ChildItem dist\*.msix | ForEach-Object FullName) {
  & $sdk sign /fd SHA256 /sha1 $certificate.Thumbprint $package
  if ($LASTEXITCODE) { throw "signtool failed for $package" }
}


python tests/make_wow_fixture.py "$work\fixture"
if ($LASTEXITCODE) { throw 'Fixture creation failed.' }
$game = "$work\fixture\World of Warcraft\_forever_"
$addon = "$game\Interface\AddOns\ForeverLink"
$oldHome = "$env:LOCALAPPDATA\ForeverLink"
$oldConfig, $oldProgram = "$oldHome\forever.config.json", "$oldHome\ForeverLink.exe"
$env:BROWSER = "$work\browser.cmd"
'@exit /b 0' | Set-Content $env:BROWSER

# Settings of a player with a linked account. The cloud address does not exist.
function New-Config([string]$path) {
  New-Item -ItemType Directory -Force (Split-Path $path) | Out-Null
  Write-Json $path @{ wow_dir = $game; mode = 'cloud'; account = 'FIXTURE_ACCOUNT'; cloud_origin = 'https://cloud.example'; cloud_token = ('x' * 40) }
  $user = whoami.exe
  icacls.exe $path /grant "${user}:(F)" | Out-Null
  icacls.exe $path /setowner $user | Out-Null
}
function Install-Released {
  $release = "https://github.com/hubeiqiao/foreverlink/releases/download/v$OldVersion"
  $setup = "$work\ForeverLinkSetup.exe"
  if (!(Test-Path $setup)) {
    & "$env:SystemRoot\System32\curl.exe" -fsSL --retry 3 -o $setup "$release/ForeverLinkSetup.exe"
    & "$env:SystemRoot\System32\curl.exe" -fsSL --retry 3 -o "$work\sums.txt" "$release/SHA256SUMS.txt"
    $hash = (Get-FileHash $setup -Algorithm SHA256).Hash.ToLower()
    if ((Get-Content "$work\sums.txt") -notcontains "$hash  ForeverLinkSetup.exe") { throw 'The release does not match its checksum.' }
  }
  $process = Start-Process $setup -ArgumentList "--game ""$game""" -PassThru
  $null = $process.Handle
  if (!$process.WaitForExit(180000)) { throw 'The released setup did not end.' }
  return $process.ExitCode
}
function Get-Old { @(Get-CimInstance Win32_Process -Filter "Name='ForeverLink.exe'" | Where-Object ExecutablePath -eq $oldProgram) }
function Get-New { @(Get-CimInstance Win32_Process -Filter "Name='ForeverLink.exe'" | Where-Object ExecutablePath -like '*\WindowsApps\*') }
function Install-Package {
  Add-AppxPackage dist\ForeverLink.msix
  $script:app = Get-AppxPackage PLACEHOLDER.ForeverLink
  $script:id = "$($app.PackageFamilyName)!App"
  $script:data = "$env:LOCALAPPDATA\Packages\$($app.PackageFamilyName)\LocalState\ForeverLink"
}
function Start-App([string]$arguments, [int]$seconds = 120) {
  $started = [Packaged]::Start($id, $arguments)
  try { $process = Get-Process -Id $started } catch { return 'ended before it could be read' }
  $null = $process.Handle
  if (!$process.WaitForExit($seconds * 1000)) { return 'still running' }
  return $process.ExitCode
}
# Which program answers on the port of the home page: old, new or none.
function Get-Owner {
  $owner = Get-NetTCPConnection -LocalPort 47615 -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty OwningProcess
  if (!$owner) { return 'none' }
  if ((Get-Old).ProcessId -contains $owner) { return 'old' }
  if ((Get-New).ProcessId -contains $owner) { return 'new' }
  return 'other'
}
# The address of the window that the app opened in Edge, and an action of the player in it.
function Get-Page([int]$seconds = 60) {
  $deadline = (Get-Date).AddSeconds($seconds)
  do {
    foreach ($line in Get-CimInstance Win32_Process -Filter "Name='msedge.exe'" | ForEach-Object CommandLine) {
      if ($line -match '--app="?(http://127\.0\.0\.1:(?!47615)\d+/[\w-]+/)') {
        $url = $Matches[1]
        try { $null = Invoke-RestMethod ($url + 'state') -TimeoutSec 5; return $url } catch {}
      }
    }
    Start-Sleep 1
  } while ((Get-Date) -lt $deadline)
  throw 'No window of the app.'
}
function Send-Page([string]$url, [string]$name, $value = $null) {
  $origin = ([uri]$url).GetLeftPart('Authority')
  Invoke-RestMethod ($url + 'act') -Method Post -ContentType 'application/json' -Headers @{ Origin = $origin } -Body (@{ name = $name; value = $value } | ConvertTo-Json)
}
# The processes of the package and its version, now.
function Show-App([string]$when) {
  Write-Host "$(Get-Date -Format HH:mm:ss.fff) $when, registered $((Get-AppxPackage PLACEHOLDER.ForeverLink).Version)"
  foreach ($one in Get-New) { Write-Host "  $($one.ProcessId), parent $($one.ParentProcessId), started $($one.CreationDate.ToString('HH:mm:ss.fff')): $($one.ExecutablePath) | $($one.CommandLine)" }
}
# What Windows logged about the package since then.
function Show-Deployment($since) {
  foreach ($log in 'AppXDeploymentServer/Operational', 'AppModel-Runtime/Admin') {
    Get-WinEvent -FilterHashtable @{ LogName = "Microsoft-Windows-$log"; StartTime = $since } -ErrorAction SilentlyContinue | Sort-Object TimeCreated |
      Where-Object { $_.Id -in 201, 203, 210, 211, 217, 400, 401, 404, 603, 617, 638, 649, 658 } |
      ForEach-Object { Write-Host "  $($_.TimeCreated.ToString('HH:mm:ss.fff')) $($_.Id) $($_.Message -replace '\s+', ' ' -replace 'S-1-5-21-[\d-]+', 'SID')" }
  }
}
# What a player does in Settings, Apps: ForeverLink from the download, Uninstall. Returns the exit code.
function Uninstall-Old([switch]$Data) {
  Get-Process msedge -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  $entry = Get-ItemProperty HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\ForeverLink
  $null = $entry.UninstallString -match '^"?(.+?\.exe)"?\s+(.+)$'
  $process = Start-Process $Matches[1] -ArgumentList $Matches[2] -PassThru
  $null = $process.Handle
  $url = Get-Page
  if ($Data) { $null = Send-Page $url data $true }
  $null = Send-Page $url remove
  $null = Wait-For 60 { try { !(Invoke-RestMethod ($url + 'state') -TimeoutSec 5).busy } catch { $true } }
  try {
    $text = (Invoke-RestMethod ($url + 'state') -TimeoutSec 5).html
    if ($text -match 'class="err"[^>]*>([^<]+)') { Say "The uninstaller said: $($Matches[1])" }
    $null = Send-Page $url close
  } catch {}
  if (!$process.WaitForExit(60000)) { return 'still running' }
  return $process.ExitCode
}
function Complete-Test {
  Remove-Item "Cert:\LocalMachine\TrustedPeople\$($certificate.Thumbprint)", "Cert:\CurrentUser\My\$($certificate.Thumbprint)"
  if ($script:failed) { throw "Failed: $($script:failed -join '; ')" }
}
