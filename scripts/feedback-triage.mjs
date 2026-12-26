import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { deployment } from './deployment.mjs'
import { inbox } from './feedback-inbox.mjs'
import { cleanSummary } from '../packages/feedback-contracts/index.ts'

const target = 'goheye/short-drama-studio'
const opts = {
  encoding: 'utf8',
  timeout: 30000,
  stdio: ['pipe', 'pipe', 'pipe'],
}
function remote(action, ids, number) {
  // Fixed program and routing metadata only. Never place a report or proposed Issue in a command.
  const args = Buffer.from(JSON.stringify([action, ids, number])).toString(
    'base64',
  )
  const code = `const { DatabaseSync } = require('node:sqlite')
const db = new DatabaseSync('/var/lib/chuhai-feedback/reports.sqlite')
const params = JSON.parse(Buffer.from('${args}','base64'))
console.log(JSON.stringify((${inbox.toString()})(db,...params)))
db.close()`
  const cmd =
    'cd /opt/chuhai-feedback && sudo -n nsenter --target "$(systemctl show -p MainPID --value chuhai-feedback)" --mount -- /usr/bin/setpriv --reuid=chuhai-feedback --regid=chuhai-feedback --clear-groups --no-new-privs /opt/node/bin/node -e ' +
    "'" +
    code.replaceAll("'", "'\\''") +
    "'"
  const { region, instance } = deployment()
  const result = JSON.parse(
    execFileSync(
      'workbench',
      [
        'exec',
        '--region',
        region,
        '--instance-id',
        instance,
        '--output',
        'json',
        '--command',
        cmd,
      ],
      opts,
    ),
  )
  if (result.exit_code !== 0) throw Error('收件箱操作失败')
  return JSON.parse(result.stdout)
}

function github(path, data) {
  const args = ['api', '--hostname', 'github.com', 'repos/' + target + path]
  if (data) args.push('--method', 'POST', '--input', '-')
  return JSON.parse(
    execFileSync('gh', args, { ...opts, input: JSON.stringify(data) }),
  )
}

function safe(value, limit) {
  if (
    typeof value !== 'string' ||
    !value ||
    value.length > limit ||
    cleanSummary(value) !== value ||
    /[<>@#\u0000-\u0009\u000b-\u001f]|https?:\/\//i.test(value)
  )
    throw Error('请核对脱敏与格式')
  return value
}

export function submit(plan, queue = remote, api = github, approval) {
  const { action, ids, issue, comment } = plan
  if (
    !Array.isArray(ids) ||
    !ids.length ||
    ids.length > 20 ||
    new Set(ids).size !== ids.length
  )
    throw Error('请核对反馈编号')
  if (action === 'resume') return { resumed: queue('resume', ids) }
  const pending =
    action === 'recover' ? queue('verify', ids) : queue('list', [], plan.offset)
  const rows = ids.map((id) => pending.find((row) => row.id === id))
  if (
    rows.some(
      (row) => !row || Boolean(row.uncertain) !== (action === 'recover'),
    )
  )
    throw Error('反馈不在本批或需要核实回执')
  if (action === 'hold') return { held: queue('hold', ids) }
  if (action === 'skip') return { skipped: queue('skip', ids) }
  const repo = api('')
  if (repo.private !== false || repo.full_name !== target || !repo.has_issues)
    throw Error('公开任务仓库不可用')
  const marker =
    ids.map((id) => '<!-- feedback:' + createHash('sha256').update(id).digest('hex') + ' -->').join('\n') + '\n'
  const matches = (text) =>
    typeof text === 'string' &&
    text.match(/^(?:<!-- feedback:[a-f0-9-]+ -->\n)+/i)?.[0] === marker
  if (action === 'comment' || action === 'recover') {
    if (!Number.isSafeInteger(issue) || issue <= 0)
      throw Error('Issue 编号无效')
    const existing = api('/issues/' + issue)
    if (existing.pull_request || existing.number !== issue)
      throw Error('需要本仓库 Issue')
    if (action === 'recover') {
      if (
        comment !== undefined &&
        (!Number.isSafeInteger(comment) || comment <= 0)
      )
        throw Error('评论编号无效')
      const receipt = comment ? api('/issues/comments/' + comment) : existing
      if (
        (comment && receipt.issue_url !== existing.url) ||
        !matches(receipt.body)
      )
        throw Error('回执不匹配')
      return { recovered: queue('done', ids, issue) }
    }
    if (existing.state !== 'open' || existing.locked)
      throw Error('目标已关闭或锁定')
  } else if (action !== 'create') throw Error('未知操作')
  if (plan.publicSummary !== true || [plan.title, plan.body].some(text =>
    typeof text === 'string' && rows.some(row =>
      text.includes(row.id) || row.description.split('**用户确认的描述**').at(-1)
        .split('\n').some(line => line.trim() && text.includes(line.trim()))
    )
  )) throw Error('仅接受已脱敏的公开复现说明，不能直接投递用户反馈')
  const body = marker + safe(plan.body, 8000)
  let data = { body }
  if (action === 'create') {
    const title = safe(plan.title, 120)
    if (title.includes('\n')) throw Error('标题应为单行')
    data = {
      title,
      body,
      labels: [...new Set(rows.flatMap((row) => row.labels))],
    }
  }
  const destination = action === 'create' ? '/issues' : '/issues/' + issue + '/comments'
  const preview = { target, destination, data }
  const fingerprint = createHash('sha256').update(JSON.stringify(preview)).digest('hex')
  if (!approval) return { preview, fingerprint }
  if (approval !== fingerprint) throw Error('待投递内容变化，需重新核对')
  queue('reserve', ids)
  // A missing response may follow a successful POST. Never repeat it blindly.
  let result
  try {
    result = api(destination, data)
  } catch (error) {
    // Only an explicit rejection can be retried without checking GitHub first.
    if (/\(HTTP (400|401|403|404|410|422|429)\)/.test(error.stderr ?? ''))
      queue('release', ids)
    throw error
  }
  const number = action === 'create' ? result.number : issue
  if (!matches(result.body) || !Number.isSafeInteger(number))
    throw Error('需要核实回执')
  queue('done', ids, number)
  return { issue: number, url: result.html_url }
}

if (import.meta.main) {
  try {
    const [action, offset = '0'] = process.argv.slice(2)
    if (action === 'check') process.exitCode = remote('check') ? 0 : 1
    else if (['list', 'held', 'uncertain'].includes(action))
      console.log(JSON.stringify(remote(action, [], Number(offset))))
    else if (action === 'submit')
      console.log(JSON.stringify(submit(JSON.parse(readFileSync(0, 'utf8')), remote, github, process.argv[3])))
    else throw Error('未知操作')
  } catch {
    console.error(
      '未确认处理成功。检查输入、连接与 list，回执不明时先按反馈编号核对 GitHub。',
    )
    process.exitCode = 2
  }
}
