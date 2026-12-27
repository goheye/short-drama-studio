import type { ProjectSession } from '../projects/useProjects.ts'
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import {
  AudioLines,
  Bookmark,
  Copy,
  CornerUpLeft,
  List,
  PanelRight,
  PenLine,
  UserRound,
  X,
} from 'lucide-react'
import type { Manuscript, Version } from '../../../shared/domain/model.ts'
import { parseBody, sceneBlocks, serialize, type Token } from '../../../shared/domain/body.ts'
import { StageSearch } from '../../shared/StageSearch.tsx'
import { Dialog } from '../../shared/Dialog.tsx'
import type { Run } from '../../shared/Run.ts'
import { useAssistant } from '../assistant/Assistant.tsx'
import { Render } from './Render.tsx'

type Props = {
  s: Manuscript
  project: string
  position: ProjectSession['scriptPosition']
  plan: Version
  scripts: Manuscript[]
  blocks: ReturnType<typeof sceneBlocks>
  run: Run
  archived: boolean
  disabled: boolean
  error: string
  container: RefObject<HTMLDivElement | null>
  selection: (e: React.ClipboardEvent) => void
  copy: (tokens: Token[][]) => void
  openEpisode: (no: number) => void
  actions: ReactNode
  children: ReactNode
  directory: ReactNode
  pager: ReactNode
}
type Pin = { no: number; revision: number; row: number; note: string }
type Edit = { before: Manuscript; row: number; after: string }
const plain = (tokens: Token[]) => tokens.map((t) => t.text).join('')
const number = (n: number) => String(n).padStart(2, '0')

export function ManuscriptReview({
  s,
  position,
  project,
  plan,
  scripts,
  blocks,
  run,
  archived,
  disabled,
  error,
  container,
  selection,
  copy,
  openEpisode,
  actions,
  children,
  directory,
  pager,
}: Props) {
  const desk = useAssistant()
  const media = useMemo(() => matchMedia(desk.open ? '(max-width:1130px)' : '(max-width:979px)'), [desk.open])
  const [narrow, setNarrow] = useState(media.matches)
  const [index, setIndex] = useState('场次')
  const [drawer, setDrawer] = useState('')
  const [side, tab] = useState(innerWidth >= 1180 ? '资料' : '')
  const left = narrow ? drawer : index
  const nav = narrow ? setDrawer : setIndex
  useLayoutEffect(() => {
    function adjust() {
      setNarrow(media.matches)
      setDrawer('')
      if (media.matches) tab('')
    }
    adjust()
    media.addEventListener('change', adjust)
    return () => media.removeEventListener('change', adjust)
  }, [media])
  const [person, filter] = useState(''),
    [active, select] = useState(''),
    [query, search] = useState('')
  const [hit, focus] = useState<{ row: number; scene?: number }>(),
    [scene, track] = useState(0),
    [progress, measure] = useState(0)
  const [emphasis, emphasize] = useState(false)
  const [pins, pin] = useState<Pin[]>([]),
    [edits, record] = useState<Edit[]>([])
  const [draft, edit] = useState<{ row: number; text: string; base: Manuscript; note: boolean }>()
  const [origin, remember] = useState<{ no: number; top: number }>()
  const next = useRef<{ row?: number; scene?: number; top?: number }>({})
  const info = useRef<HTMLDivElement>(null)
  const parts = useMemo(
    () =>
      blocks.flatMap((block, i) => block.map((part) => ({ ...part, scene: i, text: plain(part.tokens) }))),
    [blocks],
  )
  const lines = useMemo(
    () =>
      parts.flatMap((p) =>
        p.tokens
          .filter((t) => t.kind === 'dialogue')
          .map((t) => ({ ...p, words: t.text.slice(1, -1), id: t.id })),
      ),
    [parts],
  )
  const roles = plan.items
    .filter((it) => it.group !== 'episodes')
    .filter((it) => it.group === 'people' && parts.some((p) => p.tokens.some((t) => t.id === it.id)))
  const id = active || roles[0]?.id || parts[0].tokens[0].id
  const item = plan.items.find((it) => it.id === id)
  const mentions = parts.filter((p) => p.tokens.some((t) => t.id === id))
  const matches = parts.filter((p) => p.text.toLowerCase().includes(query.trim().toLowerCase()))
  const citations = useMemo(() => {
    const found = new Map<string, { no: number; row: number; scene: number; text: string }[]>()
    for (const script of scripts) {
      const seen = new Set<string>()
      sceneBlocks(parseBody(script.text, plan.items)).forEach((block, scene) =>
        block.forEach(({ tokens, row }) => {
          for (const t of tokens) {
            if (!t.id || seen.has(t.id)) continue
            seen.add(t.id)
            if (!found.has(t.id)) found.set(t.id, [])
            found.get(t.id)!.push({ no: script.no, row, scene, text: plain(tokens) })
          }
        }),
      )
    }
    return found
  }, [scripts, plan.items])
  const refs = id ? (citations.get(id) ?? []) : []
  function display(name: string) {
    if (name && desk.open) desk.panel(false)
    tab(name)
    if (narrow && name) nav('')
    if (info.current) info.current.scrollTop = 0
  }
  function inspect(key: string) {
    select(key)
    display('资料')
  }
  function jump(row: number, no = s.no, scene?: number) {
    remember({ no: s.no, top: container.current!.scrollTop })
    if (no !== s.no) {
      next.current = { row, scene }
      openEpisode(no)
    } else locate(row, scene)
    if (narrow) {
      nav('')
      tab('')
    }
  }
  function locate(row: number, scene?: number) {
    const scope = scene === undefined ? '' : '[data-scene="' + scene + '"]'
    const el = container.current?.querySelector<HTMLElement>(scope + '[data-row="' + row + '"]')
    if (el) el.scrollIntoView({ block: 'center', container: 'nearest' } as ScrollIntoViewOptions)
    focus({ row, scene })
  }
  function goBack() {
    if (!origin) return
    if (origin.no !== s.no) {
      next.current = { top: origin.top }
      openEpisode(origin.no)
    } else container.current!.scrollTop = origin.top
    focus(undefined)
    remember(undefined)
  }
  function scroll() {
    const el = container.current!
    const edge = el.getBoundingClientRect().top + 100
    const sections = Array.from(el.querySelectorAll('.passage'))
    track(
      Math.max(
        0,
        sections.findLastIndex((e) => e.getBoundingClientRect().top <= edge),
      ),
    )
    measure(Math.round((el.scrollTop / Math.max(1, el.scrollHeight - el.clientHeight)) * 100))
  }
  useLayoutEffect(() => {
    const el = container.current!
    return () => {
      if (!archived)
        position.current = { project, version: plan.id, no: s.no, revision: s.revision, top: el.scrollTop }
    }
  }, [project, plan.id, s.no, s.revision, archived, position])
  useLayoutEffect(() => {
    const saved = position.current
    if (
      !archived &&
      saved?.project === project &&
      saved.version === plan.id &&
      saved.no === s.no &&
      saved.revision === s.revision
    )
      next.current = { top: saved.top }
  }, [])
  useLayoutEffect(() => {
    const dest = next.current
    next.current = {}
    search('')
    setDrawer('')
    setIndex((old) => (old === '搜索' ? '场次' : old))
    filter('')
    focus(undefined)
    container.current!.scrollTop = dest.top ?? 0
    if (dest.row !== undefined) locate(dest.row, dest.scene)
    scroll()
  }, [s.no])
  function start(row: number, note = false) {
    const text = note
      ? (pins.find((p) => p.no === s.no && p.revision === s.revision && p.row === row)?.note ?? '')
      : plain(parseBody(s.text, plan.items)[row])
    edit({ base: s, row, text, note })
  }
  async function save() {
    if (!draft || draft.base.revision !== s.revision || draft.base.no !== s.no) return
    const { row, text, note } = draft
    if (note) {
      pin([
        ...pins.filter((p) => p.no !== s.no || p.row !== row || p.revision !== s.revision),
        { row, note: text, no: s.no, revision: s.revision },
      ])
      display('待核')
    } else {
      const rows = parseBody(s.text, plan.items).map(plain)
      rows[row] = text.trim()
      const after = rows.join('\n\n')
      if (!(await run({ type: 'save', no: s.no, revision: s.revision, text: after }))) return
      record([{ row, before: s, after: serialize(parseBody(after, plan.items), 'plain') }, ...edits])
      display('修改')
    }
    edit(undefined)
  }
  const right = side && !desk.open
  function card(p: Pin) {
    const fresh = p.revision === s.revision
    return (
      <div className="flagCard" key={p.revision + '-' + p.row}>
        <strong>
          <Bookmark /> 第 {p.row + 1} 行{!fresh && ' · 旧稿'}
        </strong>
        <p>{p.note}</p>
        {fresh && (
          <blockquote>
            {parts
              .filter((x) => x.row === p.row)
              .map((x) => x.text)
              .join('')}
          </blockquote>
        )}
        <div className="flex">
          {fresh && (
            <>
              <button onClick={() => jump(p.row)}>定位</button>
              {!archived && (
                <button className="primary" disabled={disabled} onClick={() => start(p.row)}>
                  改这句
                </button>
              )}
            </>
          )}
          <button onClick={() => pin(pins.filter((x) => x !== p))}>已核</button>
        </div>
      </div>
    )
  }
  const current = pins.filter((p) => p.no === s.no && p.revision === s.revision)
  const changes = edits.filter((e) => e.before.no === s.no)
  return (
    <div className="scriptLayout">
      <div className="stageTools readControls">
        <StageSearch
          aria-label="搜索本集"
          placeholder="搜索本集"
          value={query}
          onChange={(e) => {
            search(e.target.value)
            if (narrow) tab('')
            nav(e.target.value ? '搜索' : narrow ? '' : '场次')
          }}
          onFocus={() => {
            if (query) nav('搜索')
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return
            if (e.key === 'Enter' && matches.length) {
              const m =
                matches[
                  (matches.findIndex((p) => p.row === hit?.row && p.scene === hit.scene) + 1) % matches.length
                ]
              jump(m.row, s.no, m.scene)
            }
            if (e.key === 'Escape') {
              search('')
              nav(narrow ? '' : '场次')
            }
          }}
        />
        <button
          title="审阅目录"
          aria-label="审阅目录"
          aria-expanded={!!left}
          onClick={() => {
            if (!left && narrow) tab('')
            nav(left ? '' : query ? '搜索' : '场次')
          }}
        >
          <List />
        </button>
        {pager}
        <button
          title="突出对白"
          aria-label="突出对白"
          aria-pressed={emphasis}
          onClick={() => emphasize(!emphasis)}
        >
          <AudioLines />
          突出对白
        </button>
        <button onClick={() => display('待核')}>
          <Bookmark />
          待核 {current.length}
        </button>
        <button title="资料侧栏" aria-expanded={!!right} onClick={() => display(right ? '' : '资料')}>
          <PanelRight />
        </button>
        {actions}
      </div>
      <div
        className={narrow ? 'readingDesk narrowDesk' : 'readingDesk'}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && narrow) {
            nav('')
            tab('')
          }
        }}
      >
        {left && (
          <aside className="readingIndex" aria-label="剧本目录">
            <div className="readTabs">
              {['场次', '对白', '剧集'].map((t) => (
                <button key={t} aria-pressed={t === left} onClick={() => nav(t)}>
                  {t}
                </button>
              ))}
              <button className="right" title="收起目录" onClick={() => nav('')}>
                <X />
              </button>
            </div>
            <div className="readScroll">
              {left === '剧集' && (
                <div
                  onClick={(e) => {
                    if (narrow && (e.target as HTMLElement).closest('button:enabled')) nav('')
                  }}
                >
                  {directory}
                </div>
              )}
              {left === '场次' && (
                <>
                  {blocks.map((b, i) => (
                    <button
                      className="sceneItem"
                      aria-current={scene === i ? 'location' : undefined}
                      key={i}
                      onClick={() => jump(b[0].row, s.no, i)}
                    >
                      <small>{number(i + 1)}</small>
                      <span>{b[0].tokens[0].text.slice(1, -4)}</span>
                      <small>{b[0].tokens[0].text.at(-3)}</small>
                      <small>{plain(b[0].tokens.slice(1)) || plain(b[1]?.tokens ?? [])}</small>
                    </button>
                  ))}
                  <div className="cast">
                    <small>本集人物 · 对白数</small>
                    {roles.map((r) => (
                      <button key={r.id} aria-pressed={id === r.id} onClick={() => inspect(r.id)}>
                        <UserRound />
                        {r.name}
                        <small className="right">{lines.filter((l) => l.id === r.id).length}</small>
                      </button>
                    ))}
                  </div>
                </>
              )}
              {left === '对白' && (
                <>
                  <div className="readTabs speakers">
                    <button aria-pressed={!person} onClick={() => filter('')}>
                      全部
                    </button>
                    {roles.map((r) => (
                      <button
                        key={r.id}
                        aria-pressed={person === r.id}
                        onClick={() => {
                          filter(r.id)
                          select(r.id)
                        }}
                      >
                        {r.name}
                      </button>
                    ))}
                  </div>
                  {lines
                    .filter((l) => !person || l.id === person)
                    .map((l, i) => (
                      <button className="excerpt" key={i} onClick={() => jump(l.row, s.no, l.scene)}>
                        <small>
                          {s.no}-{l.scene + 1}　{roles.find((r) => r.id === l.id)?.name}
                        </small>
                        {l.words}
                      </button>
                    ))}
                </>
              )}
              {left === '搜索' && (
                <>
                  <small>本集匹配 {matches.length} 行</small>
                  {matches.map((p, i) => (
                    <button className="excerpt" key={i} onClick={() => jump(p.row, s.no, p.scene)}>
                      <small>
                        {s.no}-{p.scene + 1} · 第 {p.row + 1} 行
                      </small>
                      {p.text}
                    </button>
                  ))}
                </>
              )}
            </div>
            <div className="flex readFoot">
              <button disabled={!origin} onClick={goBack}>
                <CornerUpLeft />
                回到原处
              </button>
              <small className="right">位置 {progress}%</small>
            </div>
          </aside>
        )}
        <div
          className={'reader' + (emphasis ? ' emphasize' : '')}
          onScroll={scroll}
          ref={container}
          onCopy={selection}
        >
          <article className="paper" key={s.no} id={'script-' + s.no}>
            {children}
            {blocks.map((block, i) => (
              <section className="passage" key={i}>
                {block.map(({ row, tokens }, j) => {
                  const flagged = current.some((p) => p.row === row)
                  return (
                    <div
                      className={
                        'manuscriptRow' +
                        (j ? '' : ' sceneLine') +
                        (hit?.row === row && (hit.scene === undefined || hit.scene === i) ? ' found' : '') +
                        (flagged ? ' flagged' : '')
                      }
                      key={j}
                      data-row={row}
                      data-scene={i}
                    >
                      <button
                        title={'标记第 ' + (row + 1) + ' 行待核'}
                        className="lineNo"
                        onClick={() => start(row, true)}
                      >
                        {flagged ? <Bookmark /> : j ? number(row + 1) : s.no + '-' + (i + 1)}
                      </button>
                      <p className="copytext" data-block={i} data-pi={j}>
                        <Render tokens={tokens} version={plan} inspect={inspect} active={id} />
                      </p>
                      {!archived &&
                        (j ? (
                          <button
                            title={'修改第 ' + (row + 1) + ' 行'}
                            className="rowEdit"
                            disabled={disabled}
                            onClick={() => start(row)}
                          >
                            <PenLine />
                          </button>
                        ) : (
                          <button
                            className="sceneCopy"
                            aria-label={'复制第 ' + s.no + ' 集第 ' + (i + 1) + ' 场'}
                            onClick={() => copy(block.map((p) => p.tokens))}
                          >
                            <Copy />
                            复制本场
                          </button>
                        ))}
                    </div>
                  )
                })}
              </section>
            ))}
            <div className="flex episodeEnd">
              <small>第 {s.no} 集完</small>
              {pager}
            </div>
          </article>
        </div>
        {right && (
          <aside className="referencePane">
            <div className="readTabs">
              {['资料', '待核', '修改'].map((t, i) => (
                <button key={t} aria-pressed={side === t} onClick={() => display(t)}>
                  {t}
                  {i > 0 && <small>{i === 1 ? current.length : changes.length}</small>}
                </button>
              ))}
              <button className="right" title="收起资料" onClick={() => display('')}>
                <X />
              </button>
            </div>
            <div className="readScroll" ref={info}>
              {side === '资料' && item && item.group !== 'episodes' && (
                <>
                  <div className="flex">
                    <h2>{item.name}</h2>
                    <small className="right">改编蓝本 V{plan.number}</small>
                  </div>
                  <p>{item.info}</p>
                  <p>{item.text}</p>
                  {current.filter((p) => mentions.some((m) => m.row === p.row)).map(card)}
                  <h4>各集首次提及 · 已保存正文</h4>
                  {refs.map((r) => (
                    <button
                      key={r.no}
                      className="excerpt timeline"
                      onClick={() => jump(r.row, r.no, r.scene)}
                    >
                      <small>
                        第 {r.no} 集{r.no === s.no ? ' · 本集' : '　查看原句'}
                      </small>
                      {r.text}
                    </button>
                  ))}
                  <div className="flex">
                    <h4>本集提及 · {mentions.length} 行</h4>
                    {item.group === 'people' && (
                      <button
                        className="right"
                        onClick={() => {
                          if (narrow) tab('')
                          nav('对白')
                          filter(item.id)
                        }}
                      >
                        <AudioLines />
                        只查此人对白
                      </button>
                    )}
                  </div>
                  {mentions.map((m, i) => (
                    <button className="excerpt" key={i} onClick={() => jump(m.row, s.no, m.scene)}>
                      <small>
                        {s.no}-{m.scene + 1} · 第 {m.row + 1} 行
                      </small>
                      {m.text}
                    </button>
                  ))}
                </>
              )}
              {side === '待核' && (
                <>
                  <p>点击行号添加待核标记。标记仅在本次审阅中保留，正文修改后请重新核实。</p>
                  {pins.filter((p) => p.no === s.no).map(card)}
                </>
              )}
              {side === '修改' && (
                <>
                  <p>本次审阅的逐行修改。整集编辑和助手润色另行保存。</p>
                  {changes.map((c, i) => (
                    <div className="flagCard" key={i}>
                      <strong>第 {c.row + 1} 行</strong>
                      <p>
                        <del>{plain(parseBody(c.before.text, plan.items)[c.row])}</del>
                      </p>
                      <p>{c.after.split('\n\n')[c.row]}</p>
                      {s.revision === c.before.revision + 1 && s.text === c.after && (
                        <button
                          disabled={disabled}
                          onClick={async () => {
                            if (
                              await run({ type: 'save', no: s.no, revision: s.revision, text: c.before.text })
                            )
                              record(edits.filter((e) => e !== c))
                          }}
                        >
                          撤销此次修改
                        </button>
                      )}
                    </div>
                  ))}
                </>
              )}
            </div>
          </aside>
        )}
      </div>
      {draft && (
        <Dialog close={() => edit(undefined)} busy={disabled && !draft.note}>
          <h2>
            第 {s.no} 集 · 第 {draft.row + 1} 行
          </h2>
          <p>
            {draft.note ? '待核说明仅在本次审阅中保留。' : '保留 @人物、场景和台词括号，保存时会校验整集。'}
          </p>
          <textarea
            autoFocus
            aria-label={draft.note ? '待核说明' : '修改原句'}
            value={draft.text}
            onChange={(e) => edit({ ...draft, text: e.target.value })}
          />
          {error && <div className="alert">{error}</div>}
          <button
            className="primary"
            disabled={
              draft.base.revision !== s.revision ||
              (!draft.note && (!draft.text.trim() || /[\r\n]/.test(draft.text)))
            }
            onClick={save}
          >
            {draft.note ? '标记待核' : '保存这句'}
          </button>
        </Dialog>
      )}
    </div>
  )
}
