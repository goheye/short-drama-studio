import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { Browser, Page } from 'playwright-core'
import { empty, type Item, type Version, type View } from '../shared/domain/model.ts'
import { projectRow } from '../shared/domain/projects.ts'

// Keep the synthetic material outside the production bundle. Never import prototype UI into the test subject.
async function sample(): Promise<View> {
  const demo = '../prototype/demo.js',
    excerpts = '../prototype/excerpts.js'
  const { items, related } = await import(demo)
  const { source, adapted } = await import(excerpts)
  type Row = { id: string; group: number; name: string; detail: string; text: string }
  const rows: Row[] = items
  const numbers = Array.from({ length: 60 }, (_, i) => i + 1)
  const threads = rows
    .filter((r) => r.group === 2)
    .map((r) => ({ name: r.name, text: r.text, episodes: related(r) }))
  function version(plan: boolean): Version {
    const records = rows
      .filter((r) => r.group !== 2)
      .map((r): Item => {
        if (r.group === 4) {
          const n = Number(r.id.slice(1))
          return {
            group: 'episodes',
            id: r.id,
            info: r.name,
            text: (plan ? adapted : source)[n] ?? r.text,
            refs: rows.filter((t) => t.group < 2 && related(t).includes(n)).map((t) => t.id),
          }
        }
        if (!plan && r.id === 'hospital')
          return {
            group: 'places',
            id: r.id,
            name: '县人民医院',
            info: r.detail,
            text: '哥哥在病房门口拦住周屿，说家属不同意探视。林澄隔着门听到了他们的争执。',
          }
        return {
          id: r.id,
          name: r.name,
          group: r.group === 0 ? 'people' : r.group === 1 ? 'places' : 'story',
          info: r.detail,
          text: r.text,
        }
      })
    return {
      id: plan ? 2 : 1,
      number: 1,
      stage: plan ? 'plan' : 'source',
      items: records,
      threads,
      linked: [],
      answers: [],
      issues: [],
      personal: [],
      date: 1,
      submitted: empty(),
    }
  }
  return {
    id: 'layout',
    serial: 1,
    updated: 1,
    name: '潮汐之后',
    current: { source: version(false), plan: version(true) },
    history: [],
    production: { numbers, parts: 60, saved: [], exports: [] },
    source: { head: 1, confirmed: true, draft: empty() },
    plan: { head: 2, confirmed: false, draft: empty() },
  }
}
async function capture(page: Page, name: string) {
  await page.mouse.move(0, 0)
  if (process.env.SHOTS)
    await page.screenshot({ path: join(process.env.SHOTS, name + '.png'), animations: 'disabled' })
}
export async function checkLayout(browser: Browser, url: string) {
  const view = await sample()
  const p = await browser.newPage()
  const baseline = process.env.BASELINE ? await browser.newPage() : null
  const errors: string[] = []
  try {
    p.on('pageerror', (e) => errors.push(e.message))
    p.setDefaultTimeout(4500)
    await p.addInitScript(() => localStorage.setItem('last-workbench-project', 'layout'))
    await p.route('**/api/projects', (route) => route.fulfill({ json: [projectRow(view)] }))
    await p.route('**/api/projects/layout', (route) => route.fulfill({ json: view }))
    await p.route('**/api/settings', (r) => r.fulfill({ json: { engine: 'dsh', model: '' } }))
    await p.route('**/api/sync', (r) => r.fulfill({ json: { enabled: false, conflicts: {}, changed: {} } }))
    await p.route('**/api/catalog', (route) => route.fulfill({ json: { models: [] } }))

    const click = (name: string) => p.getByRole('button', { name, exact: true }).first().click()
    const directory = p.locator('aside .reviewDirectory')
    const search = p.getByLabel('搜索条目')
    for (const [width, height, night] of [
      [1440, 900, false],
      [1250, 820, true],
    ] as const) {
      await p.setViewportSize({ width, height })
      if (night) await p.reload()
      else await p.goto(url)
      await directory.waitFor()
      await p
        .locator('.panelBrand img')
        .evaluateAll((imgs) => Promise.all(imgs.map((i) => (i as HTMLImageElement).decode())))
      if (night) await click('切换到深色')
      else await click('编剧助手')
      if (baseline) {
        await baseline.setViewportSize({ width, height })
        await baseline.goto(pathToFileURL(process.env.BASELINE!).href)
        if (night) {
          await baseline.getByTitle('收起助手').click()
          await baseline.getByTitle('切换日夜').click()
        }
      }
      await click('场景')
      await p.locator('.recordMast').getByText('市中心综合医院').waitFor()
      await capture(p, 'scene-' + width)
      if (baseline) await capture(baseline, 'reference-scene-' + width)
      await click('分集大纲')
      const metrics = async (page: Page, prototype: boolean) => {
        await page.locator(prototype ? '[data-id=e1]' : '#row-e1').waitFor()
        await page.evaluate(
          () => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
        )
        return page.evaluate((ref) => {
          const box = (s: string) => document.querySelector(s)!.getBoundingClientRect()
          const bar = box(ref ? '.workspaceBar' : '.reviewTools')
          const dir = box(ref ? '.directory' : '.reviewLayout aside')
          const reader = box(ref ? '.paper' : '.reviewLayout .reader')
          const first = box(ref ? '[data-id=e1] h1' : '#row-e1 h2')
          return {
            bar: Math.round(bar.bottom),
            left: Math.round(dir.left),
            right: Math.round(dir.right),
            reader: Math.round(reader.left),
            title: Math.round(first.top),
          }
        }, prototype)
      }
      const m = await metrics(p, false)
      assert(
        m.title < 200 && m.bar <= 160 && m.right <= m.reader + 1 && m.left === (night ? 60 : 224),
        JSON.stringify(m),
      )
      assert.deepEqual(
        await directory.locator('.category').evaluateAll((els) => els.map((el) => el.ariaLabel)),
        ['人物', '场景', '剧情线索', '全剧大纲', '分集大纲'],
      )
      const boxes = await directory
        .locator('.category')
        .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON()))
      assert(boxes.every((b, i) => b.left === boxes[0].left && (!i || b.top >= boxes[i - 1].bottom)))
      assert.equal(await directory.locator('.entry').count(), 60)
      assert.equal(await p.locator('.tabs').count(), 0)
      if (baseline) {
        await baseline.locator('.group').last().click()
        const ref = await metrics(baseline, true)
        console.log(width, { ref, actual: m })
        // Keep the project rail and reading rhythm. The shared header replaces two tall rows.
        assert(Math.abs(m.left - ref.left) <= 2)
        assert(m.bar < ref.bar)
        assert(Math.abs(m.title - m.bar - (ref.title - ref.bar)) < 14)
        assert(Math.abs(m.reader - m.right - (ref.reader - ref.right)) < 20)
        await capture(baseline, 'reference-outline-' + width)
      }
      await capture(p, 'outline-' + width)
      await search.fill('医院')
      await directory.getByText('市中心综合医院', { exact: true }).waitFor()
      assert((await directory.locator('.branch').count()) > 1)
      await search.fill('敲击暗号')
      await directory.getByText('敲击暗号', { exact: true }).click()
      await p.getByRole('heading', { name: '敲击暗号' }).waitFor()
      await search.fill('第 60 集')
      await directory.getByText('第 60 集', { exact: true }).click()
      await directory.locator('[aria-current=location]').getByText('第 60 集', { exact: true }).waitFor()
      assert.equal(await search.inputValue(), '')
      assert.equal(
        await p.locator('.reviewTools').evaluate((el) => Math.round(el.getBoundingClientRect().bottom)),
        m.bar,
      )
      assert(
        await p.locator('#row-e60 h2').evaluate((el) => el.getBoundingClientRect().bottom < innerHeight - 64),
      )
    }
    await p.setViewportSize({ width: 1024, height: 720 })
    await click('编剧助手')
    await p.locator('.reviewTools .catalog').waitFor()
    assert(await directory.isHidden())
    assert(await p.locator('.aiShade').isHidden())
    await click('目录')
    await p.locator('dialog .reviewDirectory').getByRole('button', { name: '场景', exact: true }).click()
    await p.locator('.recordMast').getByText('市中心综合医院').waitFor()
    assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await p.getByTitle('收起助手').click()
    await directory.waitFor()
    await p.setViewportSize({ width: 390, height: 820 })
    await click('目录')
    await p.locator('dialog .reviewDirectory').getByLabel('搜索条目').fill('林澄')
    await p.locator('dialog .reviewDirectory .entry').first().click()
    await p.locator('.recordMast').waitFor()
    assert.equal(await p.locator('dialog[open]').count(), 0)
    assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await capture(p, 'directory-mobile')
    const rows = view.current.plan!.items
    rows.push(
      ...['董事会', '现场'].map((info, i) => ({
        id: 'director' + i,
        group: 'people' as const,
        name: '顾氏董事们',
        info,
        text: '出席会议',
      })),
    )
    rows.find((r) => r.id === 'e50')!.refs!.push('director0')
    rows.find((r) => r.id === 'e51')!.refs!.push('director1')
    await p.setViewportSize({ width: 1440, height: 900 })
    await p.reload()
    await click('确认改编蓝本')
    await p.getByText('第 50 集', { exact: true }).waitFor()
    await p.getByText('第 51 集', { exact: true }).waitFor()
    await capture(p, 'conflict')
    await p.getByRole('button', { name: '编辑名称' }).last().click()
    assert.equal(await p.getByLabel('身份或集数').inputValue(), '现场')
    await click('关闭')
    await click('名称冲突 · 1')
    await click('引用给助手讨论')
    await p.locator('.aiRefs summary').getByText('名称冲突 · 顾氏董事们').waitFor()
    assert.match(await p.locator('.aiFoot textarea').inputValue(), /顾氏董事们/)
    assert.equal(await p.locator('.aiMsg').count(), 0)
    view.plan!.confirmed = true
    view.production.saved = [12, 13]
    view.production.checked = true
    view.production.editedAfterCheck = true
    const version = view.current.plan!
    version.map = [12, 13].map((no) => ({ no, original: no }))
    view.production.map = version.map
    version.number = 5
    version.parent = 1
    version.items = ['诺拉', '伊莱', '梅芙', '马丁', '旧灯塔值班室', '灯塔外廊', '礁石滩', '小艇船舱'].map(
      (name, i) => ({
        group: i < 4 ? 'people' : 'places',
        id: 'ref' + i,
        name,
        info: i === 1 ? '修船工 · 诺拉的发小' : name,
        text:
          i === 1 ? '陪诺拉上岛，熟悉潮汐和旧船。能认出汽笛声，但还不知道它对诺拉意味着什么。' : '合成资料',
      }),
    )
    version.items.push(...rows.filter((r) => r.group === 'episodes').map((r) => ({ ...r, refs: [] })))
    const text = readFileSync(join(import.meta.dirname, '../prototype/desktop/episode.txt'), 'utf8')
    await p.route('**/api/projects/layout/scripts/2', (r) =>
      r.fulfill({
        json: [12, 13].map((no) => ({
          no,
          original: no,
          text: no === 12 ? text : '@灯塔外廊-夜-外@诺拉走进来。@小艇船舱-夜-内@伊莱{出发。}',
          manual: false,
          revision: 1,
        })),
      }),
    )
    await p.evaluate(() => {
      localStorage.setItem('layout', 'script')
      localStorage.setItem('workbench-appearance', 'light')
    })
    await p.reload()
    await p.locator('#script-12').waitFor()
    if (await p.locator('.aiDesk').count()) await p.getByTitle('收起助手').click()
    assert.equal(await p.locator('.passage').count(), 5)
    assert.equal(await p.locator('.copytext').count(), 74)
    await p.getByTitle('标记第 8 行待核').click()
    await p.getByLabel('待核说明').fill('第 14 集才知道暗号。核对伊莱这句是否说早了。')
    await click('标记待核')
    await p.locator('[data-row="7"] .role').click()
    await p.locator('.referencePane h2').getByText('伊莱').waitFor()
    await capture(p, 'review-1440')
    await p.locator('.timeline').last().click()
    await p.locator('#script-13').waitFor()
    await p.locator('#script-13 .found[data-scene="1"]').waitFor()
    assert.equal(await p.locator('.found').count(), 1)
    await click('回到原处')
    await p.locator('#script-12').waitFor()
    await p.setViewportSize({ width: 1250, height: 820 })
    await click('切换到深色')
    await click('只查此人对白')
    assert.equal(await p.locator('.readingIndex .excerpt').count(), 11)
    await capture(p, 'lines-1250')
    await p.keyboard.press('Control+f')
    await p.locator('.readControls input').fill('白瓷杯')
    await p.locator('.readControls input').press('Enter')
    await p.locator('[data-row="1"].found').waitFor()
    await click('下一集')
    await p.locator('#script-13').waitFor()
    await click('场次')
    await p.locator('.sceneItem').last().click()
    await p.locator('.found[data-scene="1"]').waitFor()
    await click('对白')
    await p.locator('.readingIndex .excerpt').last().click()
    assert.equal(await p.locator('.found').count(), 1)
    await p.locator('.found[data-scene="1"]').waitFor()
    await checkStages(p)
    await p.setViewportSize({ width: 900, height: 600 })
    assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    assert.deepEqual(errors, [])
    console.log('设计验收通过 · 四阶段连续切换、阅读位置、固定工具栏、五类目录、分组搜索、线索、末集、窄屏')
  } finally {
    await p.close()
    await baseline?.close()
  }
}

// Use the actual stage buttons. Reloading between pages would hide lost positions and layout jumps.
async function checkStages(p: Page) {
  const go = async (name: string) => {
    // Locator.click scrolls a sticky control to the middle of the page before clicking.
    // Click its visible coordinates so the test does not move the reader itself.
    const button = p.locator('nav').getByRole('button', { name: new RegExp(name) })
    const box = await button.boundingBox()
    assert(box && box.y >= 0)
    await p.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    await p.locator('nav [aria-current=page]').filter({ hasText: name }).waitFor()
  }
  const geometry = () =>
    p.evaluate(() => {
      const rect = (s: string) => document.querySelector(s)!.getBoundingClientRect()
      const nav = rect('nav'),
        bar = rect('.stageTools')
      return [nav.left, nav.top, nav.width, bar.left, bar.bottom, bar.right].map(Math.round)
    })
  await p.evaluate(() => document.documentElement.classList.add('windows'))
  for (const width of [1250, 1440, 980]) {
    await p.setViewportSize({ width, height: width === 980 ? 680 : 820 })
    if (width === 1440) {
      await p.getByRole('button', { name: '切换到浅色' }).click()
      await p.locator('.aiLaunch').click()
    }
    if (width === 1250) {
      await go('改编设计')
      await p.getByRole('button', { name: '剧情线索', exact: true }).click()
      const thread = p.locator('.reviewDirectory .entry').last()
      const title = await thread.locator('span').innerText()
      await thread.click()
      await go('交付')
      await go('改编设计')
      await p.getByRole('heading', { name: title, exact: true }).waitFor()
      await p.getByRole('button', { name: '人物', exact: true }).click()
      await p.locator('.recordMast').waitFor()
      await p.getByRole('button', { name: '本轮变化', exact: true }).click()
      await p.getByRole('button', { name: '全部内容', exact: true }).click()
      await p.locator('.recordMast').waitFor()
      await p.getByRole('button', { name: '本轮变化', exact: true }).click()
      await go('交付')
      await go('改编设计')
      await p.locator('.recordMast').waitFor()
    }
    await go('原剧理解')
    await p.locator('.reviewDirectory').waitFor({ state: 'attached' })
    assert(
      await p
        .locator('.workBar header button')
        .evaluateAll((buttons) => buttons.every((e) => e.getBoundingClientRect().right <= innerWidth - 135)),
    )
    const frame = await geometry()
    const search = p.getByLabel('搜索条目')
    await p.keyboard.press('Control+f')
    await p.locator('input[aria-label="搜索条目"]:focus').waitFor()
    await search.fill('县人民医院')
    await search.press('Enter')
    await p.locator('.recordMast').getByText('县人民医院').waitFor()
    await go('改编设计')
    assert.deepEqual(await geometry(), frame)
    await p.keyboard.press('Control+f')
    await p.locator('input[aria-label="搜索条目"]:focus').waitFor()
    const number = width === 1250 ? 36 : width === 1440 ? 25 : 40
    const row = '#row-e' + number
    await search.fill('第 ' + number + ' 集')
    await search.press('Enter')
    await p.waitForFunction((row) => {
      const y = document.querySelector(row)?.getBoundingClientRect().top
      const edge = document.querySelector('.stageTools')!.getBoundingClientRect().bottom
      return y !== undefined && Math.abs(y - edge - 4) < 2
    }, row)
    const top = await p.locator(row).evaluate((e) => e.getBoundingClientRect().top)
    await go('剧本')
    await p.locator('#script-13').waitFor()
    await p.getByRole('button', { name: '上一集', exact: true }).first().click()
    await p.locator('#script-12').waitFor()
    assert.deepEqual(await geometry(), frame)
    assert.equal(await p.locator('.readingIndex').isVisible(), width !== 980)
    if (width === 980) {
      await p.getByTitle('审阅目录').click()
      await p.locator('.sceneItem').first().click()
      assert(await p.locator('.readingIndex').isHidden())
      await p.getByTitle('收起助手').click()
      await p.locator('.readingIndex').waitFor()
      await p.locator('.aiLaunch').click()
      await p.locator('.readingIndex').waitFor({ state: 'hidden' })
    }
    const paper = p.locator('.readingDesk .reader')
    await paper.evaluate((el) => (el.scrollTop = 540))
    await capture(p, 'stages-script-' + width)
    await go('交付')
    await p.locator('.deliveryGrid').waitFor()
    assert.deepEqual(await geometry(), frame)
    await capture(p, 'stages-delivery-' + width)
    await go('改编设计')
    assert.deepEqual(await geometry(), frame)
    const returned = await p.locator(row).evaluate((e) => e.getBoundingClientRect().top)
    assert(Math.abs(returned - top) < 3, JSON.stringify({ width, top, returned }))
    await go('原剧理解')
    await p.locator('.recordMast').getByText('县人民医院').waitFor()
    await go('剧本')
    await p.locator('#script-12').waitFor()
    assert.equal(await paper.evaluate((el) => el.scrollTop), 540)
    if (width === 980) {
      await p.locator('.checkedStatus').getByText('核对后手改').waitFor()
      await p.getByLabel('搜索本集').fill('白瓷杯')
      await p.locator('.readingIndex').waitFor()
    }
    await p.getByRole('button', { name: '下一集', exact: true }).first().click()
    await p.locator('#script-13').waitFor()
    if (width === 980) assert(await p.locator('.readingIndex').isHidden())
    assert.equal(await p.locator('.aiDesk').isVisible(), width !== 1250)
    assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  }
  await p.getByTitle('收起助手').click()
  await p.evaluate(() => document.documentElement.classList.remove('windows'))
}
