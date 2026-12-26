// Opt-in only. Never place the whole Word file or its index in the model workspace.
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { readWord } from '../server/infrastructure/documents/word.ts'
import { prepare } from '../server/infrastructure/documents/prepare.ts'
import { Tasks } from '../server/modules/execution/tasks.ts'
import { connect } from '../server/infrastructure/agents/agent.ts'
import { design } from '../server/modules/localization/localization.ts'
import { understand } from '../server/modules/understanding/understanding.ts'
import { revise } from '../server/modules/review/revision.ts'
import { empty, type Version, type Result } from '../shared/domain/model.ts'
if (process.argv[2] !== '16-19') throw Error('仅允许第16至19集隔离联调')
const root = resolve('../../runs/verify-16-19'),
  work = join(root, 'workspace')
mkdirSync(work, { recursive: true })
const sample = readWord(readFileSync('../../archives/source.docx')).filter((e) => e.no >= 16 && e.no <= 19)
if (sample.length !== 4) throw Error('节选范围错误')
prepare(work, sample)
const runner = await connect(work, new AbortController().signal)
const t = new Tasks(runner, {
  load: (k) => (existsSync(join(root, k)) ? JSON.parse(readFileSync(join(root, k), 'utf8')) : undefined),
  save: (k, label, r, ms) => {
    console.log(label, ms)
    writeFileSync(join(root, k), JSON.stringify(r))
  },
  progress: (labels) => console.log('执行', labels),
})
t.size = 2
t.limit = 2
const version = (r: Result, id: number): Version => ({
  ...r,
  id,
  number: id,
  date: Date.now(),
  personal: [],
  submitted: empty(),
  stage: id === 1 ? 'source' : 'plan',
})
try {
  const source = version(await understand(t, sample), 1)
  writeFileSync(join(root, 'source.json'), JSON.stringify(source, null, 2))
  const plan = version(await design(t, source, source.map!), 2)
  writeFileSync(join(root, 'plan.json'), JSON.stringify(plan, null, 2))
  const revised = version(
    await revise(
      t,
      plan,
      { edits: {}, notes: { all: '请核对第17集的帮助和第18集的回报如何衔接，保留人物身份。' } },
      source,
    ),
    3,
  )
  writeFileSync(join(root, 'revision.json'), JSON.stringify(revised, null, 2))
  const { write, check } = await import('../server/modules/production/script.ts')
  const { stageScripts } = await import('../server/infrastructure/documents/stageScripts.ts')
  const scripts: import('../shared/domain/model.ts').Manuscript[] = []
  await write(t, source, revised, [], (s) => scripts.push(s))
  scripts.sort((a, b) => a.no - b.no)
  stageScripts(work, revised, scripts)
  writeFileSync(join(root, 'scripts.json'), JSON.stringify(scripts, null, 2))
  console.log('检查', await check(t, revised, scripts))
} finally {
  runner.close()
}
