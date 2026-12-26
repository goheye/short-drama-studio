# Run in the same isolated Windows job as windows-start.ps1.
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $folder -ne (Join-Path $env:RUNNER_TEMP '编剧桌面测试')) {
    throw '仅可在临时 Runner 检查安装向导'
}
Add-Type -TypeDefinition @"
using System;
using System.Text;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public static class Wizard {
    delegate bool Callback(IntPtr hwnd, IntPtr data);
    [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr parent, Callback callback, IntPtr data);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern IntPtr SendMessage(IntPtr hwnd, int msg, int size, StringBuilder text);
    [DllImport("user32.dll")] static extern IntPtr GetDlgItem(IntPtr parent, int id);
    [DllImport("user32.dll")] static extern bool PostMessage(IntPtr hwnd, int msg, IntPtr w, IntPtr l);
    public static string Read(IntPtr parent) {
        var labels = new List<string>();
        EnumChildWindows(parent, (h,d) => {
            if (IsWindowVisible(h)) {
                var t = new StringBuilder(512);
                SendMessage(h, 13, t.Capacity, t);
                labels.Add(t.ToString());
            }
            return true;
        }, IntPtr.Zero);
        return string.Join(" ", labels);
    }
    [DllImport("user32.dll")] public static extern IntPtr GetLastActivePopup(IntPtr parent);
    public static void Next(IntPtr parent) {
        if (!PostMessage(parent, 0x111, (IntPtr)1, GetDlgItem(parent, 1))) throw new Exception("button");
    }
}
"@
# Inspect the persisted link through Explorer. WScript.CreateShortcut creates an
# empty object for missing files and may return an empty target for Unicode paths.
function Get-InstalledLinkTarget([string]$Path) {
    $parent = Split-Path -LiteralPath $Path
    if (!(Test-Path -LiteralPath $Path -PathType Leaf)) {
        $names = @(Get-ChildItem -LiteralPath $parent -Filter '*.lnk' -Name)
        throw "缺少快捷方式 $Path，实际入口 $names"
    }
    $entry = (New-Object -ComObject Shell.Application).Namespace($parent).ParseName([IO.Path]::GetFileName($Path))
    if (!$entry.IsLink) { throw "无效快捷方式 $Path" }
    return $entry.GetLink.Path
}
function Wait-WizardPage($Process, $Text, $Seconds = 60) {
    $deadline = (Get-Date).AddSeconds($Seconds)
    do {
        Start-Sleep -Milliseconds 400
        $Process.Refresh()
        if ($Process.HasExited) { throw "安装器提前退出 $($Process.ExitCode)" }
        $handle = $Process.MainWindowHandle
        if ($handle -eq 0) { continue }
        $popup = [Wizard]::GetLastActivePopup($handle)
        if ($popup -and $popup -ne $handle) { throw "意外弹窗 $([Wizard]::Read($popup))" }
        $labels = [Wizard]::Read($handle)
        if ($labels.Contains($Text)) {
            Write-Host "已显示 $Text"
            return $labels
        }
    } until ((Get-Date) -gt $deadline)
    throw "未显示 $Text，当前界面 $labels"
}
# Silent updates have no page callbacks. A fresh install must refuse occupied locations.
$occupied = New-Item -ItemType Directory (Join-Path $env:RUNNER_TEMP "occupied-$([guid]::NewGuid())")
$marker = Join-Path $occupied.FullName 'keep.txt'
Set-Content $marker 'keep'
$refused = Start-Process $installer -ArgumentList "/S /D=$($occupied.FullName)" -PassThru
if (!$refused.WaitForExit(60000) -or $refused.ExitCode -ne 3 -or (Get-Content $marker) -ne 'keep') {
    throw '静默安装未保护已有文件'
}
$legacy = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\{B4B3E9C0-5F8B-4BD9-9EF5-2BBE5F7F8C2D}_is1'
if (Test-Path $legacy) { throw '需要空白测试用户' }
New-Item $legacy -Force | Out-Null
try {
    Set-ItemProperty $legacy DisplayVersion '0.3.2'
    $timer = [Diagnostics.Stopwatch]::StartNew()
    $setup = Start-Process $installer -ArgumentList "/D=$folder" -PassThru
    $welcome = Wait-WizardPage $setup '欢迎安装'
    if (!$welcome.Contains('项目库位置') -or !$welcome.Contains('创建桌面快捷方式') -or !$welcome.Contains('恢复默认位置') -or !$welcome.Contains('更改位置') -or !$welcome.Contains($folder) -or !$welcome.Contains('旧网页版 0.3.2')) {
        throw "安装位置或旧版提示不符 $welcome"
    }
    [Wizard]::Next($setup.MainWindowHandle)
    $null = Wait-WizardPage $setup '立即打开工作台' 180
    # Leave the launch checkbox at its default. Only the installer may start the app.
    $finish = Get-Date
    [Wizard]::Next($setup.MainWindowHandle)
    if (!$setup.WaitForExit(30000) -or $setup.ExitCode -ne 0) { throw '安装失败' }
    $timer.Stop()
    Write-Host "交互首装毫秒" $timer.ElapsedMilliseconds
    & "$PSScriptRoot/windows-start.ps1" -Stage '首装默认打开' -Since $finish
    $link = Join-Path ([Environment]::GetFolderPath('Desktop')) '出海改编工作台（桌面版）.lnk'
    $target = Get-InstalledLinkTarget $link
    if ($target -ne (Join-Path $folder 'ScriptAdapt.exe')) { throw "桌面入口异常 $target" }
    $again = Start-Process $installer -PassThru
    $page = Wait-WizardPage $again '已安装相同版本'
    foreach ($label in '打开已安装','修复安装','卸载桌面版',$folder) {
        if (!$page.Contains($label)) { throw "缺少 $label，实际 $page" }
    }
    $open = Get-Date
    [Wizard]::Next($again.MainWindowHandle)
    if (!$again.WaitForExit(20000)) { throw '再次打开安装器未直接进入工作台' }
    & "$PSScriptRoot/windows-start.ps1" -Stage '同版打开' -Since $open
} finally {
    Remove-Item $legacy
}
