# Which packaged programs does Windows start again after an update had to close them? Small stand-ins, runner only.
$ErrorActionPreference = 'Stop'
if (!$env:GITHUB_ACTIONS) { throw 'This trusts a test certificate. Run it on a runner.' }
$work = (New-Item -ItemType Directory -Force (Join-Path $env:RUNNER_TEMP 'restart')).FullName
$logs = (New-Item -ItemType Directory -Force 'C:\restart-probe').FullName
[IO.File]::WriteAllText("$work\probe.cs", @'
using System; using System.IO; using System.Runtime.InteropServices; using System.Threading; using System.Windows.Forms;
class Hidden : Form { string log; public Hidden(string log, bool visible) { this.log = log; ShowInTaskbar = visible; if (!visible) { var h = Handle; } }
  protected override void WndProc(ref Message m) { if (m.Msg == 0x11 || m.Msg == 0x16 || m.Msg == 0x10) File.AppendAllText(log, "message 0x" + m.Msg.ToString("x") + "\r\n"); base.WndProc(ref m); if (m.Msg == 0x16) Environment.Exit(0); } }
static class Probe {
  [DllImport("kernel32", CharSet = CharSet.Unicode)] static extern int RegisterApplicationRestart(string line, int flags);
  [STAThread] static void Main(string[] args) {
    string name = Path.GetFileNameWithoutExtension(Application.ExecutablePath), log = @"C:\restart-probe\" + name + ".log";
    string[] parts = name.Split('_'); int result = RegisterApplicationRestart("again", int.Parse(parts[2]));
    File.AppendAllText(log, "start [" + String.Join(" ", args) + "] registered 0x" + result.ToString("x") + "\r\n");
    if (parts[1] == "none") Thread.Sleep(Timeout.Infinite);
    var form = new Hidden(log, parts[1] == "visible"); if (parts[1] == "visible") Application.Run(form); else Application.Run();
  } }
'@)
$kit = Get-ChildItem "${env:ProgramFiles(x86)}\Windows Kits\10\bin\10.*\x64\makeappx.exe" | Sort-Object { [version]$_.Directory.Parent.Name } | Select-Object -Last 1 -ExpandProperty DirectoryName
$certificate = New-SelfSignedCertificate -Type Custom -Subject 'CN=PLACEHOLDER' -KeyUsage DigitalSignature -CertStoreLocation Cert:\CurrentUser\My `
  -NotAfter (Get-Date).AddDays(1) -TextExtension '2.5.29.37={text}1.3.6.1.5.5.7.3.3', '2.5.29.19={text}'
Export-Certificate -Cert $certificate -FilePath "$work\test.cer" | Out-Null
Import-Certificate -FilePath "$work\test.cer" -CertStoreLocation Cert:\LocalMachine\TrustedPeople | Out-Null
$names = 'p_none_0', 'p_none_8', 'p_hidden_0', 'p_hidden_8', 'p_visible_8'
foreach ($name in $names) {
  foreach ($version in '1.0.0.0', '2.0.0.0') {
    $layout = (New-Item -ItemType Directory "$work\$name-$version").FullName
    & "$env:SystemRoot\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:winexe "/out:$layout\$name.exe" "$work\probe.cs"
    if ($LASTEXITCODE) { throw 'csc failed' }
    Copy-Item installer/icons/page.png "$layout\logo.png"
    $identity = $name.Replace('_', '.')
    [IO.File]::WriteAllText("$layout\AppxManifest.xml", @"
<?xml version="1.0" encoding="utf-8"?>
<Package xmlns="http://schemas.microsoft.com/appx/manifest/foundation/windows10" xmlns:uap="http://schemas.microsoft.com/appx/manifest/uap/windows10" xmlns:rescap="http://schemas.microsoft.com/appx/manifest/foundation/windows10/restrictedcapabilities" IgnorableNamespaces="uap rescap">
<Identity Name="$identity" Publisher="CN=PLACEHOLDER" Version="$version" ProcessorArchitecture="x64"/>
<Properties><DisplayName>$identity</DisplayName><PublisherDisplayName>PLACEHOLDER</PublisherDisplayName><Logo>logo.png</Logo></Properties>
<Dependencies><TargetDeviceFamily Name="Windows.Desktop" MinVersion="10.0.19041.0" MaxVersionTested="10.0.26100.0"/></Dependencies>
<Resources><Resource Language="en-us"/></Resources>
<Applications><Application Id="App" Executable="$name.exe" EntryPoint="Windows.FullTrustApplication"><uap:VisualElements DisplayName="$identity" Description="probe" BackgroundColor="transparent" Square150x150Logo="logo.png" Square44x44Logo="logo.png"/></Application></Applications>
<Capabilities><rescap:Capability Name="runFullTrust"/></Capabilities></Package>
"@)
    & "$kit\makeappx.exe" pack /o /h SHA256 /d $layout /p "$layout.msix" | Out-Null
    & "$kit\signtool.exe" sign /fd SHA256 /sha1 $certificate.Thumbprint "$layout.msix" | Out-Null
    if ($LASTEXITCODE) { throw 'signtool failed' }
  }
  Add-AppxPackage "$work\$name-1.0.0.0.msix"
  Start-Process "shell:AppsFolder\$((Get-AppxPackage $identity).PackageFamilyName)!App"
}
Start-Sleep 75
"Session $((Get-Process -Id $PID).SessionId), interactive $([Environment]::UserInteractive)" | Tee-Object -Append $env:GITHUB_STEP_SUMMARY
foreach ($name in $names) { Add-AppxPackage "$work\$name-2.0.0.0.msix" -ForceTargetApplicationShutdown }
Start-Sleep 45
foreach ($name in $names) {
  "- $name runs $(@(Get-Process $name -ErrorAction SilentlyContinue).Count): $((Get-Content "$logs\$name.log") -join '; ')" | Tee-Object -Append $env:GITHUB_STEP_SUMMARY
  Get-AppxPackage $name.Replace('_', '.') | Remove-AppxPackage
}
