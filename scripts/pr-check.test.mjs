import { test } from 'node:test'
import assert from 'node:assert/strict'
import { inspect } from './pr-check.mjs'

const oid = 'a'.repeat(40)
const job = { name: '构建并运行工作台测试', status: 'COMPLETED', conclusion: 'SUCCESS',
  checkSuite: { workflowRun: { databaseId: 123, event: 'pull_request', workflow: { name: '持续集成检查' } } } }
const checks = { state: 'SUCCESS', contexts: { nodes: [job], pageInfo: {} } }
const review = { state: 'COMMENTED', commit: { oid }, author: { login: 'owner' } }
const run = { path: '.github/workflows/ci.yml', event: 'pull_request', conclusion: 'success',
  head_sha: oid, pull_requests: [{ number: 13, head: { sha: oid }, base: { sha: 'base' } }] }
const pr = { number: 13, baseRefOid: 'base', state: 'OPEN', isDraft: false, baseRefName: 'master', headRefOid: oid,
  mergeable: 'MERGEABLE', commits: { nodes: [{ commit: { oid, statusCheckRollup: checks } }] },
  reviews: { nodes: [review], pageInfo: {} }, reviewThreads: { nodes: [], pageInfo: {} } }

test('保留评论原始状态，不替人批准', () => {
  assert.deepEqual(inspect(pr, oid, () => run), { problems: [], reviews: [review] })
})
test('缺失、过期、阻断和不完整信息均提示停止', () => {
  assert.ok(inspect(pr, 'b'.repeat(40), () => run).problems.length)
  for (const change of [
    { isDraft: true }, { state: 'CLOSED' }, { mergeable: 'UNKNOWN' }, { baseRefName: 'other' },
    { reviews: { nodes: [{ ...review, commit: { oid: 'old' } }], pageInfo: {} } },
    { reviews: { nodes: [{ ...review, state: 'CHANGES_REQUESTED' }, review], pageInfo: {} } },
    { reviewThreads: { nodes: [{ isResolved: false }], pageInfo: {} } },
    { reviewThreads: { nodes: [], pageInfo: { hasNextPage: true } } },
  ]) assert.ok(inspect({ ...pr, ...change }, oid, () => run).problems.length)
  for (const nodes of [[], [job, job], [{ ...job, conclusion: 'SKIPPED' }], [{ ...job, name: 'other' }]]) {
    const statusCheckRollup = { ...checks, contexts: { nodes, pageInfo: {} } }
    const commits = { nodes: [{ commit: { oid, statusCheckRollup } }] }
    assert.ok(inspect({ ...pr, commits }, oid, () => run).problems.length)
  }
})

test('同一提交的其他 PR、过期基线或无关联运行不能充当本次验收', () => {
  for (const change of [{ number: 14 }, { baseRefOid: 'new' }])
    assert.ok(inspect({ ...pr, ...change }, oid, () => run).problems.length)
  assert.ok(inspect(pr, oid, () => ({ ...run, pull_requests: [] })).problems.length)
})

test('提交更新后旧审查失效，复核必须对应新提交且不能清除未解决讨论', () => {
  const next = 'b'.repeat(40)
  const updated = {
    ...pr,
    headRefOid: next,
    commits: { nodes: [{ commit: { oid: next, statusCheckRollup: checks } }] },
  }
  const readRun = () => ({
    ...run,
    head_sha: next,
    pull_requests: [{ ...run.pull_requests[0], head: { sha: next } }],
  })
  const check = (snapshot, sha = next) => inspect(snapshot, sha, readRun)
  assert.deepEqual(check(updated).problems, ['当前提交缺少审查记录'])
  const current = { ...review, commit: { oid: next } }
  const reviewed = { ...updated, reviews: { ...pr.reviews, nodes: [review, current] } }
  assert.deepEqual(check(reviewed), { problems: [], reviews: [current] })
  assert.deepEqual(check(reviewed, oid).problems, ['提交与指定审查版本不一致'])
  const unresolved = { ...pr.reviewThreads, nodes: [{ isResolved: false }] }
  assert.deepEqual(check({ ...reviewed, reviewThreads: unresolved }).problems,
    ['仍有未解决的审查讨论'])
})
