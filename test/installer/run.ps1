# Installs the app again and again and writes down everything about each try. A test only.
#   fresh                first install on this machine
#   after-uninstall      silent install, silent uninstall, wait until it is really gone
#   after-uninstall-as-update  the same with --updated: is it the word or the empty machine that matters?
#   over-closed          /S --updated over the closed app (what an update taken at quit really meets)
#   over-running         /S --updated over the open app (an update taken as the app quits)
#   over-running-button  --updated --force-run over the open app (an update taken with the button)
# With -Old, the first copy in every over-* try is made by that installer (today's), and -Setup goes over it.
#   self-update-quit, self-update-button   today's app fetches and installs it all by itself
param([string]$Kind = 'fresh', [int]$Times = 1, [string]$Dir = 'out', [string]$Old = '', [string]$Version = '')
$ErrorActionPreference = 'Continue'
$logs = Join-Path $PWD 'installer-logs'
New-Item -ItemType Directory -Force $logs | Out-Null
$newSetup = Get-ChildItem "$Dir\*-Setup.exe" | Select-Object -First 1; $setup = $newSetup
$oldSetup = if ($Old) { Get-ChildItem "$Old\*-Setup.exe" | Select-Object -First 1 }
$programs = "$env:LOCALAPPDATA\Programs"
$uninstallKeys = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall'
$newAsar = (Get-FileHash "$Dir\win-unpacked\resources\app.asar").Hash; $goodAsar = $newAsar
$oldAsar = if ($Old) { (Get-FileHash "$Old\win-unpacked\resources\app.asar").Hash }
$script:rows = @()

function Exe { Get-ChildItem $programs -Recurse -Filter 'Eskew Phone.exe' -ErrorAction SilentlyContinue | Select-Object -First 1 }
function Entry { Get-ChildItem $uninstallKeys -ErrorAction SilentlyContinue | Where-Object { "$($_.GetValue('DisplayName'))" -like 'Eskew Phone*' } }
function Apps { @(Get-Process 'Eskew Phone' -ErrorAction SilentlyContinue) }
function Leftover { @(Get-CimInstance Win32_Process | Where-Object { $_.Name -match '^(Un_|Au_|Un\.exe|old-uninstaller|Uninstall Eskew|Eskew-Phone)' -or $_.ExecutablePath -match '~nsu|\\ns[a-z0-9]+\.tmp\\' } | ForEach-Object { "$($_.Name)#$($_.ProcessId)" }) }
function StopApp { Apps | Stop-Process -Force -ErrorAction SilentlyContinue; Start-Sleep 2 }

function Install([string]$how, [string[]]$with, [int]$try, [int]$again) {
  $marker = $null
  $old = Exe
  if ($old) { $marker = Join-Path $old.DirectoryName 'old-copy.txt'; Set-Content $marker 'old' }
  $file = Get-Item $setup.FullName
  $before = [ordered]@{ apps = (Apps).Count; leftover = (Leftover) -join ' '; hash = (Get-FileHash $file.FullName).Hash; size = $file.Length }
  $t0 = Get-Date; $code = 'none'; $err = ''; $timedOut = $false
  try {
    if ($how -eq 'over-running-button') { # the app it opens is its child: waiting for all of them would never end
      $p = Start-Process $file.FullName -ArgumentList $with -PassThru; $null = $p.Handle
      if (-not $p.WaitForExit(120000)) { $timedOut = $true; $titles = (Get-Process | Where-Object MainWindowTitle | ForEach-Object { "$($_.ProcessName): $($_.MainWindowTitle)" }) -join ' | '; $err = "still there after 120 s; windows: $titles"; $p.Kill($true) } else { $code = $p.ExitCode }
    } else {
      $p = Start-Process $file.FullName -ArgumentList $with -PassThru -Wait
      $code = $p.ExitCode
    }
  } catch { $err = "$_" }
  $secs = [math]::Round(((Get-Date) - $t0).TotalSeconds, 2)
  $exe = Exe
  $atOnce = [bool]$exe
  Start-Sleep 5
  $exe = Exe
  $asar = if ($exe) { Join-Path $exe.DirectoryName 'resources\app.asar' }
  $whole = [bool]($asar -and (Test-Path $asar) -and (Get-FileHash $asar).Hash -eq $goodAsar)
  $replaced = -not ($marker -and (Test-Path $marker))
  $good = $atOnce -and $whole -and $replaced -and "$code" -eq '0'
  $after = Get-Item $setup.FullName -ErrorAction SilentlyContinue
  $row = [ordered]@{
    kind = $how; try = $try; again = $again; good = $good; code = "$code"; codeHex = $(if ($code -is [int]) { '0x{0:X8}' -f $code }); seconds = $secs
    exeAtOnce = $atOnce; exeAfter5s = [bool]$exe; allFiles = $whole; oldCopyGone = $replaced; inWindowsList = [bool](Entry)
    size = $before.size; sha256 = $before.hash; setupUnchanged = [bool]($after -and (Get-FileHash $after.FullName).Hash -eq $before.hash)
    appsBefore = $before.apps; appsAfter = (Apps).Count; leftoverBefore = $before.leftover; leftoverAfter = (Leftover) -join ' '
    error = $err; at = $t0.ToString('o')
  }
  $script:rows += [pscustomobject]$row
  Write-Host ("{0,-20} {1,3}.{2} {3} code={4} {5,6}s exe={6}/{7} files={8} replaced={9} apps={10}->{11} left=[{12}]->[{13}] {14}" -f $how, $try, $again, $(if ($good) { 'ok ' } else { 'BAD' }), $code, $secs, $atOnce, [bool]$exe, $whole, $replaced, $row.appsBefore, $row.appsAfter, $row.leftoverBefore, $row.leftoverAfter, $err)
  # The first good one and every bad one: what Windows wrote down about that minute.
  if (-not $good -or -not (Test-Path "$logs\good-$how")) { $name = if ($good) { "good-$how" } else { "BAD-$how-$try-$again" }; Evidence $name $t0 $secs; if (-not $good) { Crash $name } }
  $script:rows | ConvertTo-Json -Depth 4 -AsArray | Set-Content "$logs\rows.json"
  return $good
}

# Full pictures of a crash stay on this machine; only what the debugger reads out of them is kept.
$dumps = Join-Path $env:RUNNER_TEMP 'crashes'
New-Item -ItemType Directory -Force $dumps | Out-Null
reg add 'HKLM\SOFTWARE\Microsoft\Windows\Windows Error Reporting\LocalDumps' /v DumpFolder /t REG_EXPAND_SZ /d $dumps /f | Out-Null
reg add 'HKLM\SOFTWARE\Microsoft\Windows\Windows Error Reporting\LocalDumps' /v DumpType /t REG_DWORD /d 2 /f | Out-Null
$cdb = 'C:\Program Files (x86)\Windows Kits\10\Debuggers\x86\cdb.exe'
Write-Host "debugger there: $(Test-Path $cdb)"
function Crash([string]$name) {
  $d = Get-ChildItem $dumps -Filter '*Setup*.dmp' | Sort-Object LastWriteTime | Select-Object -Last 1
  if (-not $d -or -not (Test-Path $cdb)) { return }
  & $cdb -z $d.FullName -c '.ecxr; r; kb 20; !address @ecx+@edx; !address @edx; ? @ecx+@edx; ? @edi; ? @esi; db @ecx+@edx-0x40 L40; dpu @esp L120; lm; q' 2>&1 | Set-Content "$logs\$name\crash.txt"
  Remove-Item $d.FullName -ErrorAction SilentlyContinue
}

function Evidence([string]$name, [datetime]$t0, [double]$secs) {
  $d = New-Item -ItemType Directory -Force "$logs\$name"
  $from = $t0.AddSeconds(-60); $to = $t0.AddSeconds($secs + 30)
  foreach ($log in 'Application', 'System', 'Microsoft-Windows-Windows Defender/Operational', 'Microsoft-Windows-CodeIntegrity/Operational', 'Microsoft-Windows-AppLocker/EXE and DLL') {
    try { $e = Get-WinEvent -FilterHashtable @{ LogName = $log; StartTime = $from; EndTime = $to } -ErrorAction Stop | Select-Object TimeCreated, Id, ProviderName, LevelDisplayName, Message | Sort-Object TimeCreated | Format-List | Out-String -Width 400 } catch { $e = "$_" }
    Set-Content "$d\$($log -replace '[\\/ ]', '-').txt" $e
  }
  # Every program started or ended meanwhile, with its exit code.
  try {
    Get-WinEvent -FilterHashtable @{ LogName = 'Security'; Id = 4688, 4689; StartTime = $t0.AddSeconds(-20); EndTime = $t0.AddSeconds($secs + 3) } -ErrorAction Stop | Sort-Object RecordId | ForEach-Object {
      $x = @{}; ([xml]$_.ToXml()).Event.EventData.Data | ForEach-Object { $x[$_.Name] = $_.'#text' }
      if ($_.Id -eq 4688) { "{0:HH:mm:ss.fff} START {1} from {2} {3} :: {4}" -f $_.TimeCreated, $x.NewProcessId, $x.ProcessId, $x.NewProcessName, $x.CommandLine } else { "{0:HH:mm:ss.fff} END   {1} {2} code {3}" -f $_.TimeCreated, $x.ProcessId, $x.ProcessName, $x.Status }
    } | Set-Content "$d\programs.txt"
  } catch { Set-Content "$d\programs.txt" "$_" }
  "threats:", (Get-MpThreatDetection -ErrorAction SilentlyContinue | Out-String), "status:", (Get-MpComputerStatus -ErrorAction SilentlyContinue | Select-Object AMRunningMode, RealTimeProtectionEnabled, BehaviorMonitorEnabled, IoavProtectionEnabled, OnAccessProtectionEnabled | Out-String), "left out of its checks:", ((Get-MpPreference -ErrorAction SilentlyContinue).ExclusionPath -join ' ') | Set-Content "$d\defender.txt"
  "TEMP: $env:TEMP", (Get-PSDrive C, D -ErrorAction SilentlyContinue | Out-String), "free memory: $((Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory) KB", (Get-ChildItem $env:TEMP -ErrorAction SilentlyContinue | Sort-Object LastWriteTime | Select-Object -Last 30 LastWriteTime, Length, Name | Out-String), "Programs:", (Get-ChildItem $programs -Recurse -Depth 1 -ErrorAction SilentlyContinue | Select-Object LastWriteTime, Length, FullName | Out-String -Width 200), "running:", (Get-Process | Select-Object Id, ProcessName, StartTime | Out-String) | Set-Content "$d\machine.txt"
}

function Uninstall {
  StopApp
  $exe = Exe
  if (-not $exe) { return 'nothing to take off' }
  $un = Get-ChildItem $exe.DirectoryName -Filter 'Uninstall*.exe' | Select-Object -First 1
  if (-not $un) { return 'no uninstaller' }
  $p = Start-Process $un.FullName -ArgumentList '/S' -PassThru -Wait
  for ($i = 0; $i -lt 120; $i++) { if (-not (Test-Path $exe.DirectoryName) -and -not (Entry) -and (Leftover).Count -eq 0) { return "gone, code $($p.ExitCode)" }; Start-Sleep -Milliseconds 500 }
  return "NOT GONE after 60 s, code $($p.ExitCode), left $((Leftover) -join ' ')"
}

# Today's installer makes the first copy, as on a staffer's machine. It is the one that can crash: try again.
function OldCopy([int]$n) {
  Write-Host "  uninstall: $(Uninstall)"
  $script:setup = $oldSetup; $script:goodAsar = $oldAsar
  for ($i = 0; $i -lt 6; $i++) { if (Install 'made-by-old' @('/S') $n $i) { break } }
  $script:setup = $newSetup; $script:goodAsar = $newAsar
}

function OpenApp {
  Start-Process (Exe).FullName
  for ($i = 0; $i -lt 40 -and (Apps).Count -lt 3; $i++) { Start-Sleep -Milliseconds 500 }
  Start-Sleep 3
  return (Apps).Count
}

Write-Host "$($setup.Name) $($setup.Length) bytes $((Get-FileHash $setup.FullName).Hash)"
if ($Kind -eq 'fresh') {
  $good = Install 'fresh' @('/S') 1 0
  # Does the very same file work the next time, with nothing else changed?
  for ($i = 1; -not $good -and $i -le 5; $i++) { $good = Install 'fresh' @('/S') 1 $i }
} else {
  # The real app is opened here, but it may not reach the real sites or look for a real update.
  $hosts = "$env:SystemRoot\System32\drivers\etc\hosts"; $hostsWas = Get-Content $hosts -Raw
  Add-Content $hosts "`r`n127.0.0.1 eskewphone.info`r`n127.0.0.1 www.eskewphone.info`r`n127.0.0.1 eskew-os.vercel.app`r`n127.0.0.1 github.com`r`n127.0.0.1 api.github.com"
  ipconfig /flushdns | Out-Null
  try {
    $null = Install 'first' @('/S') 0 0
    if (-not (Exe)) { $null = Install 'first' @('/S') 0 1 }
    for ($n = 1; $n -le $Times; $n++) {
      if ($Kind -like 'after-uninstall*') {
        Write-Host "  uninstall: $(Uninstall)"
        $null = Install $Kind $(if ($Kind -eq 'after-uninstall') { @('/S') } else { @('/S', '--updated') }) $n 0
      } elseif ($Kind -like 'self-update-*') {
        OldCopy $n
        Remove-Item -Recurse "$env:LOCALAPPDATA\*updater\pending" -ErrorAction SilentlyContinue
        $ErrorActionPreference = 'Continue'
        node --experimental-websocket "$PSScriptRoot\self-update.js" (Exe).FullName feed ($Kind -replace 'self-update-', '') $Version $logs
        $now = Exe; $asar = if ($now) { Join-Path $now.DirectoryName 'resources\app.asar' }
        Write-Host "  files are the new ones: $($asar -and (Get-FileHash $asar).Hash -eq $newAsar); entries in Windows' list: $(@(Entry).Count) $((Entry | ForEach-Object { $_.GetValue('DisplayVersion') + ' ' + $_.PSChildName }) -join ' | '); eskewphone link: $((Get-ItemProperty 'HKCU:\Software\Classes\eskewphone\shell\open\command' -ErrorAction SilentlyContinue).'(default)'); left: $((Leftover) -join ' ')"
      } else {
        if ($oldSetup) { OldCopy $n } elseif (-not (Exe)) { $null = Install 'mend' @('/S') $n 0 }
        if ($Kind -eq 'over-closed') { StopApp } else { Write-Host "  open: $(OpenApp) programs" }
        $null = Install $Kind $(if ($Kind -ne 'over-running-button') { @('/S', '--updated') } else { @('--updated', '--force-run') }) $n 0
      }
    }
  } finally { StopApp; Set-Content $hosts $hostsWas -NoNewline; ipconfig /flushdns | Out-Null }
}
if (-not (Exe)) { $null = Install 'last' @('/S') 0 0 }
Entry | ForEach-Object { $k = $_; "$($k.PSChildName)"; $k.GetValueNames() | Sort-Object | ForEach-Object { "  $_ = $($k.GetValue($_))" } } | Tee-Object "$logs\windows-list.txt"
Get-ChildItem "$env:APPDATA\Microsoft\Windows\Start Menu\Programs", ([Environment]::GetFolderPath('Desktop')) -Recurse -Filter 'Eskew*' | ForEach-Object { $_.FullName } | Tee-Object "$logs\shortcuts.txt"
Get-ChildItem (Exe).DirectoryName -Recurse -File | ForEach-Object { $_.FullName.Substring((Exe).DirectoryName.Length + 1) } | Sort-Object | Set-Content "$logs\installed-files.txt"
$script:rows | Group-Object kind | ForEach-Object { Write-Host "$($_.Name): $(@($_.Group | Where-Object { -not $_.good }).Count) bad of $($_.Count)" }
exit 0
