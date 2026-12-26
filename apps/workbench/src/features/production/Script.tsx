import { useFeedbackEpisode } from '../feedback/Feedback.tsx'
import { Render } from './Render.tsx'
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
  plan,
  run,
  busy,
  error,
  deliver,
  archived = false,
}: {
  view: View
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
  return (
    <>
      <div className="flex title">
        <h1>{archived ? '历史剧本' : '剧本'}</h1>
        <span className="tag">
          蓝本 V{plan.number} · 已保存 {count} / {all.length} 集
        </span>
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
          {ready && (
            <div className="notice">
              {data.editedAfterCheck
                ? '集中核对后有手动调整。结构已校验，可按需再次核对承接。'
                : '已完成集中核对。可以抽查、手动调整或直接交付。'}
            </div>
          )}
        </>
      )}
      {!!msg && (
        <div className="toast" role="status">
          {msg}
        </div>
      )}
      <div className="layout scriptLayout">
        <aside className="paper">
          <div className="heading">
            <b>剧集目录</b>
          </div>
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
        </aside>
        <div className="reader" ref={container} onCopy={selection}>
          {!scripts.length && !pending && !data.run?.error && (
            <article className="paper pad prep">
              <h2>蓝本已确认</h2>
              <p>
                按已确认的蓝本展开动作、神态、对白和镜头。写完一集就能查看，全部保存后自动核对承接与伏笔。
              </p>
            </article>
          )}
          {s && (
            <article className="paper pad" key={s.no} id={'script-' + s.no}>
              <div className="flex">
                <h2>第 {s.no} 集</h2>
                <small>
                  原第 {s.original} 集{s.manual && ' · 已手改'}
                </small>
                {pager}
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
              <div className="flex">
                <small className="provenance">
                  最近完成的写作任务 ·{' '}
                  {executionText(data.executions?.filter((e) => e.phase === 'write').at(-1))}
                </small>
              </div>
              <details>
                <summary>对照本集大纲</summary>
                <p>{plan.items.find((e) => e.id === 'e' + s.original)?.text}</p>
              </details>
              {!archived && (
                <>
                  <small className="copyHint">
                    选一句对白或一段描述可引用、试写。可跨段复制，部分台词会带上说话人和完整台词。
                  </small>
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
              {blocks.map((block, i) => (
                <section className="passage" key={i}>
                  {!archived && (
                    <button
                      className="link sceneCopy"
                      aria-label={'复制第 ' + s.no + ' 集第 ' + (i + 1) + ' 场'}
                      onClick={() => copy(block.map((part) => part.tokens))}
                    >
                      <Copy />
                      复制本场
                    </button>
                  )}
                  {block.map(({ tokens }, j) => (
                    <p className="copytext" data-block={i} data-pi={j} key={j}>
                      <Render tokens={tokens} version={plan} />
                    </p>
                  ))}
                </section>
              ))}
              <div className="flex episodeEnd">
                <small>第 {s.no} 集完</small>
                {pager}
              </div>
            </article>
          )}
        </div>
      </div>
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
