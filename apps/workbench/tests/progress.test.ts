import { test } from 'node:test'
import assert from 'node:assert/strict'
import { batches, elapsed, estimate, ranges } from '../src/features/progress/progress.ts'
import type { WorkStep, Production } from '../shared/domain/model.ts'
import { Tasks } from '../server/modules/execution/tasks.ts'
import { Invalid } from '../server/modules/execution/agentPort.ts'

test('并发乱序、补正和缓存复用只计算通过校验的结果', async () => {
  const snapshots: WorkStep[] = []
  let cached = false
  const tasks = new Tasks(
    {
      close() {},
      async session() {
        return {
          async close() {},
          async ask(task, problem) {
            if (task.scope[0] === 1 && !problem) return false
            return true
          },
        }
      },
    },
    {
      load: () => (cached ? true : undefined),
      save() {},
      progress(step) {
        snapshots.push(structuredClone(step))
      },
    },
  )
  const read = (n: number) =>
    tasks.one('细读' + n, { kind: 'read', scope: [n], prompt: '', data: {} }, (v) => {
      if (!v) throw new Invalid('补正')
      return v
    })
  await Promise.all([read(1), read(2)])
  cached = true
  await read(3)
  const retry = snapshots.find((s) => s.units[0].retry)!
  assert(!retry.units[0].finished)
  assert(snapshots.some((s) => s.units[1]?.finished && !s.units[0].finished))
  const units = snapshots.at(-1)!.units
  assert(units.every((u) => u.finished))
  assert(units[2].reused)
})
test('估时排除缓存和其他阶段，样本不足、重试或明显超时不展示', () => {
  const step: WorkStep = {
    kind: 'read',
    limit: 3,
    size: 10,
    units: [
      { episodes: [1], started: 1, finished: 2, reused: true },
      { episodes: [2], started: 1, finished: 90001 },
      { episodes: [3], started: 90001 },
    ],
  }
  assert.equal(estimate(step, 3, 90001), undefined)
  step.units.push({ episodes: [4], started: 1, finished: 90001 })
  assert.match(estimate(step, 3, 90001)!, /2 分钟/)
  assert.equal(estimate(step, 3, 300000), undefined)
  step.units[2].retry = true
  assert.equal(estimate(step, 3, 90001), undefined)
  assert.equal(elapsed(3671000), '01:01:11')
})
test('删集后的批次展示只包含实际保留的原集，末批允许不足', () => {
  const data: Production = {
    numbers: [1, 2, 3, 4, 5, 6],
    saved: [],
    parts: 6,
    exports: [],
    map: [1, 2, null, null, 3, 4].map((no, i) => ({ original: i + 1, no })),
  }
  const rows = batches(data, {
    kind: 'outline',
    limit: 1,
    size: 3,
    units: [{ episodes: [1, 2, 5], started: 1, finished: 2 }],
  })
  assert.deepEqual(
    rows.map((r) => ranges(r.numbers)),
    ['1–2、5', '6'],
  )
  assert.equal(rows[1].unit, undefined)
})

test('配置六路后 60 集同时启动六批，超过六批时等待空位', async (t) => {
  for (const key of ['WORKBENCH_BATCH', 'WORKBENCH_CONCURRENCY']) {
    const value = process.env[key]
    delete process.env[key]
    t.after(() => {
      if (value !== undefined) process.env[key] = value
    })
  }
  const tasks = new Tasks(
    {
      close() {},
      async session() {
        throw Error('不调用模型')
      },
    },
    { load: () => undefined, save() {}, progress() {} },
  )
  tasks.limit = 6
  const gate = Promise.withResolvers<void>()
  const started: number[] = []
  const result = tasks.batches(
    Array.from({ length: 61 }, (_, i) => i + 1),
    async (batch) => {
      started.push(batch[0])
      await gate.promise
      return batch.length
    },
  )
  assert.deepEqual(started, [1, 11, 21, 31, 41, 51])
  gate.resolve()
  assert.deepEqual(await result, [10, 10, 10, 10, 10, 10, 1])
})
