// Only an isolated runner installation is altered. The candidate artifact stays byte-for-byte intact.
import { createServer } from 'node:http'
import { once } from 'node:events'
import { generateKeyPairSync } from 'node:crypto'
import { join, dirname, resolve } from 'node:path'
import { readFileSync, writeFileSync, mkdtempSync, renameSync, existsSync } from 'node:fs'
import { setTimeout as wait } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { createPackage, extractAll } from '@electron/asar'
import { _electron } from 'playwright-core'
import { describe, signedFeed, digest } from '../../../scripts/desktop-release.mjs'
import { word } from './fixture.ts'

const binary = process.env.DESKTOP_BINARY
assert(process.platform === 'win32' && process.env.GITHUB_ACTIONS === 'true' && process.env.RUNNER_TEMP)
assert.equal(resolve(binary), join(process.env.RUNNER_TEMP, '编剧桌面测试', 'ScriptAdapt.exe'))
const folder = mkdtempSync(join(process.env.RUNNER_TEMP, 'update-fixture-'))
const archive = join(dirname(binary), 'resources', 'app.asar')
const original = digest(readFileSync(archive))
const installer = readFileSync('dist/ScriptAdapt-Setup.exe')
const { publicKey, privateKey } = generateKeyPairSync('ed25519')
const item = describe(
  'windows-x64',
  JSON.parse(readFileSync('package.json')).version,
  ['内测升级验证'],
  installer,
)
const { envelope, metadata } = signedFeed(item, privateKey, publicKey)
let hits = 0
const server = createServer((req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname
  console.log('更新演练请求', path)
  const base = '/windows-x64/'
  if (path === base + 'latest.json') return res.end(envelope)
  if (path === base + item.version + '/latest.yml') return res.end(metadata)
  if (path === base + item.version + '/ScriptAdapt-Setup.exe') {
    hits++
    res.setHeader('content-length', installer.length)
    return res.end(installer)
  }
  res.writeHead(404).end()
}).listen(0, '127.0.0.1')
await once(server, 'listening')
let app
try {
  const unpacked = join(folder, 'app')
  renameSync(archive, join(folder, 'original.asar'))
  extractAll(join(folder, 'original.asar'), unpacked)
  const pkg = join(unpacked, 'package.json')
  writeFileSync(pkg, JSON.stringify({ ...JSON.parse(readFileSync(pkg)), version: '0.0.0-beta.1' }))
  const main = join(unpacked, 'out/main/index.js')
  const old = readFileSync('server/release.pub', 'utf8').split(/\r?\n/)[1]
  const code = readFileSync(main, 'utf8')
  const config = join(unpacked, 'out/main/updates.json')
  assert.equal(readFileSync(config, 'utf8'), readFileSync('out/main/updates.json', 'utf8'))
  writeFileSync(config, JSON.stringify('http://127.0.0.1:' + server.address().port + '/'))
  assert(code.includes(old))
  writeFileSync(main, code.replace(old, publicKey.export({ type: 'spki', format: 'pem' }).split('\n')[1]))
  await createPackage(unpacked, archive)
  app = await _electron.launch({ executablePath: binary, timeout: 30000 })
  const page = await app.firstWindow()
  const root = await app.evaluate(({ app }) => app.getPath('userData'))
  await page
    .locator('input[accept=".docx"]')
    .first()
    .setInputFiles({
      name: '升级保留.docx',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      buffer: word(3),
    })
  await page.getByRole('button', { name: '导入原稿' }).click()
  await page.getByText('开始原剧理解', { exact: true }).first().waitFor()
  const id = await page.evaluate(async () => (await (await fetch('/api/projects')).json())[0].id)
  const project = join(root, 'library', id)
  assert(existsSync(project))
  const menu = page.getByRole('button', { name: '打开项目侧栏' })
  if (await menu.isVisible()) await menu.click()
  await page.evaluate(async () => {
    await fetch('/api/updates', { method: 'POST', body: JSON.stringify({ action: 'check' }) })
  })
  const status = await page.evaluate(async () => (await fetch('/api/updates')).json())
  console.log(
    '更新检查',
    await page.evaluate(() => innerWidth),
    status.version,
    status.release?.version,
    status.error,
  )
  assert.equal(status.release?.version, item.version, status.error || '未检测到候选')
  await page.getByRole('button', { name: '查看更新' }).click({ timeout: 60000 })
  await page.getByText('内测升级验证').waitFor()
  assert.equal(hits, 0)
  // Prevent the restarted candidate from checking the public feed.
  writeFileSync(join(root, 'disable-update-check'), '1')
  const log = join(root, 'library/logs/events.jsonl')
  const starts = () =>
    readFileSync(log, 'utf8')
      .split('\n')
      .filter((l) => l.includes('"event":"start"')).length
  const before = starts()
  const closed = app.waitForEvent('close', { timeout: 90000 })
  await page.getByRole('button', { name: '立即更新' }).click()
  await closed
  app = null
  assert(hits > 0)
  for (let i = 0; i < 180 && starts() === before; i++) await wait(1000)
  assert(starts() > before, '更新后未重启')
  assert.equal(digest(readFileSync(archive)), original)
  assert(existsSync(project))
  assert.equal(digest(readFileSync('dist/ScriptAdapt-Setup.exe')), item.sha256)
  console.log('临时签名、检查、点击下载、安装、重启、恢复候选原件、保留项目通过', item.version)
} finally {
  server.close()
  if (app) await app.close()
}
