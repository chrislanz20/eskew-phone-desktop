# What somebody in front of a Windows screen sees and presses. Answers in JSON.
#   shot <file> | windows | taskbar | taskbar-press | pin <shortcut> | find <words> <seconds> | press <words> <seconds>
#   button <words> <seconds> | keys <send keys> | aumid <shortcut> | box <words on a button of the app's own box> <seconds>
#   front <program> | quiet <off|on> (do not disturb) | switches | switch <words> <on|off> (Windows' own microphone page)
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
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindowEx(IntPtr p, IntPtr after, string cls, string name);
  // Windows keeps its own panels (an alert, the list of alerts) out of every list of windows; asked for by kind they are there.
  public static List<IntPtr> Panels() { var o = new List<IntPtr>(); var h = IntPtr.Zero; while ((h = FindWindowEx(IntPtr.Zero, h, "Windows.UI.Core.CoreWindow", null)) != IntPtr.Zero && o.Count < 50) o.Add(h); return o; }
  [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr w, E e, IntPtr p);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern void keybd_event(byte k, byte s, uint f, UIntPtr e);
  static string Class(IntPtr h) { var s = new StringBuilder(200); GetClassName(h, s, 200); return s.ToString(); }
  static string Text(IntPtr h) { var s = new StringBuilder(300); GetWindowText(h, s, 300); return s.ToString(); }
  // A button in a box of Windows' own, which the app opened: the mouse goes there and presses it.
  public static string Box(int[] ids, string words) { string hit = null; EnumWindows((h, p) => { uint id; GetWindowThreadProcessId(h, out id); if (hit == null && IsWindowVisible(h) && Array.IndexOf(ids, (int)id) >= 0 && Class(h) == "#32770") EnumChildWindows(h, (c, q) => { var t = Text(c).Replace("&", ""); if (hit == null && t == words && IsWindowVisible(c)) { R r; GetWindowRect(c, out r); hit = t; Click((r.l + r.r) / 2, (r.t + r.b) / 2); } return true; }, IntPtr.Zero); return true; }, IntPtr.Zero); return hit; }
  // As alt+tab does it.
  public static bool Front(int[] ids) { var done = false; EnumWindows((h, p) => { uint id; GetWindowThreadProcessId(h, out id); if (!done && IsWindowVisible(h) && Text(h) != "" && Array.IndexOf(ids, (int)id) >= 0) { keybd_event(0x12, 0, 0, UIntPtr.Zero); done = SetForegroundWindow(h); keybd_event(0x12, 0, 2, UIntPtr.Zero); } return true; }, IntPtr.Zero); return done; }
  [StructLayout(LayoutKind.Sequential)] struct R { public int l, t, r, b; }
  public static List<string> All() { var o = new List<string>(); var f = GetForegroundWindow(); EnumWindows((h, p) => { if (IsWindowVisible(h)) { uint id; GetWindowThreadProcessId(h, out id); R r; GetWindowRect(h, out r); o.Add(id + "\t" + (h == f) + "\t" + IsIconic(h) + "\t" + (r.r - r.l) + "x" + (r.b - r.t) + "\t" + Class(h) + "\t" + Text(h)); } return true; }, IntPtr.Zero); return o; }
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
function Tops { foreach ($h in [W]::Panels()) { try { [System.Windows.Automation.AutomationElement]::FromHandle($h) } catch {} }; $root.FindAll([System.Windows.Automation.TreeScope]::Children, $any) }
function Mid($e) { $r = $e.Current.BoundingRectangle; [W]::Click([int]($r.X + $r.Width / 2), [int]($r.Y + $r.Height / 2)) }
# Words anywhere on the screen but in the console: an alert, the list of alerts, a box.
function Look([string]$words, [double]$secs, [string]$kind) {
  $end = (Get-Date).AddSeconds($secs); $mine = @(Get-Process node, pwsh, powershell, WindowsTerminal, conhost -ErrorAction SilentlyContinue | ForEach-Object Id)
  do {
    foreach ($w in @(Tops)) {
      if ($mine -contains $w.Current.ProcessId) { continue }
      foreach ($e in $w.FindAll($all, $any)) { try { if ($e.Current.Name -like "*$words*" -and -not $e.Current.IsOffscreen -and $e.Current.BoundingRectangle.Width -gt 0 -and (-not $kind -or $e.Current.ControlType.ProgrammaticName -eq "ControlType.$kind")) { return @{ e = $e; window = $w.Current.Name; class = $w.Current.ClassName } } } catch {} }
    }
    Start-Sleep -Milliseconds 200
  } while ((Get-Date) -lt $end)
}
switch ($Do) {
  'shot' { $b = [System.Windows.Forms.SystemInformation]::VirtualScreen; $i = New-Object System.Drawing.Bitmap $b.Width, $b.Height; [System.Drawing.Graphics]::FromImage($i).CopyFromScreen($b.X, $b.Y, 0, 0, $i.Size); $i.Save($First); Say 'ok' }
  'windows' { $ids = @(Get-Process 'Eskew Phone' -ErrorAction SilentlyContinue | ForEach-Object Id)
    Say @([W]::All() | ForEach-Object { $p = $_ -split "`t", 6; if ($ids -contains [int]$p[0] -and $p[3] -notmatch '^0x|x0$') { @{ front = $p[1] -eq 'True'; min = $p[2] -eq 'True'; size = $p[3]; title = $p[5]; box = $p[4] -eq '#32770' } } }) }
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
  'box' { $end = (Get-Date).AddSeconds([double]$Second); do { $ids = [int[]]@(Get-Process 'Eskew Phone' -ErrorAction SilentlyContinue | ForEach-Object Id); $h = [W]::Box($ids, $First); if (-not $h) { Start-Sleep -Milliseconds 300 } } while (-not $h -and (Get-Date) -lt $end); Say $h }
  'front' { Say ([W]::Front([int[]]@(Get-Process $First -ErrorAction SilentlyContinue | ForEach-Object Id))) }
  'quiet' { # the same setting as the bell's own "Do not disturb" button
    Add-Type @'
using System; using System.Runtime.InteropServices;
[ComImport, Guid("6bff4732-81ec-4ffb-ae67-b6c1bc29631f"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IQuiet { [return: MarshalAs(UnmanagedType.LPWStr)] string Get(); void Set([MarshalAs(UnmanagedType.LPWStr)] string id); }
[ComImport, Guid("f53321fa-34f8-4b7f-b9a3-361877cb94cf")] class QuietC { }
public static class Q { public static string To(string id) { var q = (IQuiet)new QuietC(); var was = q.Get(); q.Set(id); return was + " -> " + q.Get(); } }
'@
    try { $q = [Q]::To("Microsoft.QuietHoursProfile.$(if ($First -eq 'off') { 'Unrestricted' } else { 'AlarmsOnly' })") } catch { $q = "$_" }
    $n = 'HKCU:\Software\Microsoft\Windows\CurrentVersion'
    Say @{ set = $q; toasts = "$((Get-ItemProperty "$n\PushNotifications" -ErrorAction SilentlyContinue).ToastEnabled)"; services = @(Get-Service Wpn* -ErrorAction SilentlyContinue | ForEach-Object { "$($_.Name) $($_.Status)" }); shell = @(Get-Process ShellExperienceHost, StartMenuExperienceHost, ShellHost -ErrorAction SilentlyContinue | ForEach-Object ProcessName) } }
  { $_ -in 'switches', 'switch' } {
    if (-not (Get-Process SystemSettings -ErrorAction SilentlyContinue)) { Start-Process 'ms-settings:privacy-microphone'; Start-Sleep 5 }
    function Switches { foreach ($w in $root.FindAll([System.Windows.Automation.TreeScope]::Children, $any)) { if ($w.Current.Name -eq 'Settings') { foreach ($e in $w.FindAll($all, $any)) { $t = $null; if ($e.TryGetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern, [ref]$t)) { @{ name = $e.Current.Name; id = $e.Current.AutomationId; on = "$($t.Current.ToggleState)" -eq 'On'; t = $t; usable = $e.Current.IsEnabled } } } } } }
    if ($Do -eq 'switch') { $s = Switches | Where-Object { $_.name -eq $First -or $_.id -eq $First } | Select-Object -First 1; if ($s -and $s.on -ne ($Second -eq 'on')) { try { $s.t.Toggle() } catch { [Console]::Error.WriteLine("$_") }; Start-Sleep 2 } }
    Say @(Switches | ForEach-Object { @{ name = $_.name; id = $_.id; on = $_.on; usable = $_.usable } }) }
  'tree' { $o = @(); foreach ($w in @(Tops)) { $o += "== $($w.Current.Name) | $($w.Current.ClassName)"; if ($w.Current.ClassName -match 'CoreWindow|ControlCenter|Xaml|Tray') { foreach ($e in $w.FindAll($all, $any)) { $o += "   $($e.Current.ControlType.ProgrammaticName -replace 'ControlType.','') | $($e.Current.Name) | $($e.Current.AutomationId)" } } }; $o | Set-Content $First; Say $o.Count }
  'keys' { # win+n needs real key presses
    Add-Type 'using System; using System.Runtime.InteropServices; public static class K { [DllImport("user32.dll")] public static extern void keybd_event(byte k, byte s, uint f, UIntPtr e); }'
    if ($First -eq 'win+n') { [K]::keybd_event(0x5B, 0, 0, [UIntPtr]::Zero); [K]::keybd_event(0x4E, 0, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds 80; [K]::keybd_event(0x4E, 0, 2, [UIntPtr]::Zero); [K]::keybd_event(0x5B, 0, 2, [UIntPtr]::Zero) } else { [System.Windows.Forms.SendKeys]::SendWait($First) }
    Say 'ok' }
}
