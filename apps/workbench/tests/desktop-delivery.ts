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
  cpSync(root, join(data, 'library'), { recursive: true })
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
