import type { ProjectSession } from '../projects/useProjects.ts'
import { useFeedbackEpisode } from '../feedback/Feedback.tsx'
import { ReviewDirectory } from './ReviewDirectory.tsx'
import { useAssistant } from '../assistant/Assistant.tsx'
import { changed } from '../../../shared/domain/model.ts'
import { useLayoutEffect, useEffect, useRef, useState, type ReactNode } from 'react'
import { FileText, GitBranch, MessageSquare, PenLine, Plus } from 'lucide-react'
import {
  groups,
  labelOf,
  preview,
  type Action,
  type Draft,
  type Version,
  type Group,
  type Item,
} from '../../../shared/domain/model.ts'
import type { pinyin as Pinyin } from 'pinyin-pro'
import type { Episode } from '../../../shared/contracts/word.ts'

import { Dialog } from '../../shared/Dialog.tsx'
function spelling(name: string, pinyin: typeof Pinyin) {
  if (
    !/^[\u4e00-\u9fff]{2,4}$/.test(name) ||
    /阿姨|父亲|母亲|店主|摊主|奶奶|妈妈|爸爸|弟弟|姐姐|哥哥|妹妹|经理|医生|老板|司机|顾客|警官|工人|员工|店员|助理|服务员|亲戚|保安|先生|女士|路人|奶奶|家人|邻居|老人|女孩|男孩|妻子|丈夫|护士|太太|大爷|大妈|大姐|老顾客|女主|男主|^老.|^小.|叔叔|伯伯|老太|工头/.test(
      name,
    )
  )
    return name
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
  const [first, ...rest] = pinyin(name, { toneType: 'none', type: 'array', mode: 'surname' })
  return cap(first) + ' ' + cap(rest.join(''))
}
type Props = Pick<ProjectSession, 'readPosition' | 'resume'> & {
  solo: boolean
  searchSlot: HTMLDivElement | null
  openDirectory: () => void
  directory: boolean
  closeDirectory: () => void
  act: (action: Action) => void
  project: string
  group: Group
  focus: string
  version: Version
  draft: Draft
  original?: Version
  canEdit: boolean
  edit: (r: Item) => void
  note: (id: string) => void
  onGroup: (g: Group) => void
  onSelect: (r: Item) => void
}

export function Reader({
  solo,
  readPosition,
  resume,
  directory,
  searchSlot,
  openDirectory,
  closeDirectory,
  act,
  project,
  group,
  focus,
  version,
  draft,
  original,
  canEdit,
  edit,
  note,
  onGroup,
  onSelect,
}: Props) {
  const a = useAssistant()
  const [threadMode, threadsOnly] = useState(resume?.thread !== undefined)
  const [trail, remember] = useState<({ item: Item; offset: number } | { thread: number; offset: number })[]>(
    [],
  )
  const [romanize, setRomanize] = useState<typeof Pinyin>()
  useEffect(() => {
    if (version.stage === 'plan') void import('pinyin-pro').then(({ pinyin }) => setRomanize(() => pinyin))
  }, [project, version.stage])
  const display = (r: Item, localized: boolean) =>
    localized && r.group === 'people' && romanize ? spelling(r.name, romanize) : labelOf(r)
  const [detail, show] = useState<ReactNode>()
  const [threadIndex, pickThread] = useState(resume?.thread ?? 0)
  const [active, mark] = useState('')
  const all = preview(version, draft),
    items = all.filter((r) => r.group === group)
  const plan = version.stage === 'plan',
    ep = !threadMode && group === 'episodes'
  const selected = items.find((r) => r.id === focus) ?? items[0]
  const canAdd = !threadMode && canEdit && (group === 'people' || group === 'places')
  const here = (ep ? items.find((i) => i.id === active) : selected) ?? selected
  useFeedbackEpisode(
    ep && here ? (version.map?.find((row) => 'e' + row.original === here.id)?.no ?? undefined) : undefined,
  )
  useEffect(() => {
    a.locate(
      'V' +
        version.number +
        ' · ' +
        (threadMode ? (version.threads?.[threadIndex]?.name ?? '剧情线索') : labelOf(here) || groups[group]),
    )
  }, [here?.id, threadMode, threadIndex, version.id, group])
  // Preserve the episode under the reading edge when the assistant or comparison changes column width.
  const anchor = useRef<{ id: string; top: number } | undefined>(undefined)
  function align(id: string, top: number) {
    const row = document.getElementById('row-' + id)
    if (row) window.scrollBy(0, row.getBoundingClientRect().top - top)
  }
  useLayoutEffect(() => {
    const saved = anchor.current
    if (ep && saved) align(saved.id, saved.top)
  }, [a.open, solo, romanize])
  useLayoutEffect(() => {
    readPosition.current = () => ({
      group,
      focus,
      solo,
      thread: threadMode ? threadIndex : undefined,
      top: window.scrollY,
      episode: ep ? currentEpisode() : undefined,
    })
    return () => {
      readPosition.current = null
    }
  }, [group, focus, solo, threadMode, threadIndex, ep, readPosition])
  useLayoutEffect(() => {
    if (!resume) return
    if (resume.episode) align(resume.episode.id, resume.episode.top)
    else window.scrollTo(0, resume.top)
  }, [resume])
  function jump(r: Item, linked = true) {
    if (threadMode && linked) remember([{ thread: threadIndex, offset: window.scrollY }])
    else if (here && linked && r.group !== group) {
      const offset = document.getElementById('row-' + here.id)?.getBoundingClientRect().top ?? 0
      remember((t) => [...t, { item: here, offset }])
    } else if (!linked) remember([])
    threadsOnly(false)
    show(undefined)
    closeDirectory()
    onSelect(r)
    if (r.group === 'episodes')
      requestAnimationFrame(() => document.getElementById('row-' + r.id)?.scrollIntoView({ block: 'start' }))
    else window.scrollTo(0, 0)
  }
  function currentEpisode() {
    const nodes = Array.from(document.querySelectorAll<HTMLElement>('[data-episode]'))
    const edge =
      (document.querySelector('.workBar')?.getBoundingClientRect().bottom ?? 0) +
      (document.querySelector('.trail') ? 64 : 24)
    const current = nodes.find((n) => n.getBoundingClientRect().bottom > edge) ?? nodes.at(-1)
    if (current) return { id: current.dataset.episode!, top: current.getBoundingClientRect().top }
  }
  useLayoutEffect(() => {
    if (!ep) return
    const sync = () => {
      anchor.current = currentEpisode()
      mark(anchor.current?.id ?? '')
    }
    sync()
    window.addEventListener('scroll', sync)
    return () => window.removeEventListener('scroll', sync)
  }, [ep, version.id])
  const refs = (r: Item) => r.refs ?? []
  function textWithRefs(text: string, entries: Item[], localized: boolean) {
    const words = new Map<string, Item>()
    for (const item of entries) {
      if (item.group !== 'people' && item.group !== 'places') continue
      if (
        words.has(item.name) ||
        !item.name ||
        entries.some((i) => i.id !== item.id && 'name' in i && i.name === item.name)
      )
        continue
      words.set(item.name, item)
    }
    const keys = [...words.keys()].sort((a, b) => b.length - a.length)
    const nodes: ReactNode[] = []
    let start = 0
    for (let i = 0; i < text.length;) {
      const word = keys.find((w) => text.startsWith(w, i))
      if (!word) {
        i++
        continue
      }
      const item = words.get(word)!
      nodes.push(
        text.slice(start, i),
        <button
          className={'inline ' + item.group}
          key={i}
          onClick={() =>
            show(
              <>
                <h2>{display(item, localized)}</h2>
                <small>{item.info}</small>
                <p>{item.text}</p>
                <button onClick={() => show(undefined)}>继续阅读</button>
              </>,
            )
          }
        >
          {localized ? display(item, true) : word}
        </button>,
      )
      i += word.length
      start = i
    }
    return [...nodes, text.slice(start)]
  }
  const categoryNote = canEdit && (
    <button className="scopeNote" onClick={() => note(threadMode ? '@threads' : '@' + group)}>
      <MessageSquare />
      {threadMode ? '线索' : groups[group]}意见
      {draft.notes[threadMode ? '@threads' : '@' + group] ? ' •' : ''}
    </button>
  )
  function detailRow(r: Item) {
    const source = original?.items.find((i) => i.id === r.id)
    const same =
      source &&
      source.text === r.text &&
      source.info === r.info &&
      labelOf(source) === labelOf(r) &&
      JSON.stringify(refs(source)) === JSON.stringify(refs(r))
    const or = solo || same ? undefined : source
    const related = all.filter((i) => i.group === 'episodes' && refs(i).includes(r.id))
    const tags = refs(r)
      .map((id) => all.find((i) => i.id === id))
      .filter((i): i is Item => !!i)
    const label = display(r, plan)
    const originalNo = ep ? Number(r.id.slice(1)) : 0
    const linkedNos = ep ? [originalNo] : related.map((e) => Number(e.id.slice(1)))
    const threads =
      version.threads
        ?.map((t, i) => ({ ...t, text: draft.threadEdits?.[i] ?? t.text }))
        .filter((t) => group === 'story' || t.episodes.some((n) => linkedNos.includes(n))) ?? []
    async function raw() {
      try {
        const resp = await fetch('/api/projects/' + project + '/raw/' + originalNo)
        if (!resp.ok) throw Error()
        const data: Episode = await resp.json()
        show(
          <>
            <h2>原第 {originalNo} 集 · 输入原文</h2>
            {data.lines.map((l, i) => (
              <blockquote key={i}>
                {(i === 0 || data.lines[i - 1].part !== l.part) && (
                  <small>{l.part ? '原第 ' + l.part + ' 段' : '原文'}</small>
                )}
                <p>{l.text}</p>
              </blockquote>
            ))}
          </>,
        )
      } catch {
        show(<p>原文读取失败，请重试。</p>)
      }
    }
    return (
      <article className="paper" key={r.id} id={'row-' + r.id} data-episode={ep ? r.id : undefined}>
        <div className="pad">
          <div className="flex head">
            {!ep && (
              <div className="recordMast">
                <strong>{groups[group]}</strong>
                <h2>{label}</h2>
                <small>{r.info}</small>
              </div>
            )}
            {ep && <h2>{label}</h2>}
            {ep && source && !or && <small>原第 {originalNo} 集</small>}
            {!canEdit && (
              <button
                className="right"
                onClick={() => a.add(version.stage, version.id, { key: r.id, title: label, after: r.text })}
              >
                <MessageSquare />
                引用讨论
              </button>
            )}
            {canEdit && (
              <div className="flex right">
                <button onClick={() => edit(r)}>
                  <PenLine />
                  编辑
                </button>
                <button
                  onClick={() =>
                    a.add(
                      version.stage,
                      version.id,
                      changed(version, draft).find((c) => c.key === r.id) ?? {
                        key: r.id,
                        title: label,
                        after: r.text,
                      },
                    )
                  }
                >
                  <MessageSquare />
                  {draft.edits[r.id] ? '添加修改到会话' : '引用讨论'}
                </button>
                {!ep && categoryNote}
                {canAdd && (
                  <button className="link" onClick={add}>
                    <Plus />
                    补充
                  </button>
                )}
              </div>
            )}
          </div>
          <div className={or ? 'pair' : ''}>
            {or && (
              <section>
                <small>{ep ? '原剧 · ' + or.info : '原剧 · ' + labelOf(or)}</small>
                <p>{textWithRefs(or.text, original!.items, false)}</p>
              </section>
            )}
            <section>
              <small>
                {!plan
                  ? '原剧理解'
                  : draft.edits[r.id]
                    ? '改编草稿'
                    : same
                      ? '沿用原剧'
                      : or && !ep
                        ? '改编蓝本 · ' + label
                        : '改编蓝本'}
              </small>
              <p>{textWithRefs(r.text, all, plan)}</p>
            </section>
          </div>
          {!!tags.length && (
            <div className="flex related">
              {tags.map((i) => (
                <button
                  className={i.group}
                  key={i.id}
                  onClick={() =>
                    show(
                      <>
                        <h2>{display(i, plan)}</h2>
                        <p>{i.text}</p>
                        <button onClick={() => jump(i)}>查看{groups[i.group]}资料</button>
                      </>,
                    )
                  }
                >
                  {display(i, plan)}
                </button>
              ))}
            </div>
          )}
          {!!related.length && (
            <>
              <h4>
                关联剧集 <small>{related.length + ' 集'}</small>
              </h4>
              <div className="flex related">
                {related.map((i) => (
                  <button key={i.id} onClick={() => jump(i)}>
                    {i.info}
                  </button>
                ))}
              </div>
            </>
          )}
          {draft.notes[r.id] && (
            <p className="annotation">
              <MessageSquare /> {draft.notes[r.id]}
            </p>
          )}
          {(ep || threads.length > 0) && (
            <div className="flex supporting">
              {ep && (
                <button className="link" onClick={raw}>
                  <FileText />
                  原第 {originalNo} 集原文
                </button>
              )}
              {threads.length > 0 && (
                <button
                  className="link"
                  onClick={() =>
                    show(
                      <>
                        <h2>关联线索 · {threads.length}</h2>
                        {threads.map((t, i) => (
                          <blockquote key={i}>
                            <b>{t.name}</b>
                            <p>{t.text}</p>
                            <div className="flex related">
                              {t.episodes.map((n) => {
                                const row = all.find((e) => e.id === 'e' + n)
                                return (
                                  row && (
                                    <button key={n} onClick={() => jump(row)}>
                                      {row.info}
                                    </button>
                                  )
                                )
                              })}
                            </div>
                          </blockquote>
                        ))}
                      </>,
                    )
                  }
                >
                  <GitBranch />
                  跨集线索 · {threads.length}
                </button>
              )}
            </div>
          )}
        </div>
      </article>
    )
  }
  const add = () => edit({ id: 'new-' + crypto.randomUUID(), group, name: '', info: '', text: '' })
  const previous = trail.at(-1)
  function chooseCategory(g: Group | 'threads', i = 0) {
    closeDirectory()
    remember([])
    threadsOnly(g === 'threads')
    if (g === 'threads') pickThread(i)
    else onGroup(g)
    window.scrollTo(0, 0)
  }
  const directoryBody = (
    <ReviewDirectory
      searchSlot={directory ? null : searchSlot}
      openDirectory={openDirectory}
      all={all}
      threads={version.threads ?? []}
      draft={draft}
      current={threadMode ? 'threads' : group}
      active={threadMode ? String(threadIndex) : here?.id}
      title={(i) => display(i, plan)}
      empty={chooseCategory}
      thread={(i) => chooseCategory('threads', i)}
      select={(r) => jump(r, false)}
    />
  )
  return (
    <>
      <div className="reviewLayout">
        <aside aria-label="资料目录">{!directory && directoryBody}</aside>
        {directory && (
          <Dialog close={closeDirectory}>
            <h2>资料目录</h2>
            {directoryBody}
          </Dialog>
        )}
        <div className="reader">
          {(ep || threadMode || !selected) && (
            <div className="flex categoryHead">
              <h2>{threadMode ? '剧情线索' : groups[group]}</h2>
              {canAdd && (
                <button className="link" onClick={add}>
                  <Plus />
                  补充
                </button>
              )}
              {categoryNote}
            </div>
          )}
          {!!trail.length && (
            <button
              className="trail"
              onClick={() => {
                const last = trail.at(-1)!
                remember(trail.slice(0, -1))
                if ('thread' in last) {
                  threadsOnly(true)
                  pickThread(last.thread)
                  requestAnimationFrame(() => window.scrollTo(0, last.offset))
                  return
                }
                onSelect(last.item)
                requestAnimationFrame(() => align(last.item.id, last.offset))
              }}
            >
              ← 返回{previous && ('thread' in previous ? '剧情线索' : labelOf(previous.item))}
            </button>
          )}
          {threadMode ? (
            <>
              {!version.threads?.length && <p className="paper pad">本版暂无线索。</p>}
              {version.threads?.map((t, i) => {
                if (i !== threadIndex) return null
                const text = draft.threadEdits?.[i] ?? t.text
                return (
                  <article key={i} className="paper pad">
                    <div className="flex">
                      <h2>{t.name}</h2>
                      <button
                        className="right"
                        onClick={() =>
                          a.add(version.stage, version.id, {
                            key: 'thread:' + i,
                            title: t.name,
                            before: t.text !== text ? t.text : undefined,
                            after: text,
                          })
                        }
                      >
                        引用讨论
                      </button>
                      {canEdit && (
                        <button
                          onClick={() =>
                            show(
                              <form
                                onSubmit={(e) => {
                                  e.preventDefault()
                                  const value = String(new FormData(e.currentTarget).get('value'))
                                  act({ type: 'thread', index: i, text: value })
                                  show(undefined)
                                }}
                              >
                                <h2>{t.name}</h2>
                                <textarea name="value" required maxLength={20000} defaultValue={text} />
                                <button className="primary">保存到草稿</button>
                              </form>,
                            )
                          }
                        >
                          编辑线索
                        </button>
                      )}
                    </div>
                    <p>{text}</p>
                    <div className="flex related">
                      {t.episodes.map((n) => {
                        const row = all.find((r) => r.id === 'e' + n)
                        return (
                          row && (
                            <button key={n} onClick={() => jump(row)}>
                              {row.info}
                            </button>
                          )
                        )
                      })}
                    </div>
                  </article>
                )
              })}
            </>
          ) : ep ? (
            items.map(detailRow)
          ) : selected ? (
            detailRow(selected)
          ) : (
            <div className="paper pad">暂无条目</div>
          )}
          {!threadMode && !ep && selected && (
            <div className="flex pager">
              {items[items.indexOf(selected) - 1] && (
                <button className="link" onClick={() => jump(items[items.indexOf(selected) - 1])}>
                  ← 上一项
                </button>
              )}
              {items[items.indexOf(selected) + 1] && (
                <button className="link right" onClick={() => jump(items[items.indexOf(selected) + 1])}>
                  下一项 · {display(items[items.indexOf(selected) + 1], plan)} →
                </button>
              )}
            </div>
          )}
        </div>
      </div>
      {detail && <Dialog close={() => show(undefined)}>{detail}</Dialog>}
    </>
  )
}
