import { ReportFailure } from '../feedback/Feedback.tsx'
import { useAssistant } from '../assistant/Assistant.tsx'
import { SettingsButton } from '../settings/SettingsPanel.tsx'
import { useEffect, useState } from 'react'
import { Check, Clock3 } from 'lucide-react'
import type { Production, Progress } from '../../../shared/domain/model.ts'
import { engines } from '../../../shared/contracts/settings.ts'
import type { Run } from '../../shared/Run.ts'
import { Dialog } from '../../shared/Dialog.tsx'
import { batches, elapsed, estimate, ranges } from './progress.ts'

const steps = {
  understand: ['skim', 'read', 'source'],
  design: ['blueprint', 'outline', 'plan'],
  write: ['write', 'check'],
  reduce: ['reduce'],
  check: ['check'],
  revise: ['revise'],
}
const copy: Record<string, [string, string]> = {
  skim: ['通读全剧', '梳理人物关系、主要转折和需要跨集核对的线索。'],
  read: ['分批细读', '核对每集的人物、场景和事件。相邻集只作参考。'],
  source: ['全剧整理', '合并重复的人物和场景，核对剧情线索，整理成可审阅的大纲。'],
  blueprint: ['设计改编方向', '根据已确认的原剧理解，设计海外语境下的人物关系、场景和关键转折。'],
  outline: ['展开分集大纲', '按统一设定改编每集剧情，核对前后集如何衔接。'],
  plan: ['核对蓝本', '检查改编设定是否一致，剧情、伏笔和揭晓时机是否衔接。'],
  reduce: ['分析删集影响', '检查连续删除后可能断开的剧情、人物动机和伏笔。'],
  write: ['分批写作', '各批按蓝本逐集写作。已保存的集数可以先阅读。'],
  check: ['集中核对', '对照蓝本检查每集首尾、跨集矛盾和伏笔回收。'],
  revise: ['统一修订', '结合全剧核对本轮修改，整理关联变化和批注答复。'],
}
const after = {
  understand: '完成后请先核对人物与场景，再审阅剧情。',
  design: '完成后请对照原剧审阅蓝本。确认前不会开始写作。',
  reduce: '完成后请审阅删集范围和影响。确认前不会删集。',
  write: '写完后会自动核对集间承接。',
  check: '核对后可查看问题或准备交付。',
  revise: '完成后可对照变化，再决定是否确认。',
}
function configText(config?: Progress['config']) {
  if (!config) return '本轮配置未记录'
  const model = config.model || '跟随内核配置'
  const effort = config.effort ? ' · ' + config.effort : ''
  return `${engines[config.engine]} · ${model}${effort} · 每批 ${config.size} 集 · 并发 ${config.limit}`
}
function useClock() {
  const [now, set] = useState(Date.now)
  useEffect(() => {
    const id = setInterval(() => set(Date.now()), 1000)
    return () => clearInterval(id)
  }, [])
  return now
}

export function RevisionStatus({ started, count }: { started?: number; count: number }) {
  const now = useClock()
  return (
    <div className="notice">
      <strong>{count ? '正在核对 ' + count + ' 项修改与意见' : '正在执行获批修订方案'}</strong>{' '}
      {started && <span className="clock">· 已用 {elapsed(now - started)}</span>}
      <div>
        {copy.revise[1]}
        {after.revise}取消修订会保留方案和草稿。
      </div>
    </div>
  )
}

function Meter({ data, task, now }: { data: Production; task: Progress; now: number }) {
  const step = task.step!
  const writing = step.kind === 'write'
  const rows = writing ? [] : batches(data, step)
  const saved = rows.filter((r) => r.unit?.finished)
  const done = writing ? data.saved.length : saved.reduce((s, r) => s + r.numbers.length, 0)
  const total = writing
    ? data.map!.filter((m) => m.no !== null).length
    : rows.reduce((s, r) => s + r.numbers.length, 0)
  const remaining = writing ? total - done : rows.length - saved.length
  const eta = estimate(step, remaining, now)
  const current = step.units.filter((u) => !u.finished && !u.waiting && !u.failed)
  return (
    <div className="meter">
      <div className="progressRow" role="status">
        <strong>
          已{writing ? '保存' : '完成'} {done} / {total} 集
        </strong>
        {!writing && (
          <span>
            {saved.length} / {rows.length} 批
          </span>
        )}
        {eta && <span className="right">{eta}</span>}
        {writing && current.some((u) => u.retry) && <span className="right">正在补正结果</span>}
      </div>
      <progress aria-label={copy[step.kind][0]} value={done} max={total} />
      <div className="progressRow">
        {current.length > 0 && (
          <span>
            {writing ? '正在写作 · 新第 ' : '正在处理 · 原第 '}
            {ranges(
              current
                .flatMap((u) =>
                  writing ? [data.map!.find((m) => m.original === u.episodes[0])!.no!] : u.episodes,
                )
                .sort((a, b) => a - b),
            )}{' '}
            集
          </span>
        )}
        <span className="clock">
          执行中 {current.length} · 并发上限 {step.limit}
          {step.reduced ? '（已降速）' : ''}
        </span>
      </div>
    </div>
  )
}

export function ProgressPanel({ data, run, busy }: { data: Production; run: Run; busy: boolean }) {
  const [stopping, stop] = useState(false)
  const now = useClock()
  const desk = useAssistant()
  const task = data.run!
  const step = task.step
  const path = steps[task.phase]
  const kind = step?.kind
  const index = kind ? path.indexOf(kind) : -1
  const detail = kind && copy[kind]
  const multiple = kind === 'read' || kind === 'outline' || kind === 'write'
  const retry = step?.units.some((u) => u.retry && !u.finished)
  const next = task.phase === 'write' && kind === 'check' ? 'check' : task.phase
  const rows = step && multiple && kind !== 'write' ? batches(data, step) : []
  const failed =
    kind === 'write'
      ? data
          .map!.filter(
            (m) =>
              m.no !== null &&
              !data.saved.includes(m.no) &&
              step?.units.findLast((u) => u.episodes[0] === m.original)?.failed,
          )
          .map((m) => m.no!)
      : []
  if (task.error)
    return (
      <div className="alert" role="alert">
        <strong>
          {task.label}未完成{detail ? ' · ' + detail[0] : ''}
        </strong>
        {task.error.startsWith('单集正文未通过') && failed.length ? (
          <div>第 {ranges(failed)} 集未交付有效正文。继续处理时只补缺集，无需修改蓝本。</div>
        ) : (
          <div>已保存的结果仍在。继续时会复用同一版本的有效结果。</div>
        )}
        {/\b(429|503)\b/.test(task.error) && (
          <div>
            模型请求受限或服务繁忙。可以降低并发或更换模型，保存后再继续。 <SettingsButton label="调整设置" />
          </div>
        )}
        <button
          className="link"
          disabled={desk.busy}
          onClick={() => {
            const reason = /\b(429|503)\b/.test(task.error!)
              ? '模型请求受限或繁忙。'
              : task.error!.startsWith('单集正文未通过')
                ? '单集正文未通过。'
                : ''
            desk.askAbout(
              task.label +
                '未完成。' +
                reason +
                (failed.length ? '涉及第 ' + ranges(failed) + ' 集。' : '') +
                '目前已保存 ' +
                data.saved.length +
                ' 集正文。我该怎样继续？',
            )
          }}
        >
          询问助手如何继续
        </button>
        <ReportFailure episodes={failed} />
        <details>
          <summary>查看失败原因</summary>
          {task.error}
        </details>
      </div>
    )
  return (
    <section className="taskPanel" aria-label={task.label + '进度'}>
      <div className="progressRow">
        <h2>
          {task.label}
          {detail && detail[0] !== task.label ? ' · ' + detail[0] : ''}
        </h2>
        <span className="clock">
          <Clock3 /> 已用 {elapsed(now - task.started)}
        </span>
        <button className="right" disabled={busy} onClick={() => stop(true)}>
          停止任务
        </button>
      </div>
      {!multiple && (
        <div className="taskDetail" role="status">
          {detail?.[1] ?? '正在连接 Agent，准备本轮资料。'}
          {retry && '正在补正。'}
        </div>
      )}
      {multiple && <Meter data={data} task={task} now={now} />}
      {!!failed.length && <div role="status">第 {ranges(failed)} 集暂未通过，已保留其他集。</div>}
      {step?.cooldown && step.cooldown.until > now && (
        <div role="status">
          {step.cooldown.code === '429' ? '请求受限' : '服务繁忙'}（{step.cooldown.code}） ·{' '}
          {Math.ceil((step.cooldown.until - now) / 1000)} 秒后恢复调度 · 工作台重试最多 2 次
        </div>
      )}
      <details className="taskMore">
        <summary>运行详情</summary>
        {path.length > 1 && (
          <ol className="stepPath">
            {path.map((key, i) => (
              <li
                key={key}
                aria-current={i === index ? 'step' : undefined}
                className={i < index ? 'done' : i === index ? 'running' : 'queued'}
              >
                <span>{i < index ? <Check aria-label="已完成" /> : i + 1}</span>
                {copy[key][0]}
              </li>
            ))}
          </ol>
        )}

        {multiple && <p>{detail?.[1]}</p>}
        {task.config && (
          <div className="runConfig">
            本轮执行配置　{configText(task.config)}
            {step?.runtime && <div>会话反馈　{step.runtime}</div>}
          </div>
        )}
        {!!rows.length && step && (
          <ul className="batchGrid">
            {rows.map(({ numbers, unit }) => (
              <li
                key={numbers[0]}
                className={!unit || unit.waiting ? 'queued' : unit.finished ? 'done' : 'running'}
              >
                <b>原第 {ranges(numbers)} 集</b>
                <span>
                  {unit?.failed
                    ? '未完成'
                    : !unit || unit.waiting
                      ? '待处理'
                      : unit.reused
                        ? '已复用'
                        : unit.finished
                          ? '已完成'
                          : unit.retry
                            ? '补正中'
                            : step.kind === 'read'
                              ? '细读中'
                              : '改编中'}
                </span>
              </li>
            ))}
          </ul>
        )}
        <div className="progressRow tail">
          <span>{after[next]}</span>
          {task.activity && (
            <span className="right clock">
              最近收到 Agent 响应 ·{' '}
              {now - task.activity < 10000 ? '刚刚' : elapsed(now - task.activity) + ' 前'}
            </span>
          )}
        </div>
        <small>可以关闭页面，任务会在本机继续。请保持电脑和工作台服务运行。</small>
      </details>
      {stopping && (
        <Dialog close={() => stop(false)} busy={busy}>
          <h2>停止{task.label}？</h2>
          <p>已保存的结果会保留。正在处理的部分可能需要重新执行。</p>
          <div className="flex">
            <button onClick={() => stop(false)}>继续等待</button>
            <button
              className="danger"
              onClick={async () => {
                stop(false)
                await run({ type: 'stop' })
              }}
            >
              确认停止
            </button>
          </div>
        </Dialog>
      )}
    </section>
  )
}
