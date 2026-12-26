import { chromium } from 'playwright-core'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import { execFileSync } from 'node:child_process'
import { application } from '../../workbench/tests/web.ts'
import { Projects } from '../../workbench/server/modules/projects/store.ts'
import { word } from '../../workbench/tests/fixture.ts'
import { readWord } from '../../workbench/server/infrastructure/documents/word.ts'
const dir = () => mkdtempSync(join(tmpdir(), 'sync-ui-'))
process.env.CLOUD_DATA = dir()
const { cloudServer } = await import('../app/server.ts')
const cloud = cloudServer()
async function listen(server) {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return 'http://127.0.0.1:' + server.address().port
}
process.env.WORKBENCH_CLOUD = await listen(cloud)
const password = 'local-ui-test'
execFileSync(process.execPath, [join(import.meta.dirname, '../app/create-user.ts'), 'user'], { input: password })
const a = dir(),
  b = dir()
const data = word(2)
new Projects(a).create('接续样例', { data, episodes: readWord(data) })
const servers = [application(a), application(b)]
const browser = await chromium.launch({
  executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome',
})
try {
  for (const server of servers) {
    const page = await browser.newPage({
      viewport: { width: 1360, height: 840 },
    })
    page.setDefaultTimeout(6500)
    const button = (name) => page.getByRole('button', { name, exact: true })
    await page.goto(await listen(server))
    await button('账号与云端同步').click()
    await page.locator('input[name=username]').fill('user')
    await page.locator('input[name=password]').fill(password)
    await button('登录').click()
    await button('确认并开启云端同步').click()
    await button('立即同步').waitFor()
    await page.getByText('高级同步设置').click()
    await page.locator('input[name=idle]').fill('15')
    await button('保存同步设置').click()
    await page.getByText('同步设置已保存').waitFor()
    await page.locator('dialog[open] .close').click()
    await page.getByTitle('接续样例', { exact: true }).first().click()
    await page
      .getByText('启动原剧理解', { exact: false })
      .first()
      .waitFor({ timeout: 2000 })
      .catch(async () => {
        await page.locator('header .projectTitle').waitFor()
      })
    await page.reload()
    await page.locator('header .projectTitle').waitFor()
    await button('账号与云端同步').click()
    await button('退出登录').click()
    await button('登录').waitFor()
    await page.close()
  }
  console.log('通过：双工作台登录、全量同步、设置保存、刷新恢复、退出登录')
} finally {
  await browser.close()
  for (const s of [...servers, cloud]) s.close()
}
