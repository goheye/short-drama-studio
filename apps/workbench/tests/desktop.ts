import { _electron } from 'playwright-core'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { word } from './fixture.ts'
import { readFileSync, writeFileSync } from 'node:fs'
const data = mkdtempSync(join(tmpdir(), 'desktop-smoke-'))
writeFileSync(join(data, 'disable-update-check'), '1')
const started = Date.now()
const packaged = process.env.DESKTOP_BINARY
const app = await _electron.launch({
  executablePath: packaged || process.env.ELECTRON_TEST_BINARY,
  args: ['--user-data-dir=' + data, ...(packaged ? [] : ['.'])],
  timeout: 20000,
  env: {
    ...process.env,
    WORKBENCH_CLOUD: 'http://127.0.0.1:1',
    WORKBENCH_UPDATES: 'https://ignored.example.org/updates/desktop/',
  },
})
try {
  const page = await app.firstWindow({ timeout: 15000 })
  page.setDefaultTimeout(10000)
  page.on('console', (m) => {
    if (m.type() === 'error') console.error(m.text())
  })

  await page.getByText('选择 Word 原稿', { exact: true }).first().waitFor()
  console.log('启动到可操作', Date.now() - started, 'ms', page.url())
  assert.equal(page.url(), 'workbench://local/')
  const updates = await page.evaluate(async () => (await (await fetch('/api/updates')).json()).active)
  assert.equal(
    updates,
    !!packaged &&
      ['win32', 'darwin'].includes(process.platform) &&
      !!JSON.parse(readFileSync('out/main/updates.json', 'utf8')),
  )
  assert.equal(await page.evaluate(() => typeof (globalThis as any).require), 'undefined')
  assert.equal(await page.evaluate(() => typeof (globalThis as any).workbench?.onProject), 'function')
  const roles = await app.evaluate(({ Menu }) =>
    Menu.getApplicationMenu()?.items.flatMap((m) => m.submenu?.items.map((i) => i.role?.toLowerCase()) ?? []),
  )
  assert(roles && roles.includes('resetzoom'))
  assert(!roles.some((r) => r?.includes('reload')))
  await page
    .locator('input[accept=".docx"]')
    .first()
    .setInputFiles({
      name: '试用.docx',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      buffer: await word(3),
    })
  await page.getByRole('button', { name: '导入原稿' }).click()
  await page.getByText('开始原剧理解', { exact: true }).first().waitFor()
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close())
  assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isVisible()), false)
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].show())
  await page.reload()
  await page.getByText('开始原剧理解', { exact: true }).first().waitFor()
  console.log('隔离、导入、关窗和恢复通过')
} finally {
  await app.close()
  rmSync(data, { recursive: true, force: true, maxRetries: 5 })
}
