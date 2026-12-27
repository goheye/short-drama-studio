import type { ProjectSession } from '../projects/useProjects.ts'
import { useFeedbackEpisode } from '../feedback/Feedback.tsx'
import { ManuscriptReview } from './ManuscriptReview.tsx'
import { Polish } from '../assistant/Polish.tsx'
import { useAssistant } from '../assistant/Assistant.tsx'
import { useEffect, useState, useRef, useMemo } from 'react'
import { ArrowLeft, ArrowRight, ListChecks, Check, Copy, PenLine } from 'lucide-react'
import type { ExecutionRecord, Manuscript, View, Version } from '../../../shared/domain/model.ts'
import { parseBody, sceneBlocks, serialize, sliceTokens, type Token } from '../../../shared/domain/body.ts'
import { ProgressPanel } from '../progress/ProgressPanel.tsx'
import { Dialog } from '../../shared/Dialog.tsx'
import { engines } from '../../../shared/contracts/settings.ts'

import { BodyEditor } from './BodyEditor.tsx'
import type { Run } from '../../shared/Run.ts'
function executionText(execution?: ExecutionRecord) {
  if (!execution) return '生成来源未记录'
  return (
    execution.runtime ??
    `${engines[execution.engine]} · ${execution.model || '跟随内核配置'}${execution.effort ? ' · ' + execution.effort : ''}`
  )
}
function formats(rows: Token[][]) {
  return { 'text/plain': serialize(rows, 'plain'), 'text/html': serialize(rows, 'html') }
}
export function Script({
  view,
  position,
  plan,
  run,
  busy,
  error,
  deliver,
  archived = false,
}: {
  view: View
  position: ProjectSession['scriptPosition']
  plan: Version
  run: Run
  busy: boolean
  error: string
  deliver: () => void
  archived?: boolean
}) {
  const data = view.production!,
    count = archived ? data.archived?.find((a) => a.plan === plan.id)?.saved.length : data.saved.length
  const bookmark = 'script-focus:' + view.id + ':' + plan.id
  const [scripts, set] = useState<Manuscript[]>([]),
    [edit, choose] = useState<Manuscript>(),
    [msg, notify] = useState(''),
    [fallback, manual] = useState(''),
    [focus, mark] = useState(() => Number(sessionStorage.getItem(bookmark))),
    [outline, showOutline] = useState(false),
    [issues, showIssues] = useState(false)
  const container = useRef<HTMLDivElement>(null)
  const all = plan.map!.filter((m) => m.no !== null)
  const pending = data.run && !data.run.error
  useEffect(() => {
    let live = true
    fetch('/api/projects/' + view.id + '/scripts/' + plan.id)
      .then(async (r) => {
        if (!r.ok) throw Error()
        const next = await r.json()
        if (live) {
          set(next)
          mark((previous) =>
            next.some((m: Manuscript) => m.no === previous) ? previous : (next[0]?.no ?? 0),
          )
        }
      })
      .catch(() => {
        if (live) notify('读取正文失败，请刷新。')
      })
    return () => {
      live = false
    }
  }, [plan.id, count, view.serial, view.id])
  useEffect(() => {
    if (!msg) return
    const id = setTimeout(() => notify(''), 3200)
    return () => clearTimeout(id)
  }, [msg])
  const a = useAssistant()
  useEffect(() => {
    a.locate(focus ? '第 ' + focus + ' 集' : '正式写作')
  }, [focus])
  const s = scripts.find((m) => m.no === focus)
  useFeedbackEpisode(s?.no)
  const rows = useMemo(() => (s ? parseBody(s.text, plan.items) : []), [s, plan.items])
  const blocks = useMemo(() => sceneBlocks(rows), [rows])
  const index = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!focus) return
    sessionStorage.setItem(bookmark, String(focus))
    index.current
      ?.querySelector('.selected')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest', container: 'nearest' } as ScrollIntoViewOptions)
  }, [focus, bookmark])
  function openEpisode(no: number) {
    showIssues(false)
    mark(no)
    requestAnimationFrame(() => window.scrollTo(0, 0))
  }
  const problemCount = data.problems?.length ?? 0
  const available = new Set(scripts.map((m) => m.no))
  const pager = (
    <div className="flex turnPage">
      <button disabled={!available.has(focus - 1)} onClick={() => openEpisode(focus - 1)}>
        <ArrowLeft />
        上一集
      </button>
      <button disabled={!available.has(focus + 1)} onClick={() => openEpisode(focus + 1)}>
        下一集
        <ArrowRight />
      </button>
    </div>
  )
  async function copy(tokens: Token[][]) {
    try {
      await navigator.clipboard.write([
        new ClipboardItem(
          Object.fromEntries(
            Object.entries(formats(tokens)).map(([type, s]) => [type, new Blob([s], { type })]),
          ),
        ),
      ])
      notify('已复制正文')
    } catch {
      try {
        await navigator.clipboard.writeText(serialize(tokens, 'plain'))
        notify('已复制纯文本正文')
      } catch {
        manual(serialize(tokens, 'plain'))
      }
    }
  }
  function selection(e: React.ClipboardEvent) {
    const sel = getSelection()
    if (!sel || !sel.rangeCount || sel.isCollapsed || edit) return
    const range = sel.getRangeAt(0),
      selected: Token[][] = []
    let lastRow = -1
    for (const el of container.current!.querySelectorAll<HTMLElement>('.copytext')) {
      if (!range.intersectsNode(el)) continue
      function offset(node: Node, i: number, fallback: number) {
        if (!el.contains(node)) return fallback
        const prefix = document.createRange()
        prefix.selectNodeContents(el)
        prefix.setEnd(node, i)
        return prefix.toString().length
      }
      const from = offset(range.startContainer, range.startOffset, 0),
        to = offset(range.endContainer, range.endOffset, el.textContent!.length)
      if (to > from) {
        const { row, tokens } = blocks[Number(el.dataset.block)][Number(el.dataset.pi)]
        const part = sliceTokens(tokens, from, to)
        if (lastRow === row) selected.at(-1)!.push(...part)
        else selected.push(part)
        lastRow = row
      }
    }
    if (selected.length) {
      e.preventDefault()
      for (const [k, s] of Object.entries(formats(selected))) e.clipboardData.setData(k, s)
    }
  }
  const ready = data.checked && !data.problems?.length
  const actions = (
    <div className={s ? 'flex scriptActions' : 'stageTools scriptActions'}>
      <h1>{archived ? '历史剧本' : '剧本'}</h1>
      <span className="tag" title={`蓝本 V${plan.number} · 已保存 ${count} / ${all.length} 集`}>
        <span className="fullStatus">
          蓝本 V{plan.number} · 已保存 {count} / {all.length} 集
        </span>
        <span className="shortStatus">
          V{plan.number} · {count}/{all.length}
        </span>
      </span>
      {!archived && ready && (
        <div
          className="notice checkedStatus"
          title={
            data.editedAfterCheck ? '结构已校验，可按需再次核对承接。' : '可以抽查、手动调整或直接交付。'
          }
        >
          <span className="fullStatus">{data.editedAfterCheck ? '核对后已修改' : '已完成集中核对'}</span>
          <span className="shortStatus">{data.editedAfterCheck ? '核对后有改动' : '已核对'}</span>
        </div>
      )}
      <span className="right" />
      {!archived && (problemCount > 0 || !!data.resolved?.length) && (
        <button className={problemCount ? 'issueButton' : ''} onClick={() => showIssues(true)}>
          <ListChecks />
          {problemCount ? '待核对 ' + problemCount + ' 项' : '已核实 ' + data.resolved?.length + ' 项'}
        </button>
      )}

      {!archived &&
        !pending &&
        (count! < all.length ? (
          <button disabled={busy} className="primary" onClick={() => run({ type: 'write' })}>
            {count || data.run?.error ? '继续处理剩余 ' + (all.length - count!) + ' 集' : '开始正式写作'}
          </button>
        ) : (
          <>
            <button disabled={busy} onClick={() => run({ type: 'check' })}>
              核对承接
            </button>
            <button disabled={!ready} className="primary" onClick={deliver}>
              查看交付 <ArrowRight />
            </button>
          </>
        ))}
    </div>
  )
  return (
    <>
      {!s && actions}
      {!archived && (
        <>
          {data.run && <ProgressPanel key={data.run.key} data={data} run={run} busy={busy} />}
          {issues && (
            <Dialog close={() => showIssues(false)} busy={busy}>
              <div className="issueList">
                <h2>承接核对 · 待处理 {problemCount} 项</h2>
                {error && <div className="alert">{error}</div>}
                {problemCount > 0 && <p>修改后请重新核对。若确认是误报，可记录保留依据。</p>}
                {data.problems?.map((p, i) => (
                  <section key={p}>
                    <div className="flex">
                      <strong>问题 {i + 1}</strong>
                      {[...new Set(Array.from(p.matchAll(/第\s*(\d+)\s*集/g), (m) => Number(m[1])))]
                        .filter((n) => available.has(n))
                        .map((n) => (
                          <button key={n} onClick={() => openEpisode(n)}>
                            查看第 {n} 集<ArrowRight />
                          </button>
                        ))}
                    </div>
                    <p>{p}</p>
                    {data.checked && !pending && (
                      <details>
                        <summary>核实属于误报，保留当前写法</summary>
                        <form
                          onSubmit={(e) => {
                            e.preventDefault()
                            void run({
                              type: 'resolve',
                              no: i + 1,
                              text: String(new FormData(e.currentTarget).get('reason')),
                            })
                          }}
                          className="flex"
                        >
                          <input name="reason" required maxLength={4000} placeholder="填写与蓝本相符的依据" />
                          <button disabled={busy}>记录判断</button>
                        </form>
                      </details>
                    )}
                  </section>
                ))}
                {!!data.resolved?.length && (
                  <details>
                    <summary>已人工核实 · {data.resolved.length}</summary>
                    {data.resolved.map((r, i) => (
                      <p key={i}>
                        {r.problem}　保留依据 · {r.reason}
                      </p>
                    ))}
                  </details>
                )}
              </div>
            </Dialog>
          )}
        </>
      )}
      {!!msg && (
        <div className="toast" role="status">
          {msg}
        </div>
      )}
      {!scripts.length && !pending && !data.run?.error && (
        <article className="paper pad prep">
          <h2>蓝本已确认</h2>
          <p>按已确认的蓝本展开动作、神态、对白和镜头。写完一集就能查看，全部保存后自动核对承接与伏笔。</p>
        </article>
      )}
      {s && (
        <ManuscriptReview
          {...{
            actions,
            position,
            project: view.id,
            s,
            plan,
            run,
            archived,
            scripts,
            blocks,
            container,
            selection,
            copy,
            openEpisode,
            error,
            pager,
          }}
          disabled={!!pending || busy}
          directory={
            <div ref={index} className="indexList">
              {all.map((m) => (
                <button
                  key={m.no}
                  className={'entry ' + (m.no === focus ? 'selected' : '')}
                  disabled={!available.has(m.no!)}
                  aria-current={m.no === focus ? 'page' : undefined}
                  onClick={() => openEpisode(m.no!)}
                >
                  第 {m.no} 集 {available.has(m.no!) ? <Check /> : <small>待完成</small>}
                </button>
              ))}
            </div>
          }
        >
          <div className="flex manuscriptHead">
            <h2>第 {s.no} 集</h2>
            <small>
              原第 {s.original} 集{s.manual && ' · 已手改'}
            </small>
            <button onClick={() => showOutline(true)}>大纲与来源</button>
            <small>
              {blocks.length} 场 · {rows.flat().filter((t) => t.kind === 'dialogue').length} 句对白
            </small>
            {!archived && (
              <>
                <button disabled={!!pending || busy} className="right" onClick={() => choose(s)}>
                  <PenLine />
                  编辑
                </button>
                <button className="primary" onClick={() => copy(rows)}>
                  <Copy />
                  复制整集
                </button>
              </>
            )}
          </div>
          {outline && (
            <Dialog close={() => showOutline(false)}>
              <h2>本集大纲与写作信息</h2>
              <div className="flex">
                <small className="provenance">
                  最近完成的写作任务 ·{' '}
                  {executionText(data.executions?.filter((e) => e.phase === 'write').at(-1))}
                </small>
              </div>

              <p>{plan.items.find((e) => e.id === 'e' + s.original)?.text}</p>

              <small className="copyHint">
                选一句对白或一段描述可引用、试写。可跨段复制，部分台词会带上说话人和完整台词。
              </small>
            </Dialog>
          )}
          {!archived && (
            <>
              {' '}
              <Polish
                key={s.no}
                script={s}
                plan={plan}
                root={container}
                run={run}
                disabled={!!pending || busy || !!edit}
              />
            </>
          )}
        </ManuscriptReview>
      )}
      {edit && (
        <BodyEditor
          script={edit}
          plan={plan}
          run={run}
          close={() => choose(undefined)}
          error={error}
          busy={busy}
        />
      )}
      {fallback && (
        <Dialog close={() => manual('')}>
          <h2>请手动复制正文</h2>
          <textarea readOnly value={fallback} autoFocus onFocus={(e) => e.currentTarget.select()} />
        </Dialog>
      )}
    </>
  )
}
