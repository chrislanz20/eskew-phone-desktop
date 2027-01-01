# What somebody in front of a Windows screen sees and presses. Answers in JSON.
#   shot <file> | windows | taskbar | taskbar-press | pin <shortcut> | find <words> <seconds> | press <words> <seconds>
#   button <words> <seconds> | keys <send keys> | aumid <shortcut>
param([string]$Do, [string]$First = '', [string]$Second = '')
$ErrorActionPreference = 'Continue'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Windows.Forms, System.Drawing
Add-Type @'
using System; using System.Text; using System.Collections.Generic; using System.Runtime.InteropServices;
public static class W {
  delegate bool E(IntPtr h, IntPtr p);
  [DllImport("user32.dll")] static extern bool EnumWindows(E e, IntPtr p);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out R r);
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] static extern void mouse_event(uint f, int x, int y, uint d, UIntPtr e);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [StructLayout(LayoutKind.Sequential)] struct R { public int l, t, r, b; }
  public static List<string> All() { var o = new List<string>(); var f = GetForegroundWindow(); EnumWindows((h, p) => { if (IsWindowVisible(h)) { uint id; GetWindowThreadProcessId(h, out id); R r; GetWindowRect(h, out r); var s = new StringBuilder(300); GetWindowText(h, s, 300); o.Add(id + "\t" + (h == f) + "\t" + IsIconic(h) + "\t" + (r.r - r.l) + "x" + (r.b - r.t) + "\t" + s); } return true; }, IntPtr.Zero); return o; }
  public static void Click(int x, int y) { SetCursorPos(x, y); System.Threading.Thread.Sleep(150); mouse_event(2, 0, 0, 0, UIntPtr.Zero); System.Threading.Thread.Sleep(60); mouse_event(4, 0, 0, 0, UIntPtr.Zero); }
}
'@
$null = [W]::SetProcessDPIAware()
$root = [System.Windows.Automation.AutomationElement]::RootElement
$all = [System.Windows.Automation.TreeScope]::Descendants
$any = [System.Windows.Automation.Condition]::TrueCondition
function Say($x) { ConvertTo-Json -InputObject $x -Compress -Depth 4 }
function Bar {
  $tray = $root.FindFirst([System.Windows.Automation.TreeScope]::Children, (New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ClassNameProperty, 'Shell_TrayWnd')))
  if ($tray) { $tray.FindAll($all, $any) | Where-Object { $_.Current.ControlType.ProgrammaticName -eq 'ControlType.Button' -and ($_.Current.Name -match 'Eskew' -or $_.Current.AutomationId -match 'eskew') } }
}
function Mid($e) { $r = $e.Current.BoundingRectangle; [W]::Click([int]($r.X + $r.Width / 2), [int]($r.Y + $r.Height / 2)) }
# Words anywhere on the screen but in the console: an alert, the list of alerts, a box.
function Look([string]$words, [double]$secs, [string]$kind) {
  $end = (Get-Date).AddSeconds($secs); $mine = @(Get-Process node, pwsh, powershell, WindowsTerminal, conhost -ErrorAction SilentlyContinue | ForEach-Object Id)
  do {
    foreach ($w in $root.FindAll([System.Windows.Automation.TreeScope]::Children, $any)) {
      if ($mine -contains $w.Current.ProcessId) { continue }
      foreach ($e in $w.FindAll($all, $any)) { try { if ($e.Current.Name -like "*$words*" -and -not $e.Current.IsOffscreen -and $e.Current.BoundingRectangle.Width -gt 0 -and (-not $kind -or $e.Current.ControlType.ProgrammaticName -eq "ControlType.$kind")) { return @{ e = $e; window = $w.Current.Name; class = $w.Current.ClassName } } } catch {} }
    }
    Start-Sleep -Milliseconds 200
  } while ((Get-Date) -lt $end)
}
switch ($Do) {
  'shot' { $b = [System.Windows.Forms.SystemInformation]::VirtualScreen; $i = New-Object System.Drawing.Bitmap $b.Width, $b.Height; [System.Drawing.Graphics]::FromImage($i).CopyFromScreen($b.X, $b.Y, 0, 0, $i.Size); $i.Save($First); Say 'ok' }
  'windows' { $ids = @(Get-Process 'Eskew Phone' -ErrorAction SilentlyContinue | ForEach-Object Id)
    Say @([W]::All() | ForEach-Object { $p = $_ -split "`t", 5; if ($ids -contains [int]$p[0] -and $p[3] -notmatch '^0x|x0$') { @{ front = $p[1] -eq 'True'; min = $p[2] -eq 'True'; size = $p[3]; title = $p[4] } } }) }
  'processes' { Say @(Get-CimInstance Win32_Process -Filter "Name='Eskew Phone.exe'" | Where-Object { $_.CommandLine -notmatch '--type=' } | ForEach-Object { $_.ExecutablePath }) }
  'taskbar' { Say @(Bar | ForEach-Object { @{ name = $_.Current.Name; id = $_.Current.AutomationId } }) }
  'taskbar-press' { $b = Bar | Select-Object -First 1; if ($b) { Mid $b; Say $b.Current.Name } else { Say $null } }
  'pin' {
    $f = "$env:RUNNER_TEMP\pins.xml"
    Set-Content $f @"
<?xml version="1.0" encoding="utf-8"?>
<LayoutModificationTemplate xmlns="http://schemas.microsoft.com/Start/2014/LayoutModification" xmlns:defaultlayout="http://schemas.microsoft.com/Start/2014/FullDefaultLayout" xmlns:start="http://schemas.microsoft.com/Start/2014/StartLayout" xmlns:taskbar="http://schemas.microsoft.com/Start/2014/TaskbarLayout" Version="1"><CustomTaskbarLayoutCollection PinListPlacement="Replace"><defaultlayout:TaskbarLayout><taskbar:TaskbarPinList><taskbar:DesktopApp DesktopApplicationLinkPath="$First" /></taskbar:TaskbarPinList></defaultlayout:TaskbarLayout></CustomTaskbarLayoutCollection></LayoutModificationTemplate>
"@
    $k = 'HKCU:\Software\Policies\Microsoft\Windows\Explorer'; $null = New-Item $k -Force
    Set-ItemProperty $k StartLayoutFile $f -Type ExpandString; Set-ItemProperty $k LockedStartLayout 1 -Type DWord
    Stop-Process -Name explorer -Force; Start-Sleep 4; if (-not (Get-Process explorer -ErrorAction SilentlyContinue)) { Start-Process explorer }
    $end = (Get-Date).AddSeconds(40); do { Start-Sleep 1; $b = @(Bar) } while (-not $b.Count -and (Get-Date) -lt $end)
    Remove-Item $k -Recurse -ErrorAction SilentlyContinue # from here the pin is like one they made: nobody puts it back
    Say @($b | ForEach-Object { @{ name = $_.Current.Name; id = $_.Current.AutomationId } })
  }
  'pinned' { $s = New-Object -ComObject WScript.Shell; Say @(Get-ChildItem "$env:APPDATA\Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar" -Filter '*.lnk' -ErrorAction SilentlyContinue | ForEach-Object { @{ name = $_.Name; to = $s.CreateShortcut($_.FullName).TargetPath } }) }
  'aumid' { $d = (New-Object -ComObject Shell.Application).Namespace((Split-Path $First)); $i = $d.ParseName((Split-Path $First -Leaf)); Say @{ id = "$($i.ExtendedProperty('System.AppUserModel.ID'))"; to = (New-Object -ComObject WScript.Shell).CreateShortcut($First).TargetPath } }
  'installed' { Say @(Get-ChildItem 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall' -ErrorAction SilentlyContinue | Where-Object { "$($_.GetValue('DisplayName'))" -like 'Eskew Phone*' } | ForEach-Object { "$($_.GetValue('DisplayVersion'))" }) }
  'find' { $r = Look $First ([double]$Second) ''; Say $(if ($r) { @{ words = $r.e.Current.Name; window = $r.window; class = $r.class } } else { $null }) }
  'press' { $r = Look $First ([double]$Second) ''; if ($r) { $n = $r.e.Current.Name; Mid $r.e; Say @{ words = $n; window = $r.window; class = $r.class } } else { Say $null } }
  'button' { $r = Look $First ([double]$Second) 'Button'; if ($r) { $n = $r.e.Current.Name; Mid $r.e; Say @{ words = $n; window = $r.window } } else { Say $null } }
  'tree' { $o = @(); foreach ($w in $root.FindAll([System.Windows.Automation.TreeScope]::Children, $any)) { $o += "== $($w.Current.Name) | $($w.Current.ClassName)"; if ($w.Current.ClassName -match 'CoreWindow|ControlCenter|Xaml|Tray') { foreach ($e in $w.FindAll($all, $any)) { $o += "   $($e.Current.ControlType.ProgrammaticName -replace 'ControlType.','') | $($e.Current.Name) | $($e.Current.AutomationId)" } } }; $o | Set-Content $First; Say $o.Count }
  'keys' { # win+n needs real key presses
    Add-Type 'using System; using System.Runtime.InteropServices; public static class K { [DllImport("user32.dll")] public static extern void keybd_event(byte k, byte s, uint f, UIntPtr e); }'
    if ($First -eq 'win+n') { [K]::keybd_event(0x5B, 0, 0, [UIntPtr]::Zero); [K]::keybd_event(0x4E, 0, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds 80; [K]::keybd_event(0x4E, 0, 2, [UIntPtr]::Zero); [K]::keybd_event(0x5B, 0, 2, [UIntPtr]::Zero) } else { [System.Windows.Forms.SendKeys]::SendWait($First) }
    Say 'ok' }
}
