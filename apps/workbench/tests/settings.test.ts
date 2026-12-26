import childProcess, { type SpawnOptions } from 'node:child_process'
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { settings, resolveStage, save, schema } from '../server/modules/settings/settings.ts'
import { adapter, validate } from '../server/infrastructure/agents/engines.ts'
import { Tasks } from '../server/modules/execution/tasks.ts'
import type { WorkStep } from '../shared/domain/model.ts'
import { setTimeout as wait } from 'node:timers/promises'

test('分阶段参数独立，保存后生效，拒绝额外字段与失效目录', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'options-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  delete process.env.WORKBENCH_CONCURRENCY
  const s = settings(root)
  assert.deepEqual(
    Object.values(s.stages).map((r) => r.limit),
    [3, 3, 2],
  )
  s.model = 'a'
  s.effort = 'high'
  s.stages.write.model = 'b'
  const before = resolveStage(s, 'write')
  s.stages.write.limit = 6
  save(root, s)
  assert.equal(before.limit, 2)
  assert.equal(before.effort, '')
  assert.equal(resolveStage(settings(root), 'write').limit, 6)
  assert.equal(resolveStage(settings(root), 'plan').effort, 'high')
  assert.throws(() => schema.parse({ ...s, provider: 'x' }))
  assert.throws(() => validate(s, { models: [] }))
  s.stages.source.size = 0
  assert.throws(() => save(root, s))
  assert.equal(settings(root).stages.write.limit, 6)
})
const task = { kind: 'write', prompt: '', data: {}, scope: [1] }
test('429 与 503 同波只降一次，保留完成结果，耗尽后等待在途批次结束', async () => {
  const attempts = new Map<number, number>()
  const saved: number[] = []
  const states: WorkStep[] = []
  const t = new Tasks(
    {
      close() {},
      async session() {
        return {
          async close() {},
          async ask({ scope: [n] }) {
            attempts.set(n, (attempts.get(n) ?? 0) + 1)
            if (n === 1) throw Error('429')
            if (n === 2 && attempts.get(n) === 1) throw Error('503')
            if (n === 3) await wait(100)
            return n
          },
        }
      },
    },
    {
      load() {},
      save(_, __, data) {
        saved.push(Number(data))
      },
      progress(step) {
        states.push(structuredClone(step))
      },
    },
    { size: 1, limit: 4, engine: 'dsh', model: '' },
    undefined,
    5,
  )
  await assert.rejects(
    t.batches([1, 2, 3], (scope) => t.one('写作', { ...task, scope }, (v) => v)),
    /429.*重试 2 次/,
  )
  assert.equal(attempts.get(1), 3)
  assert.equal(attempts.get(2), 2)
  assert.deepEqual(saved.sort(), [2, 3])
  assert.equal(states.find((s) => s.units.filter((u) => u.waiting).length === 2)?.limit, 2)
  assert.equal(t.limit, 1)
})
test('冷却中停止不再提交或写入', async () => {
  const ctl = new AbortController()
  let calls = 0
  const t = new Tasks(
    {
      close() {},
      async session() {
        return {
          async close() {},
          async ask() {
            calls++
            throw Error('503')
          },
        }
      },
    },
    {
      load() {},
      save() {
        assert.fail()
      },
      progress(step) {
        if (step.cooldown) ctl.abort()
      },
    },
    undefined,
    ctl.signal,
  )
  await assert.rejects(t.one('细读', task, (v) => v))
  assert.equal(calls, 1)
})
test('Codex 与 Claude Code CLI 目录、模型、批内接续与文件验收（离线替身）', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'cli-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const script = join(dir, 'agent.cjs')
  const { spawn } = childProcess
  t.mock.method(childProcess, 'spawn', (command: string, args: string[], options: SpawnOptions) => {
    assert(['codex', 'claude'].includes(command))
    return spawn(process.execPath, [script, ...args], options)
  })
  writeFileSync(
    script,
    `
const fs=require('node:fs'),args=process.argv.slice(2)
if(args.includes('app-server'))console.log(JSON.stringify({id:2,result:{data:[{model:'test',displayName:'Test',isDefault:true,supportedReasoningEfforts:[]}]}}))
else if(args.includes('--input-format'))console.log(JSON.stringify({type:'control_response',response:{response:{models:[{value:'test',displayName:'Test'}]}}}))
else{
const input=fs.readFileSync(0,'utf8')
fs.appendFileSync('args',JSON.stringify(args)+'\\n')
fs.writeFileSync(input.match(/tasks[/][a-f0-9-]+[/]out[/]result.json/)[0],'{"ok":true}')
if(args.includes('exec')){
 console.log(JSON.stringify({type:'thread.started',thread_id:'11111111-1111-4111-8111-111111111111'}))
 console.log(JSON.stringify({type:'turn.completed'}))
}else console.log(JSON.stringify({type:'result',subtype:'success'}))
}`,
  )
  for (const engine of ['codex', 'claude'] as const) {
    const host = await adapter(engine, { model: 'test', effort: '' })(dir, AbortSignal.timeout(5000))
    const slot = await host.session()
    for (let i = 0; i < 2; i++) assert.deepEqual(await slot.ask(task), { ok: true })
    const [first, second] = readFileSync(join(dir, 'args'), 'utf8')
      .trim()
      .split('\n')
      .slice(-2)
      .map((v) => JSON.parse(v) as string[])
    assert(first.includes('test'))
    for (const args of [first, second]) {
      if (engine === 'codex') {
        assert.equal(args[args.indexOf('--sandbox') + 1], 'workspace-write')
        assert(args.includes('approval_policy="never"'))
      } else {
        assert.equal(args[args.indexOf('--tools') + 1], 'Read,Write')
        assert.equal(args[args.indexOf('--permission-mode') + 1], 'dontAsk')
      }
    }
    const flag = engine === 'codex' ? 'resume' : '--resume'
    assert(second.includes(flag))
    assert.equal(
      second[second.indexOf(flag) + 1],
      engine === 'codex' ? '11111111-1111-4111-8111-111111111111' : first[first.indexOf('--session-id') + 1],
    )
    await slot.close()
    host.close()
  }
})
