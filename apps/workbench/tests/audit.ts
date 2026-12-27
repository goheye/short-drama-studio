import assert from 'node:assert/strict'
import { readFileSync, existsSync, readdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '../../..')
const read = (file: string) => readFileSync(join(root, file), 'utf8')
const requirements = read('docs/requirements/REQUIREMENTS.md')
const pending = new Set(['C4', 'S6'])
const evidence = new Set<string>()

// 检查验收依据仍可定位。测试由 make check 执行，创作质量由编剧复核。
function trace(ids: string, file: string, anchor: string) {
  assert(read(file).includes(anchor), file + ' 缺少验收依据 ' + anchor)
  for (const id of ids.split(' ')) {
    assert(!evidence.has(id), '重复登记 ' + id)
    evidence.add(id)
  }
}
const app = 'apps/workbench/'
trace('B1 B2', app + 'tests/review.test.ts', '草稿隔离')
trace('B3 S2 N4 F4 P4 P7', app + 'tests/production.test.ts', '75 集全流程')
trace('N1 F3 Q4', app + 'tests/production.test.ts', '批次重述和远距离伏笔')
trace('Q2', app + 'tests/word.test.ts', '空集、缺集、重复集')
trace('Q3 P5 P6', app + 'tests/browser.ts', '确认改编蓝本')
trace('S1 S3 S7', app + 'tests/body.test.ts', '中文正文、标签与局部选区同源')
trace('B6', app + 'tests/modules.test.ts', '标注只提供候选')
trace('Q1', app + 'server/skills/source-understanding/SKILL.md', 'source-understanding')
trace('B4 C1 C2 C5 C8 S5', app + 'server/skills/localization/SKILL.md', 'localization')
trace('N2 N3', app + 'server/modules/localization/localization.ts', 'function reduce')
trace('S4', app + 'server/skills/script-writing/SKILL.md', 'script-writing')
trace('B5 C3 C6 C7', app + 'server/modules/production/script.ts', 'function write')
trace('F1', app + 'server/modules/production/script.ts', 'function check')
trace('P1', 'AGENTS.md', '独立工位会话')
trace('B7 P2', 'AGENTS.md', '## 反馈')
trace('P3', 'AGENTS.md', 'docs/requirements/REQUIREMENTS.md')

const seen = new Set<string>()
for (const line of requirements.split('\n')) {
  if (!/^\|\s*[A-Z]\d+\s*\|/.test(line)) continue
  const fields = line
    .split('|')
    .slice(1, -1)
    .map((s) => s.trim())
  const id = fields[0]
  assert(fields.length === 6 && fields.every(Boolean), '缺少需求或验收信息 ' + id)
  assert(!seen.has(id), '重复需求 ' + id)
  seen.add(id)
  assert.equal(fields[4], pending.has(id) ? '🔶待细化' : '✅已锁定', id)
}
assert.deepEqual(seen, new Set([...pending, ...evidence]), '需求和验收清单不一致')
const docs = readdirSync(join(root, 'docs'), { recursive: true, encoding: 'utf8' })
  .filter((s) => s.endsWith('.md'))
  .map((s) => 'docs/' + s)
const releaseDocs = ['packaging/README.md', '.agents/skills/desktop-release/SKILL.md']
// 文件存在仍可能跳错章节。会话与发行入口应指向同一份收尾说明。
const summary = '合入后汇报'
assert(read('CONTRIBUTING.md').split(/\r?\n/).includes('## ' + summary), '协作指南缺少' + summary)
for (const file of ['AGENTS.md', ...releaseDocs]) {
  const target = resolve(root, 'CONTRIBUTING.md')
  const linked = Array.from(read(file).matchAll(/\]\(([^)#]+)#([^)]+)\)/g)).some(
    ([, path, anchor]) => anchor === summary && resolve(root, dirname(file), path) === target,
  )
  assert(linked, file + ' 缺少协作指南的' + summary + '入口')
}
for (const file of [
  ...docs,
  ...releaseDocs,
  'README.md',
  'CONTRIBUTING.md',
  'AGENTS.md',
  'CHANGELOG.md',
  app + 'README.md',
]) {
  for (const [, link] of read(file).matchAll(/\]\(([^)]+)\)/g)) {
    if (/^(https?:|#)/.test(link)) continue
    assert(
      existsSync(resolve(root, dirname(file), decodeURIComponent(link.split('#')[0]))),
      file + ' 链接失效 ' + link,
    )
  }
}
console.log(
  '文档链接及 ' +
    evidence.size +
    ' 条已锁定需求的验收依据可定位。待细化 ' +
    [...pending].join('、') +
    '。创作效果需人工复核。',
)
