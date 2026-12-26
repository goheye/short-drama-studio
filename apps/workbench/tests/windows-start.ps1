# Only inspect and stop this ephemeral runner's dedicated installation.
param(
    [Parameter(Mandatory)][string]$Stage,
    [Parameter(Mandatory)][datetime]$Since
)
$ErrorActionPreference = 'Stop'
$folder = Join-Path $env:RUNNER_TEMP '编剧桌面测试'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:DESKTOP_BINARY -ne (Join-Path $folder 'ScriptAdapt.exe')) {
    throw '仅可在隔离的 Windows Runner 中执行'
}

# Do not launch the app here. The installer must do that by itself.
Write-Host "[$Stage] 等待安装器启动工作台"
$deadline = (Get-Date).AddSeconds(45)
do {
    Start-Sleep -Milliseconds 500
    $window = @(Get-Process ScriptAdapt -ErrorAction SilentlyContinue |
        Where-Object { $_.Path -eq $env:DESKTOP_BINARY -and $_.MainWindowHandle -ne 0 })
} until ($window.Count -gt 0 -or (Get-Date) -gt $deadline)
if ($window.Count -ne 1) { throw "[$Stage] 可见工作台窗口数 $($window.Count)，预期 1" }
$main = $window[0]
if ($main.StartTime -lt $Since) { throw "[$Stage] 工作台在点击前已经运行" }

$workerPath = Join-Path $folder 'resources\service\node.exe'
# CREATE_NO_WINDOW can still allocate a conhost. Inspect the attached window
# from a separate process so the CI shell keeps its own console and streams.
$probe = @'
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class Probe {
    [DllImport("kernel32.dll")] public static extern bool FreeConsole();
    [DllImport("kernel32.dll", SetLastError=true)] public static extern bool AttachConsole(uint pid);
    [DllImport("kernel32.dll")] public static extern IntPtr GetConsoleWindow();
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hwnd);
}
"@
[void][Probe]::FreeConsole()
if (![Probe]::AttachConsole(TARGET_ID)) {
    if ([Runtime.InteropServices.Marshal]::GetLastWin32Error() -eq 6) { exit 0 }
    exit 2
}
$visible = [Probe]::IsWindowVisible([Probe]::GetConsoleWindow())
[void][Probe]::FreeConsole()
if ($visible) { exit 1 }
exit 0
'@
function Test-VisibleConsole([int]$TargetId) {
    $code = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($probe.Replace('TARGET_ID', "$TargetId")))
    $test = Start-Process pwsh -ArgumentList "-NoProfile -NonInteractive -EncodedCommand $code" -WindowStyle Hidden -PassThru
    if (!$test.WaitForExit(30000) -or $test.ExitCode -notin 0,1) { throw "[$Stage] 无法读取控制台状态" }
    return $test.ExitCode -eq 1
}
$worker = $null
try {
    $workers = @(Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
        Where-Object { $_.ExecutablePath -eq $workerPath -and $_.ParentProcessId -eq $main.Id })
    if ($workers.Count -ne 1) { throw "[$Stage] 未找到唯一的工作台后台进程" }
    $worker = Get-Process -Id $workers[0].ProcessId
    $control = Start-Process $workerPath -ArgumentList '-e "setInterval(()=>{},1000)"' -WindowStyle Normal -PassThru
    try {
        if (!(Test-VisibleConsole $control.Id)) { throw "[$Stage] 对照组的可见控制台未被识别" }
    } finally {
        if (!$control.HasExited) { $control.Kill() }
    }
    if (Test-VisibleConsole $worker.Id) { throw "[$Stage] 后台服务弹出了控制台窗口" }
    if (Get-Process WindowsTerminal -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 -and $_.StartTime -ge $main.StartTime }) {
        throw "[$Stage] 工作台启动后出现 Windows Terminal 窗口"
    }
    $main.Refresh()
    if ($main.HasExited -or $main.MainWindowHandle -eq 0 -or $worker.HasExited) { throw "[$Stage] 窗口或服务提前退出" }
    Write-Host "[$Stage] 主窗口 PID $($main.Id)，随包服务 PID $($worker.Id)，控制台对照通过，服务无可见终端"
} finally {
    # Stop only this launch's process tree. Block the next launch on any leftover.
    if (!$main.HasExited) { $main.Kill($true) }
    $deadline = (Get-Date).AddSeconds(15)
    do {
        Start-Sleep -Milliseconds 250
        $remaining = @(Get-Process ScriptAdapt,node -ErrorAction SilentlyContinue |
            Where-Object { $_.Path -in $env:DESKTOP_BINARY,$workerPath })
        $exited = $main.HasExited -and (!$worker -or $worker.HasExited) -and !$remaining.Count
    } until ($exited -or (Get-Date) -gt $deadline)
    if (!$exited) { throw "[$Stage] 测试进程未退出 PID $($remaining.Id)" }
    Write-Host "[$Stage] 测试窗口与后台服务已退出"
}
