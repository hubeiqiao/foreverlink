# Build the unsigned Microsoft Store package dist\ForeverLink.msix. The Store signs it after certification.
# Partner Center shows the three identity values under Product identity once the name is reserved.
param(
  [string]$IdentityName = 'PLACEHOLDER.ForeverLink',
  [string]$Publisher = 'CN=PLACEHOLDER',
  [string]$PublisherDisplayName = 'PLACEHOLDER',
  [int]$Build = -1,  # Only for tests: another third number for the same program.
  [switch]$SkipProgram,
  [string]$Out = 'dist\ForeverLink.msix'
)
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
Set-Location (Split-Path $PSScriptRoot)

if (!$SkipProgram) {
  $env:FOREVERLINK_STORE = '1'
  & "$PSScriptRoot\build-windows.ps1"
}
$program = 'dist\ForeverLink'
if (!(Test-Path "$program\ForeverLink.exe")) { throw 'The program folder is missing.' }

# The Store wants a first number above 0 and keeps the fourth for itself: helper 0.4.86 becomes package 1.4.86.0.
$version = [version](Get-Content -Raw data/helper-release.json | ConvertFrom-Json).version
$third = if ($Build -ge 0) { $Build } else { $version.Build }
$package = "$($version.Major + 1).$($version.Minor).$third.0"

$layout = Join-Path ([IO.Path]::GetTempPath()) "foreverlink-store-$([guid]::NewGuid())"
Copy-Item -Recurse $program $layout
$manifest = Get-Content -Raw installer/store/AppxManifest.xml
$values = @{ IDENTITY_NAME = $IdentityName; PUBLISHER = $Publisher; PUBLISHER_DISPLAY_NAME = $PublisherDisplayName; VERSION = $package }
foreach ($name in $values.Keys) { $manifest = $manifest.Replace("@$name@", [Security.SecurityElement]::Escape($values[$name])) }
[IO.File]::WriteAllText("$layout\AppxManifest.xml", $manifest)

Add-Type -AssemblyName System.Drawing
New-Item -ItemType Directory "$layout\Assets" | Out-Null
$icon = [Drawing.Image]::FromFile((Resolve-Path installer/icons/mac.png))
foreach ($asset in @{ Square150x150Logo = 150; Square44x44Logo = 44; StoreLogo = 50 }.GetEnumerator()) {
  $image = [Drawing.Bitmap]::new($asset.Value, $asset.Value)
  $canvas = [Drawing.Graphics]::FromImage($image)
  $canvas.InterpolationMode = 'HighQualityBicubic'
  $canvas.DrawImage($icon, 0, 0, $asset.Value, $asset.Value)
  $image.Save("$layout\Assets\$($asset.Key).png", [Drawing.Imaging.ImageFormat]::Png)
  $canvas.Dispose(); $image.Dispose()
}
$icon.Dispose()

$tool = Get-ChildItem "${env:ProgramFiles(x86)}\Windows Kits\10\bin\10.*\x64\makeappx.exe" |
  Sort-Object { [version]$_.Directory.Parent.Name } | Select-Object -Last 1 -ExpandProperty FullName
if (!$tool) { throw 'The Windows SDK with makeappx.exe is missing.' }
& $tool pack /o /h SHA256 /d $layout /p $Out | Select-Object -Last 3 | Out-Host
Remove-Item -Recurse -Force $layout
Write-Output "$Out $package $((Get-FileHash $Out -Algorithm SHA256).Hash.ToLower())"
