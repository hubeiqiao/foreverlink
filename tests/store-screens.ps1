# Pictures of the packaged app: setup in Edge, the home page, and the plain window. Runner only: see store-common.ps1.
. "$PSScriptRoot\store-common.ps1"

$shots = (New-Item -ItemType Directory -Force "$work\screens").FullName
Set-DisplayResolution -Width 1920 -Height 1080 -Force -ErrorAction Continue
Start-Sleep 3
Add-Type -AssemblyName System.Drawing, System.Windows.Forms
Add-Type @'
using System; using System.Runtime.InteropServices; using System.Text;
public static class Windows {
  [StructLayout(LayoutKind.Sequential)] public struct Rect { public int Left, Top, Right, Bottom; }
  delegate bool Each(IntPtr window, IntPtr data);
  [DllImport("user32")] static extern bool EnumWindows(Each each, IntPtr data);
  [DllImport("user32")] static extern bool IsWindowVisible(IntPtr window);
  [DllImport("user32", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr window, StringBuilder text, int size);
  [DllImport("user32")] static extern bool GetWindowRect(IntPtr window, out Rect rect);
  [DllImport("user32")] static extern bool SetForegroundWindow(IntPtr window);
  [DllImport("user32")] static extern uint GetDpiForWindow(IntPtr window);
  [DllImport("user32")] static extern IntPtr GetWindowDpiAwarenessContext(IntPtr window);
  [DllImport("user32")] static extern bool AreDpiAwarenessContextsEqual(IntPtr a, IntPtr b);
  public static string Describe(string title) { string found = null;
    EnumWindows((w, d) => { var text = new StringBuilder(256); GetWindowText(w, text, 256); if (!IsWindowVisible(w) || text.ToString() != title) return true;
      Rect r; GetWindowRect(w, out r); SetForegroundWindow(w);
      found = String.Format("{0}x{1} at {2},{3}, dpi {4}, per monitor v2 {5}", r.Right - r.Left, r.Bottom - r.Top, r.Left, r.Top, GetDpiForWindow(w), AreDpiAwarenessContextsEqual(GetWindowDpiAwarenessContext(w), (IntPtr)(-4))); return false; }, IntPtr.Zero);
    return found; } }
'@
function Save-Screen([string]$name) {
  $window = [Windows]::Describe('ForeverLink')
  Start-Sleep 2
  $area = [Windows.Forms.Screen]::PrimaryScreen.Bounds
  $image = [Drawing.Bitmap]::new($area.Width, $area.Height)
  $canvas = [Drawing.Graphics]::FromImage($image)
  $canvas.CopyFromScreen($area.Location, [Drawing.Point]::Empty, $area.Size)
  $image.Save("$shots\$name.png", [Drawing.Imaging.ImageFormat]::Png)
  $canvas.Dispose(); $image.Dispose()
  Say "$name`: window $window on $($area.Width)x$($area.Height)"
}
# Without this, the first Edge window of a new computer shows its own welcome page.
New-Item -Force HKLM:\SOFTWARE\Policies\Microsoft\Edge | Out-Null
Set-ItemProperty HKLM:\SOFTWARE\Policies\Microsoft\Edge HideFirstRunExperience 1 -Type DWord

# The download was used here before, so setup knows the game folder.
New-Config $oldConfig
Install-Package
$null = [Packaged]::Start($id, '')
$url = Get-Page 90
Start-Sleep 5
foreach ($language in 'en', 'zh') { $null = Send-Page $url language $language; Save-Screen "setup-$language" }
$null = Send-Page $url install
$null = Wait-For 120 { !(Invoke-RestMethod ($url + 'state') -TimeoutSec 5).busy }
Save-Screen 'done-zh'
$null = Send-Page $url open
Start-Sleep 12
Check 'setup in its window leads to the home page' ((Get-Owner) -eq 'new')
foreach ($language in 'zh', 'en') {
  Get-Process msedge -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  [IO.File]::WriteAllText("$data\language", $language)
  $code = Start-App '' 60
  Start-Sleep 10
  Save-Screen "home-$language"
}
Get-Process msedge -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue

# The plain window appears only where neither Edge nor a browser can open. It is shown from the source here, in both
# languages, at the size that a display at 100% and at 200% asks for.
foreach ($scale in 100, 200) {
  foreach ($language in 'en', 'zh') {
    $process = Start-Process python -ArgumentList "tests\store_window.py $language $scale ""$game""" -PassThru
    $null = Wait-For 30 { [Windows]::Describe('ForeverLink') }
    Start-Sleep 2
    Save-Screen "plain-$language-$scale"
    Stop-Process -Id $process.Id -Force -ErrorAction SilentlyContinue
  }
}
Get-AppxPackage PLACEHOLDER.ForeverLink | Remove-AppxPackage
Complete-Test
