# A picture of the update window that installed Windows helpers show, with the notes of the next version. Runner only.
$ErrorActionPreference = 'Stop'
if (!$env:GITHUB_ACTIONS) { throw 'Run it on a runner.' }
$work = (New-Item -ItemType Directory -Force (Join-Path $env:RUNNER_TEMP 'update-window')).FullName
node tests/update-feed.mjs | Set-Content -Encoding utf8 "$work\feed.json"
if ($LASTEXITCODE) { throw 'No feed' }
$env:FOREVERLINK_UPDATE_PUBLIC_KEY = 'FGcj1aLeNSG1602Z+4S1niWEuh4Sq9Qhsx+Me8PM7tA='
python installer/update_dependencies.py
if ($LASTEXITCODE) { throw 'No WinSparkle' }
$process = Start-Process python -ArgumentList "tests\update_window.py ""$work\feed.json"" ""$env:RUNNER_TEMP\native-update\WinSparkle.dll""" -PassThru -NoNewWindow
Start-Sleep 25
$titles = (Get-Process | Where-Object { $_.MainWindowTitle } | ForEach-Object { $_.MainWindowTitle }) -join ' | '
"Windows: $titles"
Add-Type -AssemblyName System.Drawing, System.Windows.Forms
$area = [Windows.Forms.Screen]::PrimaryScreen.Bounds
$image = [Drawing.Bitmap]::new($area.Width, $area.Height)
$canvas = [Drawing.Graphics]::FromImage($image)
$canvas.CopyFromScreen($area.Location, [Drawing.Point]::Empty, $area.Size)
$image.Save("$work\update-window.png", [Drawing.Imaging.ImageFormat]::Png)
$canvas.Dispose(); $image.Dispose()
if ($process.HasExited) { throw "The window closed with code $($process.ExitCode)" }
Stop-Process -Id $process.Id -Force
if ($titles -notmatch 'Software Update') { throw 'The update window did not open' }
