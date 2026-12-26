import { feedbackChecks } from './feedback-browser.ts'
import { checkLayout } from './layout.ts'
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { existsSync } from 'node:fs'
import { once } from 'node:events'
import { application } from './web.ts'
const root = mkdtempSync(join(tmpdir(), 'workbench-ui-'))
import { fixture, word } from './fixture.ts'
process.env.WORKBENCH_BATCH = '10'
process.env.WORKBENCH_CONCURRENCY = '3'
const { connect } = fixture()
let broken = true
const gate = Promise.withResolvers<void>()
const server = application(
  root,
  async (dir, signal, activity) => {
    const host = await connect(dir, signal)
    return {
      ...host,
      async session() {
        const slot = await host.session()
        return {
          ...slot,
          async ask(task, error) {
            if (
              task.kind === 'read' &&
              task.scope.length === 10 &&
              task.scope[0] !== 1 &&
              task.scope[0] !== 21
            ) {
              activity?.()
              await gate.promise
            }
            if (broken && task.kind === 'write' && task.scope[0] === 2) return '@店铺'
            return slot.ask(task, error)
          },
        }
      },
    }
  },
  async () => async (prompt, emit, _, image) => {
    if (image) {
      assert.equal(image.mimeType, 'image/jpeg')
      emit('**图片已读**\n\n|项目|建议|\n|---|---|\n|称谓|区分|\n\n![外部](https://invalid.invalid/p.png)')
      return
    }
    if (prompt.includes('replacement')) emit(JSON.stringify({ replacement: '你也来签个字吧。' }))
    else if (prompt.includes('"intent"'))
      emit(
        JSON.stringify({
          intent: '核实货单',
          approach: '店主接手',
          effects: '对应全剧线索',
          preserve: '保留结局',
        }),
      )
    else emit('可以让店主接手货单。')
  },
)
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const addr = server.address()
assert(addr && typeof addr !== 'string')
const browser = await chromium.launch({
  executablePath:
    process.env.CHROME_BIN ||
    (process.platform === 'win32'
      ? [
          'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
          'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
        ].find(existsSync)
      : '/usr/bin/google-chrome'),
  headless: true,
})
const page = await browser.newPage({ viewport: { width: 1350, height: 850 } })
page.setDefaultTimeout(4500)
const errors: string[] = []
page.on('pageerror', (e) => errors.push(e.message))
const click = async (name: string) => page.getByRole('button', { name, exact: true }).last().click()
const match = async (txt: string) => page.getByText(txt, { exact: false }).first().waitFor()
const shot = async (name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, name + '.png') })
}
try {
  await page.goto('http://127.0.0.1:' + addr.port)
  await checkLayout(browser, page.url())
  const icon = await page.locator('link[rel="icon"]').getAttribute('href')
  assert.equal(new URL(icon!, page.url()).pathname, '/favicon.ico')
  const response = await page.request.get(new URL(icon!, page.url()).href)
  assert.equal(response.headers()['content-type'], 'image/x-icon')
  assert.deepEqual([...(await response.body()).subarray(0, 4)], [0, 0, 1, 0])
  await match('选择 Word 原稿')
  await shot('home')
  const feedback = await feedbackChecks(page, shot)
  await feedback.home()
  const scheme = () => page.locator('html').getAttribute('data-scheme')
  assert.equal(await scheme(), 'light')
  await click('切换到深色')
  await page.reload()
  await match('选择 Word 原稿')
  assert.equal(await scheme(), 'dark')
  await shot('home-dark')
  await page.emulateMedia({ colorScheme: 'light' })
  assert.equal(await scheme(), 'dark')
  const restricted = await browser.newPage()
  try {
    await restricted.addInitScript(() =>
      Object.defineProperty(window, 'localStorage', {
        get() {
          throw Error('blocked')
        },
      }),
    )
    await restricted.goto(page.url())
    await restricted.getByRole('button', { name: '切换到深色' }).click({ timeout: 4500 })
    assert.equal(await restricted.locator('html').getAttribute('data-scheme'), 'dark')
  } finally {
    await restricted.close()
  }
  await page.route('**/api/catalog', (route) =>
    route.fulfill({
      json: {
        current: 'test',
        models: [
          { id: 'test', name: '测试模型', efforts: ['low', 'high'], group: '测试来源', groupId: 'a' },
          { id: 'other', name: '测试模型', efforts: [], group: '其他来源', groupId: 'b' },
        ],
      },
    }),
  )
  let preferences: unknown
  await page.route('**/api/settings', (route) => {
    if (route.request().method() === 'POST') preferences = route.request().postDataJSON()
    return preferences ? route.fulfill({ json: preferences }) : route.continue()
  })
  await click('设置')
  await page.getByText('当前运行版本 · 开发版').waitFor()
  await shot('settings-dark')
  await click('跟随系统')
  await page.locator('html[data-scheme=light]').waitFor()
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.locator('html[data-scheme=dark]').waitFor()
  await click('暖纸')
  await click('靛蓝')
  await page.locator('html[data-accent=blue][data-paper=warm]').waitFor()
  await click('浅色')
  assert.equal(preferences, undefined)
  await click('关于与更新')
  await click('关于与更新 · 诊断反馈')
  await click('预览诊断信息')
  await page.locator('.about pre').waitFor()
  assert((await page.locator('.about pre').innerText()).includes('"start"'))
  await click('发送反馈')
  await match('请先登录账号')
  await page.locator('dialog:has(.about) .close').click()
  await page.getByLabel('搜索设置').fill('并发')
  await page.getByLabel('搜索设置').press('Enter')
  await page.locator('dialog optgroup[label="其他来源"]').first().waitFor({ state: 'attached' })
  assert.equal(await page.locator('dialog optgroup[label="测试来源"]').count(), 4)
  await page.getByRole('button', { name: /Codex/ }).click()
  for (const selector of ['dialog h2', '.pref select', '.pref input', '.pref button:first-child']) {
    assert.notEqual(
      await page
        .locator(selector)
        .first()
        .evaluate((el) => getComputedStyle(el).color),
      'rgb(255, 255, 255)',
    )
  }
  await page.getByLabel('全局模型').selectOption('test')
  await page.getByLabel('推理强度').selectOption('high')
  await page.getByLabel('正式写作最大并发').fill('13')
  await click('保存设置')
  await match('请核对每批集数')
  await page.getByLabel('正式写作最大并发').fill('2')
  await click('保存设置')
  await page.locator('dialog').waitFor({ state: 'hidden' })
  await click('设置')
  await click('模型与任务')
  await page.getByText('分阶段设置 · 模型、批次与并发').click()
  await page.locator('select').first().locator('option[value=test]').waitFor({ state: 'attached' })
  assert.equal(await page.getByLabel('正式写作最大并发').inputValue(), '2')
  await click('关闭')
  await page.unroute('**/api/settings')
  await page.unroute('**/api/catalog')
  assert.equal(await page.getByText(/样例/).count(), 0)
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: '新剧.docx', mimeType: 'application/octet-stream', buffer: word(4) })
  await click('导入原稿')
  await match('原稿已导入')
  assert(!(await page.locator('body').innerText()).includes('DSH'))
  await click('开始原剧理解')
  await match('店主')
  await click('分集大纲')
  const episode3 = page.locator('#row-e3')
  assert.equal(await episode3.locator('h2').innerText(), '第 3 集')
  await page.getByLabel('搜索条目').fill('第3集')
  await click('第 3 集')
  await episode3.getByRole('button', { name: '编辑' }).click()
  assert.equal(await page.locator('dialog input:not([type=checkbox])').count(), 0)
  await match('编辑分集大纲 · 第 3 集')
  await page.getByLabel('内容').fill('母亲追问原因。')
  await click('保存到草稿')
  await click('修改清单 1')
  await match('编辑 · 第 3 集')
  await click('撤销')
  await click('人物')
  await click('编辑')
  await page.getByLabel('内容').fill('店主，亲自接手货单。')
  await click('保存到草稿')
  await match('修改清单 1')
  await page.reload()
  await match('亲自接手货单')
  await click('添加修改到会话')
  await click('切换到深色')
  await page.locator('.aiFoot textarea').fill('店主怎么做？')
  await page.locator('.aiFoot textarea').evaluate((el) => (el as HTMLTextAreaElement).setSelectionRange(1, 3))
  await click('切换到浅色')
  assert.equal(await page.locator('.aiFoot textarea').inputValue(), '店主怎么做？')
  assert.deepEqual(
    await page
      .locator('.aiFoot textarea')
      .evaluate((el: HTMLTextAreaElement) => [el.selectionStart, el.selectionEnd]),
    [1, 3],
  )
  assert.match(await page.locator('.aiRefs').innerText(), /陈露/)
  await click('切换到深色')
  await shot('draft-dark')
  await feedback.source()
  await click('发送')
  await match('可以让店主接手货单。')
  await shot('discuss')
  const pic = await page.locator('.aiFoot textarea').screenshot()
  await page
    .locator('.aiFoot input[type=file]')
    .setInputFiles({ name: '合成.png', mimeType: 'image/png', buffer: pic })
  await page.getByAltText('待发送图片').waitFor()
  await page.getByTitle('移除图片').click()
  await page.locator('.aiFoot textarea').evaluate((el, b64) => {
    const images = new DataTransfer()
    images.items.add(
      new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], '截图.png', { type: 'image/png' }),
    )
    el.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, clipboardData: images }))
  }, pic.toString('base64'))
  await page.getByAltText('待发送图片').waitFor()
  await click('发送')
  await page.locator('.reply strong').getByText('图片已读').waitFor()
  await page.locator('.reply table').waitFor()
  assert.equal(await page.locator('.reply img').count(), 0)
  await shot('assistant-markdown')
  await click('收起助手')
  await click('全剧意见')
  await page.getByRole('textbox', { name: '审阅意见' }).fill('保留货单线索')
  await click('保存到草稿')
  await click('生成修订方案 · 2')
  await shot('approval')
  await click('批准并执行')
  await match('本轮变化 · V2')
  await click('退回上一版')
  await click('退回上一版')
  await match('修改清单 2')
  await click('生成修订方案 · 2')
  await shot('approval')
  await click('批准并执行')
  await match('本轮变化 · V3')
  await click('版本历史')
  await page.locator('dialog button.projectRow').last().click()
  await match('正在查看历史版本')
  await click('返回当前版本')
  await page.setViewportSize({ width: 390, height: 820 })
  await click('打开项目侧栏')
  await page.locator('dialog .openProject').waitFor()
  await click('收起侧栏')
  await shot('mobile')
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await page.setViewportSize({ width: 1250, height: 820 })
  await click('分集大纲')
  await click('原第 2 集原文')
  await match('小陈递上货单')
  await click('关闭')
  await page.locator('#row-e2').getByRole('button', { name: '编辑' }).click()
  await page.getByText(/调整本集人物/).click()
  assert.equal(await page.locator('dialog input:checked').count(), 2)
  await click('关闭')
  await click('全剧意见')
  await page.getByLabel('审阅意见').fill('核对货单')
  await click('保存到草稿')
  await click('生成修订方案 · 1')
  await shot('approval')
  await click('批准并执行')
  await match('已检查')
  await click('确认原剧理解')
  await click('确认原剧理解')
  await click('生成改编蓝本')
  await match('改编蓝本 V1')
  await click('审阅说明')
  await match('在这里决定怎么改')
  await click('关闭')
  await match('Chen Lu')
  await click('分集大纲')
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
  assert.equal(await page.locator('header').evaluate((el) => el.getBoundingClientRect().top), 0)
  assert.equal(
    await page.locator('nav').evaluate((el) => el.getBoundingClientRect().top),
    await page.locator('header').evaluate((el) => el.getBoundingClientRect().height),
  )
  await page.evaluate(() => window.scrollTo(0, 0))
  await shot('blueprint')
  await click('切换到浅色')
  await click('确认改编蓝本')
  await click('确认改编蓝本')
  await click('进入剧本')
  await click('开始正式写作')
  await match('第 2 集未交付有效正文')
  await match('已保存 3 / 4 集')
  assert.equal(
    await page.getByText('查看失败原因').evaluate((el) => el.parentElement?.hasAttribute('open')),
    false,
  )
  await feedback.failed()
  await click('询问助手如何继续')
  assert.match(await page.locator('.aiFoot textarea').inputValue(), /第 2 集/)
  await page.locator('.aiFoot textarea').fill('')
  await click('收起助手')
  await page.getByText('查看失败原因').click()
  await match('第 1 段')
  broken = false
  await click('继续处理剩余 1 集')
  await match('已完成集中核对')
  await match('第1张')
  assert.equal(await page.locator('.scriptLayout article').count(), 1)
  await click('剧集')
  await click('第 4 集')
  await match('第4张')
  assert.equal(await page.locator('#script-1').count(), 0)
  await click('第 1 集')
  await shot('script')
  await page.getByTitle('修改第 2 行').click()
  await page.getByLabel('修改原句').fill('@陈露{请签收。}')
  await click('保存这句')
  await page.locator('#script-1 .dialogue').getByText('请签收').waitFor()
  await click('撤销此次修改')
  await page.locator('#script-1 .dialogue').getByText('第1张').waitFor()
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.locator('#script-1').getByRole('button', { name: '复制整集' }).click()
  await match('已复制正文')
  assert.equal(
    // Windows 剪贴板使用 CRLF，统一换行符后仍逐字核对正文和空行。
    (await page.evaluate(() => navigator.clipboard.readText())).replaceAll('\r\n', '\n'),
    '@店铺-日-内 @陈露 接过货单。\n\n@陈露{第1张。}',
  )
  assert.match(
    await page.evaluate(
      async () => await (await (await navigator.clipboard.read())[0].getType('text/html')).text(),
    ),
    /data-mention-kind="scene"/,
  )
  await page.locator('#script-1 .dialogue').evaluate((el) => {
    const sel = getSelection()!,
      r = document.createRange()
    r.setStart(el.firstChild!, 1)
    r.setEnd(el.firstChild!, 3)
    sel.removeAllRanges()
    sel.addRange(r)
  })
  await page.keyboard.press('Control+c')
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), '@陈露{第1张。}')
  assert.equal(await page.getByText('内部格式').count(), 0)
  await click('试写选区')
  await match('修改预览')
  await shot('rewrite')
  await click('收起助手')
  await click('接受修改')
  await match('你也来签个字吧。')
  await click('撤销上次润色')
  await match('第1张')
  const projectUrl =
    '**/api/projects/' + (await page.evaluate(() => localStorage.getItem('last-workbench-project')))
  await page.route(projectUrl, async (route) => {
    const r = await route.fetch(),
      v = await r.json()
    v.production.problems = ['第 2 集的货单需要核对。', '第 4 集存在承接问题。']
    await route.fulfill({ json: v })
  })
  await page.reload()
  await match('第1张')
  assert.equal(await page.getByText(/货单需要核对/).count(), 0)
  await click('待核对 2 项')
  await match('货单需要核对')
  await click('查看第 2 集')
  await match('第2张')
  await page.unroute(projectUrl)
  await page.reload()
  await match('第2张')
  await click('下一集')
  await page.locator('#script-3').getByRole('button', { name: '编辑' }).click()
  await page
    .getByLabel('整集正文')
    .fill('@店铺-日-内 @陈露{已签收。}\n@店铺-夜-外\n@陈露 抬起头。@陈露{走吧。}')
  await click('保存修改')
  await match('已手改')
  await click('复制第 3 集第 2 场')
  await match('已复制正文')
  assert.equal(
    (await page.evaluate(() => navigator.clipboard.readText())).replaceAll('\r\n', '\n'),
    '@店铺-夜-外\n\n@陈露 抬起头。@陈露{走吧。}',
  )
  await page.locator('#script-3').evaluate((el) => {
    const rows = el.querySelectorAll('.copytext')
    const r = document.createRange()
    r.setStart(rows[0], 0)
    r.setEndAfter(rows[2].lastChild!)
    const selection = getSelection()!
    selection.removeAllRanges()
    selection.addRange(r)
  })
  await page.keyboard.press('Control+c')
  assert.equal(
    (await page.evaluate(() => navigator.clipboard.readText())).replaceAll('\r\n', '\n'),
    '@店铺-日-内 @陈露{已签收。}\n\n@店铺-夜-外\n\n@陈露 抬起头。@陈露{走吧。}',
  )
  await page.reload()
  await match('已签收')
  await click('查看交付')
  await click('生成交付文件')
  await match('剧集映射表.xlsx')
  await shot('delivery')
  const scriptLink = await page.getByText('海外版剧本.md').getAttribute('href')
  const resp = await page.request.get(new URL(scriptLink!, page.url()).href)
  assert.match(await resp.text(), /已签收/)
  await page.setViewportSize({ width: 390, height: 820 })
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await page.setViewportSize({ width: 1250, height: 820 })
  await click('展开侧栏')
  await click('收起侧栏')
  await page.reload()
  await match('剧集映射表.xlsx')
  await click('展开侧栏')
  await click('新建项目')
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: '删集.docx', mimeType: 'application/octet-stream', buffer: word(75) })
  await click('导入原稿')
  await click('开始原剧理解')
  await match('已完成 20 / 75 集')
  assert.equal(await page.locator('.taskMore[open]').count(), 0)
  await page.getByText('运行详情', { exact: true }).click()
  await match('最近收到 Agent 响应')
  assert.equal(await page.locator('.meter .progressRow .right').count(), 0)
  assert.equal(await page.locator('.batchGrid .running').count(), 3)
  assert.equal(await page.locator('.batchGrid .queued').count(), 3)
  const runtime = await page.request.get(new URL('/api/runtime', page.url()).href).then((r) => r.json())
  assert.equal(runtime.busy, true)
  const stop = await page.request.post(new URL('/api/runtime/stop', page.url()).href, {
    data: { instance: runtime.instance },
  })
  assert.equal(stop.status(), 409)
  await page.getByText('运行详情', { exact: true }).click()
  await shot('progress')
  await page.locator('.openProject').filter({ hasText: '新剧' }).click()
  await match('剧集映射表.xlsx')
  await page.locator('.openProject').filter({ hasText: '原剧理解中' }).click()
  await match('已完成 20 / 75 集')
  await page.reload()
  await match('已完成 20 / 75 集')
  await page.setViewportSize({ width: 390, height: 820 })
  assert.equal(await page.locator('.taskMore[open]').count(), 0)
  await page.getByText('运行详情', { exact: true }).click()
  await match('最近收到 Agent 响应')
  await page.getByText('运行详情', { exact: true }).click()
  await shot('progress-mobile')
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await click('停止任务')
  await click('继续等待')
  await page.setViewportSize({ width: 1250, height: 820 })
  await page.route('**/status', (r) => r.abort(), { times: 1 })
  await match('工作台会自动重试')
  gate.resolve()
  await page.getByText('工作台会自动重试', { exact: false }).waitFor({ state: 'hidden', timeout: 8000 })

  await click('确认原剧理解')
  await click('确认原剧理解')
  await click('推荐删集范围')
  await match('建议删除原第 35–49 集')
  await page.getByRole('spinbutton').fill('36')
  await click('分析指定范围')
  await match('建议删除原第 36–50 集')
  await click('确认删集方案')
  await click('生成改编蓝本')
  await click('分集大纲')
  assert.equal(await page.locator('#row-e51 h2').innerText(), '第 36 集')
  assert.match(await page.locator('#row-e51 .pair').innerText(), /原剧 · 第 51 集/)
  await page.locator('.indexList').getByText('第 36 集', { exact: true }).click()
  await page.locator('.indexList .selected').getByText('第 36 集', { exact: true }).waitFor()
  await click('反馈')
  await page.getByText(/打开时的位置 · 改编设计 · 第 36 集/).waitFor()
  await click('关闭反馈')
  // A sidebar changes wrapping in every preceding episode. The return link must stay anchored to episode 13.
  await page.locator('.indexList').getByText('第 13 集', { exact: true }).click()
  const ep13 = page.locator('#row-e13')
  await page.locator('.indexList .selected').getByText('第 13 集', { exact: true }).waitFor()
  const y = async () => Math.round((await ep13.boundingBox())!.y)
  const top = await y()
  await click('切换到深色')
  assert.equal(await y(), top)
  await click('切换到浅色')
  await ep13.locator('.related button.places').first().click()
  await click('查看场景资料')
  await click('引用讨论')
  await page.locator('.related').getByText('第 18 集', { exact: true }).first().click()
  await page
    .locator('.aiConfig')
    .getByText(/第 18 集/)
    .waitFor()
  assert.match(await page.locator('.aiRefs').innerText(), /店铺/)
  await page.locator('.trail').click()
  await page.locator('.trail').click()
  await page
    .locator('.aiConfig')
    .getByText(/第 13 集/)
    .waitFor()
  assert(Math.abs((await y()) - top) < 4)
  await click('收起助手')
  await page.getByLabel('搜索项目').fill('新剧')
  assert.equal(await page.locator('.openProject').count(), 1)
  await page.locator('.openProject').click()
  await match('剧集映射表.xlsx')
  await click('管理项目 删集')
  await page.getByLabel('项目名称').fill('长剧')
  await click('保存名称')
  await click('管理项目 长剧')
  await click('归档项目')
  await page.locator('summary').filter({ hasText: '已归档' }).click()
  await page.getByTitle('恢复项目 长剧').click()
  await click('恢复项目')
  await page.locator('.openProject').filter({ hasText: '长剧' }).waitFor()
  // The old service can disappear between two polls, before the installing state is visible.
  let upgrade = 0
  await page.route('**/api/updates', (route) => {
    if (route.request().method() === 'POST') upgrade = 1
    else if (upgrade === 1) {
      upgrade = 2
      return route.abort()
    }
    const updated = upgrade === 2
    return route.fulfill({
      json: {
        active: true,
        auto: true,
        version: updated ? '0.2.1' : '0.2.0',
        phase: upgrade === 1 ? 'downloading' : 'idle',
        received: 0,
        release: updated
          ? undefined
          : { version: '0.2.1', notes: ['托盘更新'], publishedAt: '2026-12-22T00:00:00Z', size: 1000 },
      },
    })
  })
  await page.reload()
  await click('查看更新')
  await match('托盘更新')
  await click('立即更新')
  await page.getByText('已更新至 0.2.1').waitFor({ timeout: 12000 })
  await click('关闭')
  await page.unroute('**/api/updates')
  assert.deepEqual(errors, [])
  console.log(
    '通过：双主题、系统外观、禁用存储、草稿刷新、回退、两次确认、关联调整、历史、窄屏、侧栏搜索与归档、运行中切换项目、DOCX、蓝本、正文、选区复制、编辑与交付',
  )
} catch (e) {
  console.error(errors, (await page.locator('body').innerText()).slice(0, 850))
  await shot('failed')
  throw e
} finally {
  gate.resolve()
  await browser.close()
  server.close()
  rmSync(root, { recursive: true, force: true })
}
