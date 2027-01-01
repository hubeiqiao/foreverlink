# Scan one file with Microsoft Defender and current definitions. Used on GitHub's Windows runner only.
# GitHub's image turns real-time protection and cloud lookups off and excludes C:\ and D:\, so a scan that finds
# nothing proves nothing until the same scanner has found the standard antivirus test file in the same folder.
param(
  [Parameter(Mandatory)][string]$Path,
  [Parameter(Mandatory)][string]$Name
)
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false

function Write-Result([string]$text) {
  Write-Output $text
  if ($env:GITHUB_STEP_SUMMARY) { "- $text" | Add-Content -Encoding utf8 $env:GITHUB_STEP_SUMMARY }
}

$platform = Get-ChildItem "$env:ProgramData\Microsoft\Windows Defender\Platform\*\MpCmdRun.exe" -ErrorAction SilentlyContinue |
  Where-Object { $_.Directory.Name -match '^\d+(\.\d+)+(-|$)' } | Sort-Object { [version](($_.Directory.Name -split '-')[0]) } | Select-Object -Last 1 -ExpandProperty FullName
$scanner = @($platform, "$env:ProgramFiles\Windows Defender\MpCmdRun.exe") | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
if (!$scanner) { throw 'The scan could not run: this runner has no MpCmdRun.exe.' }
if ((Get-Service WinDefend).Status -ne 'Running') {
  Start-Service WinDefend
  (Get-Service WinDefend).WaitForStatus('Running', '00:01:00')
}

# Cloud lookups on, as on a player's computer. Never submit samples. The runner is thrown away afterwards.
# A service that has just started can refuse this for a while (0x800106ba).
for ($try = 1; ; $try++) {
  try {
    Set-MpPreference -MAPSReporting Advanced -SubmitSamplesConsent NeverSend -DisableArchiveScanning $false
    break
  } catch {
    if ($try -ge 6) { throw }
    Write-Output "Defender is not ready yet: $_"
    Start-Sleep -Seconds 10
  }
}
foreach ($source in @(), @('-MMPC')) {
  & $scanner -SignatureUpdate @source | Out-Host
  $status = Get-MpComputerStatus
  if ($status.AntivirusSignatureLastUpdated -gt (Get-Date).AddDays(-2)) { break }
}
if (!$status.AntivirusEnabled -or $status.AntivirusSignatureLastUpdated -le (Get-Date).AddDays(-2)) {
  throw "The scan could not run: antivirus enabled $($status.AntivirusEnabled), definitions from $($status.AntivirusSignatureLastUpdated)."
}
& $scanner -ValidateMapsConnection | Out-Host
$cloud = if ($LASTEXITCODE -eq 0) { 'with cloud lookups' } else { 'without cloud lookups' }

function Invoke-Scan([string]$file) {
  # -DisableRemediation ignores the image's exclusions, scans inside archives and changes nothing.
  $output = & $scanner -Scan -ScanType 3 -File $file -DisableRemediation 2>&1 | Out-String
  $code = $LASTEXITCODE
  Write-Host $output
  $threats = @([regex]::Matches($output, '(?m)^\s*Threat\s*:\s*(\S.*?)\s*$') | ForEach-Object { $_.Groups[1].Value } | Select-Object -Unique)
  if ($threats) { return $threats }
  # Exit status 2 also means a failed scan. Only an explicit clean answer counts as clean.
  if ($code -ne 0 -or $output -notmatch 'found no threats') { throw "The scan could not run: exit status $code without a result." }
}

$folder = New-Item -ItemType Directory -Path (Join-Path $env:RUNNER_TEMP "defender-$([guid]::NewGuid())")
# The harmless EICAR test file. It is joined here, or antivirus programs would remove this script from a checkout.
$test = Join-Path $folder 'eicar.com'
[IO.File]::WriteAllText($test, 'X5O!P%@AP[4\PZX54(P^)7CC)7}$' + 'EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*')
if (!(@(Invoke-Scan $test) -match 'EICAR')) { throw 'The scan could not run: Defender did not find the antivirus test file.' }

$file = Join-Path $folder (Split-Path $Path -Leaf)
Copy-Item $Path $file
$hash = (Get-FileHash $file -Algorithm SHA256).Hash.ToLower()
$threats = @(Invoke-Scan $file)
if (!(Test-Path $file)) { $threats += 'the file was removed during the scan' }
$context = "definitions $($status.AntivirusSignatureVersion), engine $($status.AMEngineVersion), $cloud, SHA-256 $hash"
if ($threats) {
  Write-Result "$Name`: Microsoft Defender reports $($threats -join ', ') ($context)"
  exit 1
} else {
  Write-Result "$Name`: Microsoft Defender found no threats ($context)"
}
exit 0
