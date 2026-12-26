import React, { useState, useRef, useLayoutEffect } from 'react'
import { createRoot } from 'react-dom/client'
import {
  PanelLeft,
  PanelRightClose,
  BookOpen,
  MapPin,
  Users,
  Layers,
  Waypoints,
  Sparkles,
  Check,
  ChevronDown,
  ChevronRight,
  History,
  ArrowUp,
  ArrowRight,
  PenLine,
  Quote,
  Columns2,
  X,
  Plus,
  ClipboardList,
  Focus,
  ChevronLeft,
} from 'lucide-react'
import { episodes, groups, stages, items } from '../demo.js'
import { Harbor } from '../../src/appearance/Harbor.tsx'
import './study.css'

const themes = ['暖纸', '靛蓝', '夜航']
const notes = [
  '编辑式排版 · 暖白纸面与陶土色，原剧作引文，改编稿优先。',
  '对照式排版 · 中性灰与靛蓝，原剧和改编稿等宽并排。',
  '暗色排版 · 深海蓝与琥珀色，弱化外围控件，突出剧情与对白。',
]
const icons = [Users, MapPin, Waypoints, BookOpen, Layers]
import { scripts, source, adapted } from '../excerpts.js'
const rows = episodes.map((r) => ({ ...r, n: +r.id.slice(1) }))
const categories = groups.map((_, i) => items.filter((t) => t.group === i))
const params = new URLSearchParams(location.search)
const initial = Math.max(0, 'abc'.indexOf(params.get('v') || 'a'))
function App() {
  const [width, resize] = useState(innerWidth)
  React.useEffect(() => {
    const update = () => resize(innerWidth)
    window.addEventListener('resize', update)
    return () => window.removeEventListener('resize', update)
  }, [])
  const [theme, pick] = useState(initial),
    [script, mode] = useState(params.has('script')),
    [compare, toggle] = useState(true),
    [ai, panel] = useState(width > 1000),
    [side, rail] = useState(width > 720),
    [review, bar] = useState(true),
    [active, set] = useState(13),
    [group, choose] = useState(4),
    [record, select] = useState(0),
    [dialog, modal] = useState(''),
    [refs, quote] = useState([]),
    [draft, edit] = useState({}),
    [text, type] = useState(''),
    [posts, say] = useState([]),
    [plan, show] = useState(false)
  const current = categories[group][record] || categories[group][0]
  const root = useRef(),
    stay = useRef(13),
    feed = useRef()
  const idx = script ? 'script' + active : group === 4 ? 'e' + active : current.id
  function move(n) {
    stay.current = n
    set(n)
    choose(4)
    if (width <= 720) rail(false)
    if (!script && group === 4) jump(n)
  }
  function jump(n) {
    const el = document.getElementById('e' + n)
    if (el) root.current.scrollTop = el.offsetTop
  }
  function change(s) {
    if (s && !(active in scripts)) move(13)
    mode(s)
    choose(4)
    stay.current = s && !(active in scripts) ? 13 : active
  }
  useLayoutEffect(() => {
    if (!script && group === 4) jump(stay.current)
    else root.current.scrollTop = 0
  }, [theme, script, side, ai, compare, group, record, review, width, script ? active : null])
  useLayoutEffect(() => {
    if (feed.current) feed.current.scrollTop = feed.current.scrollHeight
  }, [posts, plan])
  function onScroll() {
    if (group !== 4 || script) return
    const node = Array.from(root.current.children).find(
      (el) => el.offsetTop + el.offsetHeight > root.current.scrollTop + 55,
    )
    if (node?.id) {
      const n = +node.id.slice(1)
      set(n)
      stay.current = n
    }
  }
  useLayoutEffect(() => {
    const n = document.querySelector('.numbers [aria-current=true]')
    if (n) n.scrollIntoView({ block: 'nearest' })
  }, [active, group, side, theme, script])
  const title = group === 4 ? '第 ' + active + ' 集' : current.name
  const add = (label) => {
    quote((r) => [...new Set([...r, label])])
    panel(true)
    if (width <= 1000) rail(false)
  }
  const switchTheme = (i) => {
    pick(i)
    const url = new URL(location.href)
    url.searchParams.set('v', 'abc'[i])
    history.replaceState(null, '', url)
  }
  const actions = (id, label) => (
    <div className="tools">
      <button title={'编辑' + label} onClick={() => modal(id)}>
        <PenLine />
        编辑
      </button>
      <button onClick={() => add((script ? '剧本 · ' : group === 4 ? '大纲 · ' : '') + label)}>
        <Quote />
        引用
      </button>
    </div>
  )
  const body = (id) =>
    draft[id] ??
    (id.startsWith('s') && script
      ? scripts[active].join('\n')
      : group === 4
        ? adapted[+id.slice(1)] || rows[+id.slice(1) - 1]?.text
        : current.text)
  const logo = <img width="30" height="30" src="./studio.ico" alt="" />
  const nav = (
    <nav>
      {stages.map((t, i) => (
        <button
          key={t}
          className={i === (script ? 2 : 1) ? 'active' : ''}
          disabled={i === 0 || i === 3}
          title={i === 0 || i === 3 ? '仅展示改编设计和剧本' : t}
          onClick={() => change(i === 2)}
        >
          <small>{'0' + (i + 1)}</small>
          {t}
        </button>
      ))}
    </nav>
  )
  const sidebar = (
    <aside>
      <div className="brand">
        {logo}
        <b>编剧工作台</b>
        <button title="收起目录" onClick={() => rail(false)}>
          <PanelLeft />
        </button>
      </div>
      <div className="book">
        {theme !== 2 && <Harbor />}
        <div>
          <b>潮汐之后</b>
          <small>60 集　·　家庭悬疑</small>
        </div>
      </div>
      <div className="library">
        <h5>{script ? '剧集目录' : '项目资料'}</h5>
        {!script &&
          groups.map((name, i) => {
            const Icon = icons[i]
            return (
              <button
                key={name}
                className={group === i ? 'active' : ''}
                onClick={() => {
                  choose(i)
                  select(0)
                  if (i === 4) move(active)
                }}
              >
                <Icon />
                {name}
                <small>{categories[i].length}</small>
                {i === group ? <ChevronDown /> : <ChevronRight />}
              </button>
            )
          })}
        {group === 4 ? (
          <div className="numbers">
            {(script ? [12, 13, 14] : rows.map((r) => r.n)).map((n) => (
              <button
                aria-label={'第 ' + n + ' 集'}
                aria-current={n === active}
                key={n}
                onClick={() => move(n)}
              >
                {String(n).padStart(2, '0')}
              </button>
            ))}
          </div>
        ) : (
          <div className="list">
            {categories[group].map((r, i) => (
              <button
                className={record === i ? 'active' : ''}
                key={r.id}
                onClick={() => {
                  select(i)
                  if (width <= 720) rail(false)
                }}
              >
                {r.name}
              </button>
            ))}
          </div>
        )}
      </div>
      <button className="reset" onClick={() => modal('reset')}>
        <History />
        重置样稿
      </button>
    </aside>
  )
  return (
    <div className={'study theme' + theme + (ai ? ' ai' : '') + (side ? ' side' : '')}>
      {review ? (
        <div className="review">
          <b>视觉走读</b>
          <div>
            {themes.map((t, i) => (
              <button key={t} aria-pressed={theme === i} title={notes[i]} onClick={() => switchTheme(i)}>
                <i className={'swatch c' + i} />
                {'ABC'[i]}　{t}
              </button>
            ))}
          </div>
          <span>合成项目 · 模拟对话</span>
          <button title="隐藏对比栏" onClick={() => bar(false)}>
            <Focus />
          </button>
        </div>
      ) : (
        <button className="restore" onClick={() => bar(true)}>
          视觉走读
        </button>
      )}
      <div className="desk">
        {side && sidebar}
        {((side && width <= 720) || (ai && width <= 1000)) && (
          <button
            className="shade"
            onClick={() => {
              rail(false)
              panel(false)
            }}
          />
        )}
        <main>
          <header>
            {!side && (
              <button
                onClick={() => {
                  rail(true)
                  if (width <= 1000) panel(false)
                }}
                title="展开目录"
              >
                <PanelLeft />
              </button>
            )}
            <span className="where">
              潮汐之后 <ChevronRight /> {script ? '正式剧本' : '蓝本 V2'}
            </span>
            {nav}
            <button title={ai ? '收起助手' : '展开助手'} onClick={() => panel(!ai)}>
              <Sparkles />
              <span>助手</span>
            </button>
          </header>
          <div className="mainTitle">
            {theme === 2 && <Harbor />}
            <div>
              <small>{script ? '正式剧本　/　节选' : '改编设计　/　蓝本 V2'}</small>
              <h1>{script ? title : groups[group]}</h1>
            </div>
            {!script && group === 4 && (
              <button aria-pressed={compare} onClick={() => toggle(!compare)}>
                <Columns2 />
                {compare ? '对照原剧' : '只看改编'}
              </button>
            )}
            {script && (
              <div className="pager">
                <button title="上一集" disabled={active === 12} onClick={() => move(active - 1)}>
                  <ChevronLeft />
                </button>
                <button title="下一集" disabled={active === 14} onClick={() => move(active + 1)}>
                  <ChevronRight />
                </button>
              </div>
            )}
          </div>
          <div ref={root} className="reading" onScroll={onScroll}>
            {script ? (
              <article className="script">
                <div className="line">
                  <span>原第 {active} 集</span>
                  {actions(idx, title)}
                </div>
                {body(idx)
                  .split('\n')
                  .map((s, i) => {
                    const match = s.match(/^@(\S+)\s*(.*)$/)
                    return (
                      <p key={i} className={i === 0 ? 'scene' : ''}>
                        {match ? (
                          <>
                            <strong>{match[1]}</strong>
                            {match[2].replace(/[{}]/g, (c) => (c === '{' ? '「' : '」'))}
                          </>
                        ) : (
                          s
                        )}
                      </p>
                    )
                  })}
              </article>
            ) : group !== 4 ? (
              <article>
                <div className="line">
                  <h2>{current.name}</h2>
                  {actions(idx, title)}
                </div>
                <small>{current.detail}</small>
                <p>{body(idx)}</p>
              </article>
            ) : (
              rows.map((r) => (
                <article key={r.id} id={r.id}>
                  <div className="line">
                    <h2>第 {r.n} 集</h2>
                    <small>原第 {r.n} 集</small>
                    {draft[r.id] && <em>已编辑</em>}
                    {actions(r.id, r.name)}
                  </div>
                  <div className="versions">
                    {compare && (adapted[r.n] || draft[r.id]) && (
                      <section className="source">
                        <label>原剧</label>
                        <p>{source[r.n] || r.text}</p>
                      </section>
                    )}
                    <section>
                      <label>{adapted[r.n] || draft[r.id] ? '改编稿' : '沿用原剧'}</label>
                      <p>{body(r.id)}</p>
                    </section>
                  </div>
                </article>
              ))
            )}
          </div>
          <footer>
            <button onClick={() => modal('changes')}>
              <ClipboardList />
              修改清单 <b>{Object.keys(draft).length}</b>
            </button>
            <small>仅供走读</small>
            <button className="solid" onClick={() => modal('confirm')}>
              {script ? '查看交付' : '确认改编蓝本'}
              <ArrowRight />
            </button>
          </footer>
        </main>
        {ai && (
          <section className="assistant">
            <div className="assistHead">
              <Sparkles />
              <b>编剧助手</b>
              <button
                title="新讨论"
                onClick={() => {
                  say([{ clear: true }])
                  show(false)
                  quote([])
                  type('')
                }}
              >
                <Plus />
              </button>
              <button title="关闭助手" onClick={() => panel(false)}>
                <PanelRightClose />
              </button>
            </div>
            <div className="now">
              <span />
              正在看 · {title}
              <small>DSH</small>
            </div>
            <div className="feed" ref={feed}>
              {posts.length === 1 && posts[0].clear && <p>已开始新讨论。可以引用资料试试输入效果。</p>}
              {!posts.some((p) => p.clear) && (
                <>
                  <div className="bubble">
                    <small>
                      <Quote />第 13 集 · 分集大纲
                    </small>
                    我想让这段更有悬念，但别让周屿太早见到林澄。怎么改比较自然？
                  </div>
                  <h3>
                    <Sparkles />
                    编剧助手
                  </h3>
                  <p>
                    可以让周屿<strong>先听懂暗号，再找到人</strong>。把这两件事分开，悬念就能多留几集。
                  </p>
                  <div className="steps">
                    {[
                      [13, '听见暗号', '他知道林澄在求助，却还不能确定她在哪间病房。'],
                      [14, '收到回应', '两下轻响让林澄知道，门外有人听懂了。'],
                      [18, '两人重逢', '许医生核实入院记录，周屿才得以见到她。'],
                    ].map(([n, t, d]) => (
                      <button
                        key={n}
                        onClick={() => {
                          change(false)
                          move(n)
                          if (width <= 1000) panel(false)
                        }}
                      >
                        <b>第 {n} 集</b>
                        <span>
                          <strong>{t}</strong>
                          {d}
                        </span>
                      </button>
                    ))}
                  </div>
                </>
              )}
              {posts.map((p, i) =>
                p.clear ? null : (
                  <React.Fragment key={i}>
                    <div className="bubble">{p.q}</div>
                    <p>{p.answer}</p>
                  </React.Fragment>
                ),
              )}
              {plan ? (
                <div className="summary">
                  <b>修订方案 · 示意</b>
                  <p>用敲击声连接两人的视角。第 13 集发出信号，第 14 集回应，保留第 18 集重逢。</p>
                </div>
              ) : (
                <button className="generate" onClick={() => show(true)}>
                  <Layers />
                  生成修订方案
                  <ArrowRight />
                </button>
              )}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                if (!text.trim()) return
                say([
                  ...posts,
                  {
                    q: text,
                    answer: '这是预设回复。可以先改写第 13 集的水管声，让周屿只听懂暗号，暂时见不到林澄。',
                  },
                ])
                type('')
                quote([])
              }}
            >
              {refs.map((r) => (
                <button type="button" key={r} onClick={() => quote(refs.filter((x) => x !== r))}>
                  <Quote />
                  {r}
                  <X />
                </button>
              ))}
              <textarea
                placeholder="说说你的想法…"
                value={text}
                onChange={(e) => type(e.target.value)}
                onKeyDown={(e) => {
                  if (!e.nativeEvent.isComposing && e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault()
                    e.currentTarget.form.requestSubmit()
                  }
                }}
              />
              <div>
                <small>模拟对话</small>
                <button disabled={!text.trim()} className="solid" title="发送">
                  <ArrowUp />
                </button>
              </div>
            </form>
          </section>
        )}
      </div>
      {dialog && (
        <div className="veil">
          <form
            className="dialog"
            onSubmit={(e) => {
              e.preventDefault()
              if (dialog === 'reset') location.reload()
              else if (dialog !== 'changes' && dialog !== 'confirm')
                edit({ ...draft, [dialog]: e.target.elements.copy.value })
              modal('')
            }}
          >
            <button type="button" title="关闭" onClick={() => modal('')}>
              <X />
            </button>
            {dialog === 'reset' ? (
              <h2>重置全部样稿修改？</h2>
            ) : dialog === 'confirm' ? (
              <>
                <h2>{script ? '交付预览' : '确认蓝本'}</h2>
                <p>视觉样稿到此结束，未执行生产或交付操作。</p>
              </>
            ) : dialog === 'changes' ? (
              <>
                <h2>本轮修改</h2>
                {Object.keys(draft).length === 0
                  ? '还没有修改'
                  : Object.entries(draft).map(([k, v]) => (
                      <p key={k}>
                        {items.find((item) => item.id === k)?.name || '剧本 · 第 ' + k.slice(6) + ' 集'}　{v}
                      </p>
                    ))}
              </>
            ) : (
              <>
                <h2>编辑样稿</h2>
                <textarea name="copy" defaultValue={body(dialog)} required />
              </>
            )}
            <button className="solid">
              {dialog === 'reset'
                ? '重置'
                : dialog === 'changes' || dialog === 'confirm'
                  ? '返回'
                  : '保存修改'}
            </button>
          </form>
        </div>
      )}
    </div>
  )
}
createRoot(document.querySelector('#root')).render(<App />)
