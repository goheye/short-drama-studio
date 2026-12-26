import type { Intake } from '../../../packages/feedback-contracts/index.ts'

const category = {
  bug: '异常',
  ux: '体验',
  quality: '内容质量',
  feature: '需求',
  question: '疑问',
  other: '其他',
}
const page = {
  home: '首页',
  source: '原剧理解',
  plan: '改编设计',
  script: '剧本',
  delivery: '交付',
  settings: '设置',
}

export type Issue = {
  id: string
  title: string
  body: string
  labels: string[]
}
export function issueFor({
  id,
  summary,
  category: key,
  context,
  version,
}: Intake): Issue {
  const stage = page[context.page]
  const details = [
    stage,
    context.episode && '第 ' + context.episode + ' 集',
    context.failed === true && '打开反馈时任务失败',
    context.confirmed === true && '已确认',
    context.confirmed === false && '未确认',
  ]
    .filter(Boolean)
    .join(' · ')
  // User input stays literal. Prevent Markdown mentions, closing keywords, links and trackers.
  const lines = summary
    .replaceAll('\r\n', '\n')
    .replaceAll('\r', '\n')
    .split('\n')
  const subject = Array.from(
    summary
      .replace(/\s+/g, ' ')
      .trim()
      .replaceAll('@', '＠')
      .replaceAll('#', '＃'),
  )
    .slice(0, 70)
    .join('')
  return {
    id,
    labels: ['source:user', 'type:' + key, 'area:' + context.page],
    title: '[编剧反馈][' + category[key] + '] ' + stage + ' · ' + subject,
    body: [
      '<!-- feedback:' + id + ' -->',
      '来自编剧工作台 · 反馈编号 ' + id,
      '',
      '**现场** ' + details + ' · 版本 ' + version,
      '',
      '**用户确认的描述**',
      '',
      ...lines.map((line) => '    ' + line),
    ].join('\n'),
  }
}

export type Publisher = {
  check(): Promise<void>
  create(issue: Issue): Promise<number>
  find(id: string): Promise<number | undefined>
}
export type Queue = {
  next(): { issue: Issue; uncertain: boolean } | undefined
  sending(id: string): void
  delivered(id: string, number: number): void
  failed(id: string, retryPost: boolean): void
}

// One consumer per service. Record an uncertain state before POST, including on process death.
// A lost response is never grounds to create another Issue.
export async function deliverNext(queue: Queue, github: Publisher) {
  const item = queue.next()
  if (!item) return
  const { issue, uncertain } = item
  let posting = false
  try {
    await github.check()
    let number: number | undefined
    if (uncertain) number = await github.find(issue.id)
    else {
      queue.sending(issue.id)
      posting = true
      number = await github.create(issue)
    }
    if (!number) throw Error()
    queue.delivered(issue.id, number)
  } catch (e) {
    // Only an explicit rejection means POST definitely did not succeed.
    const status = Number((e as { status?: number })?.status)
    queue.failed(
      issue.id,
      posting && [400, 401, 403, 404, 410, 422, 429].includes(status),
    )
    console.warn('反馈投递暂未确认', issue.id)
  }
}
