param([string]$do, [int]$x = 0, [int]$y = 0, [int]$owner = 0)
Add-Type -ReferencedAssemblies System.Drawing @'
using System; using System.Text; using System.Collections.Generic; using System.Runtime.InteropServices;
public static class W {
  public delegate bool Cb(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(Cb c, IntPtr l);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsWindowEnabled(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint c);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
  [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(P p);
  [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h, uint f);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] static extern void mouse_event(uint f, int x, int y, uint d, UIntPtr e);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out R r);
  public struct P { public int X, Y; } public struct R { public int L, T, Ri, B; }
  static string Say(IntPtr h) { var c = new StringBuilder(200); GetClassName(h, c, 200); var t = new StringBuilder(200); GetWindowText(h, t, 200); R r; GetWindowRect(h, out r); return c + " '" + t + "' " + r.L + "," + r.T + " " + (r.Ri - r.L) + "x" + (r.B - r.T) + (IsWindowEnabled(h) ? "" : " LOCKED") + (GetWindow(h, 4) != IntPtr.Zero ? " owned" : ""); }
  static bool Ours(IntPtr h) { uint p; GetWindowThreadProcessId(h, out p); try { return System.Diagnostics.Process.GetProcessById((int)p).ProcessName.ToLower() == "electron"; } catch { return false; } }
  public static void List() { EnumWindows((h, l) => { R r; if (IsWindowVisible(h) && Ours(h) && GetWindowRect(h, out r) && r.Ri > r.L) Console.WriteLine("  window: " + Say(h)); return true; }, IntPtr.Zero); Console.WriteLine("  in front: " + Say(GetForegroundWindow())); }
  public static void At(int x, int y) { P p; p.X = x; p.Y = y; Console.WriteLine("  on top there: " + Say(GetAncestor(WindowFromPoint(p), 2))); }
  public static void Click(int x, int y) { At(x, y); SetCursorPos(x, y); System.Threading.Thread.Sleep(150); mouse_event(2, 0, 0, 0, UIntPtr.Zero); System.Threading.Thread.Sleep(60); mouse_event(4, 0, 0, 0, UIntPtr.Zero); }
  public static void Shut() { EnumWindows((h, l) => { if (IsWindowVisible(h) && Ours(h) && GetWindow(h, 4) != IntPtr.Zero) { var c = new StringBuilder(200); GetClassName(h, c, 200); if (c.ToString() == "#32770") { Console.WriteLine("  shutting " + Say(h)); PostMessage(h, 0x10, IntPtr.Zero, IntPtr.Zero); } } return true; }, IntPtr.Zero); }
}
'@
[W]::SetProcessDPIAware() | Out-Null
if ($do -eq 'list') { [W]::List() }
if ($do -eq 'click') { [W]::Click($x, $y) }
if ($do -eq 'shut') { [W]::Shut() }
