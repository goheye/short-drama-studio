import { Skyline } from '../src/appearance/Skyline.tsx'
import React, { useState, useEffect, useRef } from 'react'
import {
  Search,
  Users,
  MapPin,
  BookOpen,
  Waypoints,
  Layers,
  ChevronDown,
  ChevronRight,
  PenLine,
  Quote,
  ArrowLeft,
  ArrowRight,
  Undo2,
  ArrowUpRight,
  MessageSquarePlus,
} from 'lucide-react'
import { items, groups, related } from './demo.js'
const icons = [Users, MapPin, Waypoints, BookOpen, Layers]
export function Index({ active, group, go, records, edits, notes }) {
  const [q, find] = useState('')
  const current = useRef()
  const [collapsed, fold] = useState(false)
  useEffect(() => fold(false), [active, group])
  useEffect(() => {
    current.current?.scrollIntoView({ block: 'nearest' })
  }, [active, q])
  const list = items.map((i) => edits[i.id] || records[i.id])
  const query = q.trim().toLowerCase().replace(/\s/g, '')
  const match = (r) => !query || (r.name + r.detail).replace(/\s/g, '').toLowerCase().includes(query)
  return (
    <div className="index">
      <label className="search">
        <Search />
        <input
          type="search"
          placeholder="查找名称或集号"
          aria-label="查找名称或集号"
          value={q}
          onChange={(e) => find(e.target.value)}
        />
      </label>
      <div className={'tree ' + (query ? 'searching' : '')}>
        {groups.map((g, k) => {
          const Icon = icons[k],
            rows = list.filter((i) => i.group === k && match(i)),
            expanded = (k === group && !collapsed) || !!query
          if (!rows.length) return null
          return (
            <div className={'branch ' + (expanded ? 'open' : '')} key={k}>
              <button
                className="group"
                onClick={() => {
                  if (k === group && !q) {
                    fold(!collapsed)
                    return
                  }
                  fold(false)
                  find('')
                  go(rows[0].id)
                }}
              >
                <Icon />
                {g}
                {notes[g] ? ' •' : ''}
                <span className="grow" />
                <small>{rows.length}</small>
                {expanded ? <ChevronDown /> : <ChevronRight />}
              </button>
              {expanded && (
                <div className="nodes">
                  {rows.map((i) => (
                    <button
                      key={i.id}
                      ref={i.id === active ? current : null}
                      aria-current={i.id === active ? 'location' : undefined}
                      onClick={() => {
                        fold(false)
                        find('')
                        go(i.id)
                      }}
                    >
                      <span>{i.name}</span>
                      {edits[i.id] && <PenLine />}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )
        })}
        {!list.some(match) && <p className="hint">未找到匹配项</p>}
      </div>
    </div>
  )
}

export function Record({ row, origin, edit, notes, compare, go, quote, change, revert, opinion, adapt }) {
  const i = edit || row,
    episode = i.group === 4,
    Icon = icons[i.group],
    links = related(i)
  const same = origin.name === i.name && origin.text === i.text
  const n = +i.id.slice(1)
  const people = ['lead', 'friend', 'doctor', 'p0'].filter(
    (id) => origin && items.find((j) => j.id === id) && i.text.includes(items.find((j) => j.id === id).name),
  )
  return (
    <article className={episode ? 'entry' : 'record'} data-id={i.id}>
      <div className="mast">
        {!episode && i.group === 1 && <Skyline medical={['hospital', 's3', 's10'].includes(i.id)} />}
        <div className="bar">
          <strong className="kicker">
            <Icon />
            {groups[i.group]}
          </strong>
          {edit && <span className="pill">已编辑</span>}
        </div>
        <h1>{i.name}</h1>
        <small>{i.detail}</small>
      </div>
      <div className="recordBody">
        <div className="bar actions">
          <button onClick={change}>
            <PenLine />
            编辑
          </button>
          {edit && (
            <button className="flat" onClick={revert}>
              <Undo2 />
              撤销
            </button>
          )}
          <button className="discuss" onClick={quote}>
            <Quote />
            {edit ? '添加修改到会话' : '引用讨论'}
          </button>
          <div className="grow" />
          {!episode && (
            <button className="flat" onClick={opinion}>
              <MessageSquarePlus />
              {groups[i.group]}意见{notes ? ' •' : ''}
            </button>
          )}
        </div>
        {adapt && compare && !same && (
          <div className="origin">
            <b>原剧</b>
            <strong>{origin.name}</strong>
            <p>{origin.text}</p>
          </div>
        )}
        <div className="result">
          <b>{adapt ? (edit ? '改编草稿' : same ? '沿用原剧' : '改编蓝本') : '原剧理解'}</b>
          {adapt && compare && !same && <strong>{i.name}</strong>}
          <p>{i.text}</p>
        </div>
        {notes && !episode && <div className="note">{notes}</div>}
        {episode ? (
          <div className="links">
            {n >= 12 && n <= 18 && (
              <button onClick={() => go('hospital', true)}>
                <MapPin />
                医院场景
              </button>
            )}
            {people.map((id) => (
              <button key={id} onClick={() => go(id, true)}>
                {items.find((j) => j.id === id).name}
              </button>
            ))}
          </div>
        ) : (
          <>
            {!!links.length && (
              <div className="links">
                <h4>相关剧情</h4>
                {links.map((k) => (
                  <button key={k} onClick={() => go('e' + k, true)}>
                    第 {k} 集<ArrowUpRight />
                  </button>
                ))}
              </div>
            )}
            {i.id === 'hospital' && (
              <div className="links">
                <h4>关联资料</h4>
                <button onClick={() => go('doctor', true)}>许医生</button>
                <button onClick={() => go('rescue', true)}>
                  被阻断的求助
                  <ChevronRight />
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </article>
  )
}
