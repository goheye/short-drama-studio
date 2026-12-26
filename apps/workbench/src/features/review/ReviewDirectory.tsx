import { useLayoutEffect, useRef, useState } from 'react'
import {
  BookOpen,
  ChevronDown,
  ChevronRight,
  Layers,
  MapPin,
  PenLine,
  Search,
  Users,
  Waypoints,
} from 'lucide-react'
import {
  groups,
  labelOf,
  type Draft,
  type Group,
  type Item,
  type Thread,
} from '../../../shared/domain/model.ts'

const branches = [
  ['people', groups.people, Users],
  ['places', groups.places, MapPin],
  ['threads', '剧情线索', Waypoints],
  ['story', groups.story, BookOpen],
  ['episodes', groups.episodes, Layers],
] as const
type Section = Group | 'threads'
type Props = {
  all: Item[]
  threads: Thread[]
  draft: Draft
  current: Section
  active?: string
  title: (r: Item) => string
  select: (r: Item) => void
  empty: (group: Group) => void
  thread: (index: number) => void
}
const normalize = (text: string) => text.replace(/\s/g, '').toLowerCase()

export function ReviewDirectory({
  all,
  threads,
  draft,
  current,
  active,
  title,
  select,
  empty,
  thread,
}: Props) {
  const [query, filter] = useState('')
  const [collapsed, fold] = useState(false)
  const selected = useRef<HTMLButtonElement>(null)
  const q = normalize(query)
  const matches = (...fields: string[]) => !q || fields.some((s) => normalize(s).includes(q))
  useLayoutEffect(() => fold(false), [current, active])
  useLayoutEffect(() => {
    const row = selected.current
    if (!row || q) return
    const list = row.parentElement!
    const y = row.getBoundingClientRect().top - list.getBoundingClientRect().top
    if (y < 0 || y + row.offsetHeight > list.clientHeight) list.scrollTop += y - 48
  }, [active, current, collapsed, q])
  const results = branches.map(([id, label, Icon]) => {
    const rows =
      id === 'threads'
        ? threads.flatMap((t, i) => {
            const text = draft.threadEdits?.[i] ?? t.text
            return matches(t.name, text)
              ? [
                  {
                    id: String(i),
                    name: t.name,
                    info: t.name,
                    edited: draft.threadEdits?.[i] !== undefined,
                    open: () => thread(i),
                  },
                ]
              : []
          })
        : all
            .filter((r) => r.group === id && matches(title(r), labelOf(r), r.info, r.text))
            .map((r) => ({
              id: r.id,
              name: title(r),
              info: [...new Set([title(r), r.info, labelOf(r)])].filter(Boolean).join(' · '),
              edited: !!draft.edits[r.id],
              open: () => select(r),
            }))
    if (q && !rows.length) return null
    const expanded = !!q || (id === current && !collapsed)
    function activate(open: () => void) {
      filter('')
      fold(false)
      open()
    }
    return (
      <div key={id} className={'branch' + (expanded ? ' expanded' : '')}>
        <button
          className="category"
          aria-label={label}
          aria-expanded={expanded}
          onClick={() => {
            if (id === current && !q) {
              fold(!collapsed)
              return
            }
            activate(rows[0]?.open ?? (() => (id === 'threads' ? thread(0) : empty(id))))
          }}
        >
          <Icon />
          {label}
          {draft.notes['@' + id] ? ' •' : ''}
          <small>{rows.length}</small>
          {expanded ? <ChevronDown /> : <ChevronRight />}
        </button>
        {expanded && (
          <div className="indexList">
            {rows.map((r) => {
              const chosen = current === id && active === r.id
              return (
                <button
                  key={r.id}
                  ref={chosen ? selected : null}
                  title={r.info}
                  aria-current={chosen ? 'location' : undefined}
                  className={'entry' + (chosen ? ' selected' : '')}
                  onClick={() => activate(r.open)}
                >
                  <span>{r.name}</span>
                  {r.edited && <PenLine />}
                </button>
              )
            })}
            {!rows.length && <small>暂无{label}</small>}
          </div>
        )}
      </div>
    )
  })
  return (
    <div className="reviewDirectory">
      <label className="search">
        <Search />
        <input
          type="search"
          aria-label="搜索条目"
          placeholder="查找名称或集号"
          value={query}
          onChange={(e) => filter(e.target.value)}
        />
      </label>
      <div className={'branches' + (q ? ' searching' : '')}>
        {results}
        {!results.some(Boolean) && <p className="muted">没有匹配条目</p>}
      </div>
    </div>
  )
}
