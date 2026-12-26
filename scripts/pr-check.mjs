import { execFileSync } from 'node:child_process'

const query = `query($pr:Int!) {
  repository(owner:"goheye", name:"short-drama-studio") {
    pullRequest(number:$pr) {
      number state isDraft baseRefName baseRefOid headRefOid mergeable
      reviews(last:100) {
        pageInfo { hasPreviousPage }
        nodes { state commit { oid } author { login } }
      }
      reviewThreads(first:100) {
        pageInfo { hasNextPage }
        nodes { isResolved }
      }
      commits(last:1) { nodes { commit {
        oid
        statusCheckRollup {
          state
          contexts(first:100) {
            pageInfo { hasNextPage }
            nodes { ... on CheckRun {
              name status conclusion checkSuite { workflowRun { databaseId event workflow { name } } }
            } }
          }
        }
      } } }
    }
  }
}`

export function inspect(pr, reviewed, readRun) {
  const problems = []
  const head = pr.headRefOid
  const commit = pr.commits.nodes[0]?.commit
  const checks = commit?.statusCheckRollup
  const ci = checks?.contexts.nodes.filter(job => {
    const run = job.checkSuite?.workflowRun
    return job.name === '构建并运行工作台测试' &&
      run?.event === 'pull_request' && run.workflow?.name === '持续集成检查'
  })
  if (pr.state !== 'OPEN' || pr.isDraft || pr.baseRefName !== 'master')
    problems.push('需要以 master 为目标的开放、非草稿 PR')
  if (head !== reviewed || commit?.oid !== head) problems.push('提交与指定审查版本不一致')
  if (pr.mergeable !== 'MERGEABLE') problems.push('存在冲突或合并状态未知')
  if (checks?.state !== 'SUCCESS' || ci?.length !== 1 ||
      ci[0].status !== 'COMPLETED' || ci[0].conclusion !== 'SUCCESS')
    problems.push('检查未通过或未找到唯一成功的 PR 持续集成任务')
  else {
    const id = ci[0].checkSuite.workflowRun.databaseId
    const run = Number.isSafeInteger(id) ? readRun(id) : null
    const linked = run?.pull_requests
    if (run?.path !== '.github/workflows/ci.yml' || run.event !== 'pull_request' ||
        run.conclusion !== 'success' || run.head_sha !== head ||
        linked?.length !== 1 || linked[0].number !== pr.number ||
        linked[0].head?.sha !== head || linked[0].base?.sha !== pr.baseRefOid)
      problems.push('无法核实 CI 属于本 PR 和当前基线，请检查运行记录')
  }
  if (pr.reviews.pageInfo.hasPreviousPage || pr.reviewThreads.pageInfo.hasNextPage ||
      checks?.contexts.pageInfo.hasNextPage) problems.push('记录分页不完整，需人工核对')
  if (pr.reviewThreads.nodes.some(t => !t.isResolved)) problems.push('仍有未解决的审查讨论')
  const reviews = pr.reviews.nodes.filter(r => r.commit?.oid === head)
  if (!reviews.some(r => ['APPROVED', 'COMMENTED'].includes(r.state)))
    problems.push('当前提交缺少审查记录')
  const decisions = new Map()
  for (const r of pr.reviews.nodes) {
    if (['APPROVED', 'CHANGES_REQUESTED'].includes(r.state))
      decisions.set(r.author?.login ?? r, r.state)
  }
  if ([...decisions.values()].includes('CHANGES_REQUESTED')) problems.push('仍有要求修改的审查')
  return { problems, reviews }
}

if (import.meta.main) {
  const [number, sha] = process.argv.slice(2)
  if (!/^[1-9]\d*$/.test(number) || !/^[a-f0-9]{40}$/.test(sha)) {
    console.error('用法 node scripts/pr-check.mjs PR编号 已审完整SHA')
    process.exit(2)
  }
  try {
    const raw = execFileSync('gh', ['api', '--hostname', 'github.com', 'graphql',
      '-f', 'query=' + query, '-F', 'pr=' + number], { encoding: 'utf8' })
    const pr = JSON.parse(raw).data.repository.pullRequest
    const { problems, reviews } = inspect(pr, sha, id =>
      JSON.parse(execFileSync('gh', ['api', '--hostname', 'github.com',
        'repos/goheye/short-drama-studio/actions/runs/' + id], { encoding: 'utf8' })))
    console.log('goheye/short-drama-studio #' + number, pr.headRefOid, '→', pr.baseRefName, pr.baseRefOid)
    for (const r of reviews) console.log('审查记录', r.author?.login, r.state)
    for (const issue of problems) console.error('•', issue)
    console.log('需另核审查独立性及结论、基线变化和适用的 Windows 验收。不会合并。')
    process.exitCode = problems.length ? 1 : 0
  } catch {
    console.error('获取 GitHub 数据失败，请核对 gh、登录权限和 PR 编号')
    process.exitCode = 2
  }
}
