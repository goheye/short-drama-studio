import { handoff } from './install.ts'
import { app } from 'electron'
import updater from 'electron-updater'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { verifyRelease, newer, updateAction, validatePackage } from './manifest.ts'
import type { UpdateState } from '../shared/contracts/updates.ts'
import key from '../server/release.pub?raw'
export function createUpdates(root: string, blocked: () => string, quit: () => Promise<void>) {
  const { autoUpdater: u } = updater
  const platform =
    process.platform === 'win32' && process.arch === 'x64'
      ? 'windows-x64'
      : process.platform === 'darwin' && process.arch === 'arm64'
        ? 'mac-arm64'
        : ''
  const base: string = JSON.parse(readFileSync(join(import.meta.dirname, 'updates.json'), 'utf8'))
  const url = base + platform + '/'
  const file = join(root, 'disable-update-check')
  const state: UpdateState = {
    version: app.getVersion(),
    active: app.isPackaged && !!base && !!platform,
    auto: !existsSync(file),
    checking: false,
    received: 0,
    error: '',
    phase: 'idle',
    blocked: '',
  }
  // A single signed feed controls opt-in beta, RC and stable builds. Setting
  // channel also enables downgrades in electron-updater, so override it last.
  u.channel = 'latest'
  u.allowPrerelease = true
  u.allowDowngrade = false
  u.disableWebInstaller = true
  u.autoDownload = false
  u.autoInstallOnAppQuit = false
  u.disableDifferentialDownload = true
  u.on('error', () => {
    state.error = '更新失败，请稍后重试。'
  })
  u.on('download-progress', (p) => (state.received = p.transferred))
  let timer: NodeJS.Timeout
  async function check() {
    if (state.checking || state.phase !== 'idle') return
    state.checking = true
    state.error = ''
    state.release = undefined
    try {
      const r = await fetch(url + 'latest.json', { redirect: 'error', signal: AbortSignal.timeout(15000) })
      if (r.status === 404) {
        state.checked = Date.now()
        return
      }
      if (!r.ok) throw Error()
      const item = verifyRelease(await r.text(), key)
      if (item.platform !== platform) throw Error()
      if (newer(item.version, state.version)) {
        u.setFeedURL({ provider: 'generic', url: url + item.version + '/' })
        const info = await u.checkForUpdates()
        if (!info?.isUpdateAvailable) throw Error()
        validatePackage(item, info.updateInfo)
        state.release = item
      }
      state.checked = Date.now()
    } catch {
      state.error = '无法验证更新，请稍后重试。'
    } finally {
      state.checking = false
    }
  }
  async function apply() {
    if (blocked()) return
    state.phase = 'installing'
    await quit()
    state.phase = 'ready'
  }
  async function download() {
    state.phase = 'downloading'
    state.received = 0
    try {
      await u.downloadUpdate()
      state.phase = 'ready'
      await apply()
    } catch {
      state.phase = 'idle'
      state.error = '下载或校验失败，请重新检查更新。'
      state.release = undefined
    }
  }
  const status = () => ({ ...state, blocked: blocked() })
  return {
    status,
    get downloading() {
      return state.phase === 'downloading'
    },
    start() {
      if (state.active && !process.env.CI) {
        const run = () => {
          if (state.auto) void check()
        }
        run()
        timer = setInterval(run, 21600000)
      }
    },
    stop() {
      clearInterval(timer)
    },
    install(fail: () => void) {
      handoff(u, fail)
    },
    async action(body: unknown) {
      const c = updateAction.parse(body)
      if (!state.active) throw Error()
      if (c.action === 'auto') {
        if (c.enabled) rmSync(file, { force: true })
        else writeFileSync(file, '1')
        state.auto = c.enabled
      } else if (c.action === 'check') await check()
      else if (state.release?.version === c.version && !state.checking) {
        if (state.phase === 'ready') void apply()
        else if (state.phase === 'idle') void download()
      }
      return status()
    },
  }
}
