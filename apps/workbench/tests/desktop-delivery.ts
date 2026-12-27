import { bindLibrary } from '../desktop/locations.ts'
import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { mkdtempSync, cpSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron } from 'playwright-core'
import ExcelJS from 'exceljs'
import { setup } from './setup.ts'

test('独立桌面进程导出并保存 Excel，窗口恢复不重启业务', { timeout: 60000 }, async (t) => {
  const { root, id, run, act } = setup(t, 4)
  await run('understand')
  act('source', 'confirm')
  await run('design')
  act('plan', 'confirm')
  await run('write')
  const data = mkdtempSync(join(tmpdir(), 'desktop-delivery-'))
  t.after(() => rmSync(data, { recursive: true, force: true, maxRetries: 5 }))
  const library = mkdtempSync(join(tmpdir(), 'desktop-library-'))
  t.after(() => rmSync(library, { recursive: true, force: true, maxRetries: 5 }))
  cpSync(root, library, { recursive: true })
  bindLibrary(data, library)
  writeFileSync(join(data, 'disable-update-check'), '1')
  const packaged = process.env.DESKTOP_BINARY
  const app = await _electron.launch({
    executablePath: packaged || process.env.ELECTRON_TEST_BINARY,
    args: ['--user-data-dir=' + data, ...(packaged ? [] : ['.'])],
    timeout: 20000,
    env: { ...process.env, WORKBENCH_CLOUD: 'http://127.0.0.1:1' },
  })
  try {
    const page = await app.firstWindow({ timeout: 15000 })
    await page.waitForLoadState('domcontentloaded')
    page.setDefaultTimeout(10000)
    await page.evaluate((id) => {
      localStorage.setItem('last-workbench-project', id)
      localStorage.setItem(id, 'script')
    }, id)
    await page.reload()
    await page.locator('#script-1 .role').first().click()
    await page.locator('.referencePane h2').getByText('陈露').waitFor()
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(980, 680))
    await page.locator('.mobileMenu').waitFor()
    const drawer = page.getByRole('button', { name: '打开项目侧栏' })
    if (await drawer.isVisible()) await drawer.click()
    await page.getByRole('button', { name: '设置', exact: true }).click()
    await page.getByRole('button', { name: '存储与备份' }).click()
    await page.getByText(library, { exact: true }).waitFor()
    await page.getByRole('button', { name: '统计占用' }).click()
    await page.getByText(/1 个项目，共/).waitFor()
    await page.locator('dialog:has(.settingsShell) .close').click()
    if (await page.locator('.mobileDrawer[open]').count()) await page.keyboard.press('Escape')
    // Exercise the actual desktop title bar, including the Windows caption-button reservation.
    const nav = page.getByRole('navigation', { name: '工作阶段' })
    const baseline = await nav.boundingBox()
    assert(baseline)
    for (const name of ['原剧理解', '改编设计', '剧本', '交付', '改编设计']) {
      await nav.getByRole('button', { name: new RegExp(name) }).click()
      await nav.locator('[aria-current=page]').filter({ hasText: name }).waitFor()
      if (name === '剧本') await page.locator('#script-1').waitFor()
      assert.deepEqual(await nav.boundingBox(), baseline)
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      if (process.platform === 'win32') {
        assert(await page.locator('html').evaluate((el) => el.classList.contains('windows')))
        assert(
          await page
            .locator('.workBar header button')
            .evaluateAll((nodes) => nodes.every((e) => e.getBoundingClientRect().right < innerWidth - 135)),
        )
      }
    }
    const result = await page.evaluate(async (id) => {
      const url = '/api/projects/' + id
      const view = await (await fetch(url)).json()
      const res = await fetch(url + '/operate', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ serial: view.serial, type: 'export' }),
      })
      const v = await res.json()
      if (!res.ok) throw Error(v.error)
      const file = url + '/exports/' + v.production.exports[0].id
      return { txt: (await (await fetch(file + '/0')).text()).includes('第 4 集'), file }
    }, id)
    assert.equal(result.txt, true)
    const destination = join(data, '映射.xlsx')
    // Electron owns this download. Observe its native completion instead of Chromium's download event.
    const saved = await app.evaluate(
      async ({ session, BrowserWindow }, { path, file }) => {
        const win = BrowserWindow.getAllWindows()[0]
        return new Promise<string>((resolve, reject) => {
          const timer = setTimeout(() => reject(Error('保存超时')), 12000)
          session.defaultSession.once('will-download', (_, item) => {
            item.setSavePath(path)
            item.once('done', (_, state) => {
              clearTimeout(timer)
              resolve(state)
            })
          })
          void win.webContents
            .executeJavaScript(
              "const el=document.createElement('a');el.download='剧集映射表.xlsx';el.href=" +
                JSON.stringify(file) +
                ';document.body.append(el);el.click()',
            )
            .catch(reject)
        })
      },
      { path: destination, file: result.file + '/1' },
    )
    assert.equal(saved, 'completed')
    const book = new ExcelJS.Workbook()
    await book.xlsx.readFile(destination)
    assert.equal(book.worksheets[0].rowCount, 5)
    // A deliberate renderer crash can open native fault reporting dialogs on desktop runners.
    if (process.platform === 'linux') {
      const pid = await page.evaluate(async () => (await (await fetch('/api/runtime')).json()).pid)
      const after = await app.evaluate(async ({ BrowserWindow }) => {
        const w = BrowserWindow.getAllWindows()[0].webContents
        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(() => reject(Error('窗口未恢复')), 10000)
          w.once('did-finish-load', () => {
            clearTimeout(timer)
            resolve()
          })
          w.forcefullyCrashRenderer()
        })
        return w.executeJavaScript("fetch('/api/runtime').then(r=>r.json()).then(r=>r.pid)")
      })
      assert.equal(pid, after)
    }
  } finally {
    await app.close()
  }
})
