import type { Page } from 'playwright-core'
import assert from 'node:assert/strict'
import type { FeedbackContext } from '../shared/contracts/feedback.ts'

type Submission = { id: string; context: FeedbackContext; summary: string; image?: unknown }

export async function feedbackChecks(page: Page, shot: (name: string) => Promise<void>) {
  const submissions: Submission[] = []
  let asked = 0
  await page.route('**/api/feedback/*', async (route) => {
    const req = route.request()
    if (req.url().endsWith('/stop')) return route.fulfill({ json: {} })
    if (req.url().endsWith('/chat')) {
      asked++
      const { image, context } = req.postDataJSON()
      if (image) return route.fulfill({ status: 400, json: { error: '暂不支持图片' } })
      return route.fulfill({
        json:
          context.page === 'source'
            ? { type: 'answer', message: '请在改编设计阶段修改场景。' }
            : { type: 'ready', message: '已经整理好了。', summary: '写作没有继续。', category: 'bug' },
      })
    }
    const body: Submission = req.postDataJSON()
    submissions.push(body)
    return route.fulfill({
      json: submissions.length === 1 ? {} : submissions.length === 2 ? { id: 'other' } : { id: body.id },
    })
  })
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const drawer = page.getByRole('dialog', { name: '反馈与帮助' })
  const input = page.getByLabel('反馈内容')
  const summary = page.getByLabel('反馈摘要')
  const close = () => button('关闭反馈').click()
  return {
    async home() {
      const before = page.viewportSize()!
      await page.setViewportSize({ width: 390, height: 760 })
      await button('打开项目侧栏').click()
      await button('反馈').click()
      await drawer.getByText('打开时的位置 · 新建项目').waitFor()
      assert(await drawer.evaluate((el) => el.scrollWidth <= el.clientWidth))
      await shot('feedback-mobile')
      const buffer = await input.screenshot()
      await page.getByLabel('选择反馈截图').setInputFiles({ name: '合成.png', mimeType: 'image/png', buffer })
      await page.getByAltText('反馈截图').waitFor()
      await button('询问助手').click()
      await drawer.getByText(/暂时无法用这张截图/).waitFor()
      await button('直接反馈').click()
      assert.equal(await summary.inputValue(), '请查看随附截图')
      await page.getByLabel('随反馈把这张截图发给研发').uncheck()
      assert(await button('提交反馈').isDisabled())
      await close()
      await page.setViewportSize(before)
      assert.equal(submissions.length, 0)
      await button('反馈').click()
      await input.fill('这里太麻烦\n密钥：sk-abcdefghi')
      await button('直接反馈').click()
      assert.equal(asked, 1)
      assert.equal(await summary.inputValue(), '这里太麻烦\n[已隐藏凭据]')
      await summary.fill('这里太麻烦')
      await button('返回').click()
      await button('直接反馈').click()
      assert.equal(await summary.inputValue(), '这里太麻烦')
      const send = button('提交反馈')
      await send.evaluate((el: HTMLButtonElement) => {
        el.click()
        el.click()
      })
      await page.getByText(/暂未收到提交确认/).waitFor()
      assert.equal(submissions.length, 1)
      assert.equal(await summary.inputValue(), '这里太麻烦')
      await Promise.all([page.waitForResponse((r) => r.url().endsWith('/api/feedback/submit')), send.click()])
      await page.getByText(/暂未收到提交确认/).waitFor()
      assert.equal(submissions[0].id, submissions[1].id)
      await summary.fill('这里太麻烦，能简化吗？')
      await send.click()
      await page.getByText('已收到你的反馈').waitFor()
      assert.notEqual(submissions[1].id, submissions[2].id)
      assert.equal(submissions[2].context.page, 'home')
      await button('返回工作台').click()
    },
    async source() {
      await button('反馈').click()
      await input.fill('医院怎么改成精神病院？')
      await button('询问助手').click()
      await drawer.getByText('请在改编设计阶段修改场景。').waitFor()
      await shot('feedback-dark')
      await close()
      assert.equal(submissions.length, 3)
      assert.equal(await page.locator('.aiFoot textarea').inputValue(), '店主怎么做？')
    },
    async failed() {
      await button('反馈此问题').click()
      await drawer.getByText(/剧本.*第 2 集.*任务未完成/).waitFor()
      await input.fill('这集没能继续')
      await button('询问助手').click()
      await button('查看助手摘要').click()
      assert.equal(await summary.inputValue(), '写作没有继续。')
      const include = page.getByLabel('附上这次任务的诊断信息')
      assert(!(await include.isChecked()))
      await include.check()
      await shot('feedback-preview')
      await button('提交反馈').click()
      await page.getByText('已收到你的反馈').waitFor()
      assert.equal(submissions.length, 4)
      assert.equal(submissions[3].context.page, 'script')
      assert.equal(submissions[3].context.failed, true)
      assert.equal(submissions[3].context.episode, 2)
      assert.ok(submissions[3].context.task)
      assert.equal(submissions[3].summary, '写作没有继续。')
      await close()
    },
  }
}
