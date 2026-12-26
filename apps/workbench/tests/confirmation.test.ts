import assert from 'node:assert/strict'
import { test } from 'node:test'
import { confirmReview } from '../shared/domain/confirmation.ts'
import { empty, type Production, type Review } from '../shared/domain/model.ts'

const review = (head: number): Review => ({ head, confirmed: false, draft: empty() })
const production = (n: number): Production => ({
  numbers: Array.from({ length: n }, (_, i) => i + 1),
  saved: [],
  exports: [],
  parts: n,
})
const sourceVersion = { stage: 'source' as const, id: 3, items: [], issues: [] }
const planVersion = { stage: 'plan' as const, id: 5, source: 3, items: [], issues: [] }

test('新原剧确认仅在 60 集以内建立映射，旧稿与待审方案按原蓝本保存', () => {
  for (const n of [60, 61]) {
    const plan = {
      ...review(2),
      proposal: {
        id: 'p',
        base: 2,
        revision: 0,
        body: { intent: '保留身份', approach: '修订', effects: '因果', preserve: '主线' },
      },
    }
    const state = { source: review(3), plan, production: { ...production(n), saved: [1], checked: true } }
    const original = structuredClone(state)
    const result = confirmReview(state, sourceVersion)
    assert.ok(!('error' in result))
    assert.deepEqual(state, original)
    assert.deepEqual(result.pause, plan)
    assert.equal(result.plan, undefined)
    assert.equal(result.production.checked, undefined)
    assert.deepEqual(result.production.saved, [])
    assert.deepEqual(result.production.archived, [{ plan: 2, saved: [1] }])
    assert.deepEqual(
      result.production.map,
      n === 60 ? state.production.numbers.map((no) => ({ original: no, no })) : undefined,
    )
  }
})

test('原剧同版复确认不丢蓝本，确认蓝本只恢复同版结果', () => {
  const state = {
    source: review(3),
    plan: review(5),
    production: {
      ...production(1),
      approved: 3,
      archived: [
        { plan: 4, saved: [2] },
        { plan: 5, saved: [1] },
      ],
    },
  }
  const result = confirmReview(state, sourceVersion)
  assert.ok(!('error' in result))
  assert.deepEqual(result.plan, state.plan)
  assert.equal(result.source.confirmed, true)
  const restored = confirmReview(result, planVersion)
  assert.ok(!('error' in restored))
  assert.equal(restored.plan?.confirmed, true)
  assert.deepEqual(restored.production.saved, [1])
  assert.equal(restored.production.run, undefined)
  assert.deepEqual(state.production.saved, [])
})

test('错误来源、过期版本和未解决的审阅问题均不允许确认', () => {
  const state = { source: { ...review(3), confirmed: true }, plan: review(5), production: production(1) }
  const original = structuredClone(state)
  for (const version of [
    { ...planVersion, source: 2 },
    { ...planVersion, id: 4 },
    { ...planVersion, issues: ['动机不清'] },
  ])
    assert.ok('error' in confirmReview(state, version))
  assert.deepEqual(state, original)
})
