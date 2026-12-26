import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
const b = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome' })
try {
  const p = await b.newPage({ viewport: { width: 1440, height: 900 } })
  p.setDefaultTimeout(3000)
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  await p.goto(process.env.DEMO || 'http://127.0.0.1:4173/visual.html')
  const shot = async (n) => {
    if (process.env.SHOTS)
      await p.screenshot({ animations: 'disabled', path: process.env.SHOTS + '/' + n + '.png' })
  }
  const theme = (i) => p.locator('.review div button').nth(i).click()
  const check = async () => {
    assert(
      await p.evaluate(
        () =>
          document.documentElement.scrollWidth <= innerWidth &&
          document.documentElement.scrollHeight <= innerHeight + 1 &&
          document.querySelector('main').scrollWidth <= document.querySelector('main').clientWidth + 1,
      ),
    )
  }
  for (let i = 0; i < 3; i++) {
    await theme(i)
    await p.locator('#e13').waitFor()
    assert(await p.locator('#e13').evaluate((el) => el.offsetTop - el.parentElement.scrollTop < 22))
    await check()
    await shot('desk' + i)
  }
  await p.locator('#e13 .tools button').first().click()
  await p.locator('textarea[name=copy]').fill('测试第十三集')
  await p.locator('.dialog .solid').click()
  await p.locator('#e13 .tools button').last().click()
  await theme(0)
  assert.match(await p.locator('#e13').innerText(), /测试第十三集/)
  assert.equal(await p.locator('.assistant form>button').count(), 1)
  await p.locator('nav button').nth(2).click()
  for (let i = 0; i < 3; i++) {
    await theme(i)
    await p.waitForTimeout(200)
    await check()
    await shot('script' + i)
  }
  await p.reload()
  await p.setViewportSize({ width: 1280, height: 720 })
  for (let i = 0; i < 3; i++) {
    await theme(i)
    await p.waitForTimeout(200)
    await check()
    await shot('lap' + i)
    for (const n of [60, 13]) {
      await p
        .locator('.numbers button')
        .nth(n - 1)
        .click()
      await p.waitForTimeout(150)
      assert(
        await p.locator('#e' + n).evaluate((el) => Math.abs(el.offsetTop - el.parentElement.scrollTop) < 22),
      )
    }
  }
  await p.setViewportSize({ width: 390, height: 820 })
  await p.reload()
  for (let i = 0; i < 3; i++) {
    await theme(i)
    await p.waitForTimeout(200)
    await check()
    await shot('phone' + i)
  }
  assert.deepEqual(errors, [])
  console.log('视觉样稿检查通过')
} finally {
  await b.close()
}
