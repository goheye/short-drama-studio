import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

let cachedDsh: string | undefined

function usable(path: string) {
  return existsSync(path) ? path : undefined
}

function fromPath() {
  try {
    const output = execFileSync(process.platform === 'win32' ? 'where.exe' : 'which', ['dsh'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 1500,
    })
    return output
      .split(/\r?\n/)
      .map((line) => line.trim())
      .map(usable)
      .find(Boolean)
  } catch {
    return undefined
  }
}

function fromWindowsShortcuts() {
  if (process.platform !== 'win32') return undefined
  const script = `
    [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
    $roots = @(
      "$env:APPDATA\\Microsoft\\Windows\\Start Menu\\Programs",
      "$env:ProgramData\\Microsoft\\Windows\\Start Menu\\Programs",
      "$env:USERPROFILE\\Desktop"
    )
    $shell = New-Object -ComObject WScript.Shell
    Get-ChildItem $roots -Filter *.lnk -Recurse -ErrorAction SilentlyContinue |
      Where-Object { $_.Name -match 'DeepSeek|DSH|Harness' } |
      ForEach-Object { $shell.CreateShortcut($_.FullName).TargetPath }
  `
  try {
    const output = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 3000,
    })
    for (const target of output
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)) {
      const root = dirname(target)
      const candidate = join(root, 'resources', 'runtime', 'cli', 'bin', 'dsh.cmd')
      const found = usable(candidate)
      if (found) return found
    }
  } catch {
    return undefined
  }
}

function fromKnownLocations() {
  if (process.platform !== 'win32') return undefined
  const homes = [process.env.LOCALAPPDATA, process.env.ProgramFiles, process.env['ProgramFiles(x86)']].filter(
    (value): value is string => !!value,
  )
  for (const home of homes) {
    const found = usable(join(home, 'DeepSeek Harness', 'resources', 'runtime', 'cli', 'bin', 'dsh.cmd'))
    if (found) return found
  }
  return undefined
}

export function resolveDshCommand() {
  if (cachedDsh) return cachedDsh
  cachedDsh =
    process.env.WORKBENCH_DSH ||
    fromPath() ||
    fromWindowsShortcuts() ||
    fromKnownLocations() ||
    (existsSync(join(homedir(), 'Documents/Dev/learn/deepseek-harness/apps/cli/lib/bin.js'))
      ? join(homedir(), 'Documents/Dev/learn/deepseek-harness/apps/cli/lib/bin.js')
      : 'dsh')
  return cachedDsh
}

export function resetAgentDiscovery() {
  cachedDsh = undefined
}
