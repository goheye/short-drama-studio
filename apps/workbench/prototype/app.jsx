import { Index, Record } from './Reader.jsx'
import { episodes } from './demo.js'
import React, { useLayoutEffect, useState, useEffect, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Clapperboard,
  X,
  ArrowUp,
  ArrowRight,
  ArrowLeft,
  Sparkles,
  Plus,
  PenLine,
  History,
  RotateCcw,
  MessageSquarePlus,
  Check,
  ListChecks,
  Files,
  PanelRightClose,
  BookOpen,
  MapPin,
  ClipboardList,
  WandSparkles,
  Layers,
  Quote,
  ChevronRight,
  FileText,
  CircleHelp,
  PanelLeft,
  Square,
  Undo2,
} from 'lucide-react'
import { stages, groups, items, original, fields, line, lines, mental, clinic, scenario } from './demo.js'
import { Studio, Rail, StudioDialog } from './Studio.jsx'
import './style.css'
import './theme.css'
import { source as synopsis, adapted, scripts } from './excerpts.js'

const first = () => ({ versions: [{ items: original }], edits: {}, notes: {}, rev: 0 })
const seed = () => {
  const source = first()
  source.versions[0].items = {
    ...original,
    e12: { ...original.e12, text: synopsis[12] },
    hospital: {
      ...original.hospital,
      name: '县人民医院',
      text: '哥哥在病房门口拦住周屿，说家属不同意探视。林澄隔着门听到了他们的争执。',
    },
    dock: {
      ...original.dock,
      name: '老渡口',
      text: '林父曾在这里修船。林澄从旧工具箱的夹层里找到关键证据。',
    },
    studio: { ...original.studio, name: '镇西船坞', text: '林澄接手父亲的船坞，从一笔维修费发现账目不对。' },
  }
  const target = first()
  target.versions[0].items = { ...original }
  for (const [n, text] of Object.entries(adapted)) {
    const id = 'e' + n
    target.versions[0].items[id] = { ...original[id], text }
  }
  return { 0: source, 1: target, line }
}
function load(key) {
  try {
    return JSON.parse(localStorage.getItem(key)) || seed()
  } catch {
    return seed()
  }
}
const instruct = '把医院改成精神病院怎么样？希望林澄更难脱身，又不想把医生写成反派。'
const models = {
  DSH: ['GLM-5.3-Flash', 'DeepSeek V4 Flash'],
  Codex: ['GPT-6.3-Astra'],
  'Claude Code': ['Sonnet', 'Opus'],
}
const roles = ['DSH', 'Codex', 'Claude Code']
function Dialog({ children, close }) {
  const ref = useRef()
  useEffect(() => {
    ref.current.showModal()
  }, [])
  return (
    <dialog ref={ref} onCancel={close}>
      <button className="icon close" title="关闭" onClick={close}>
        <X />
      </button>
      {children}
    </dialog>
  )
}
function Edit({ item, scope, text, save }) {
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        const data = new FormData(e.target)
        save(
          item
            ? { ...item, name: data.get('name')?.trim() || item.name, text: data.get('text').trim() }
            : data.get('text').trim(),
          e.nativeEvent.submitter.value === 'add',
        )
      }}
    >
      <h2>{item ? '编辑' + groups[item.group] : scope + '意见'}</h2>
      {item && item.group !== 4 && (
        <label>
          名称
          <input name="name" required defaultValue={item.name} />
        </label>
      )}
      <label>
        {item ? '内容' : '这条意见适用于' + scope}
        <textarea
          name="text"
          rows={5}
          required={!!item}
          defaultValue={item?.text || text}
          placeholder="例如，医生只依据手头的材料行事，不要让他和反派串通。"
        />
      </label>
      <footer>
        <button>保存草稿</button>
        <button value="add" className="solid">
          <MessageSquarePlus />
          保存并添加到会话
        </button>
      </footer>
    </form>
  )
}
function App({ studio }) {
  const { project, prefs } = studio
  const key = 'wb-day-night-' + project.id

  const [episode, episodeTo] = useState(12)
  const extra = scripts[episode].slice(1).map((line) => line.replace('{', '“').replace('}', '”'))
  useEffect(() => {
    const overlay = matchMedia('(max-width:979px)')
    const collapse = () => {
      if (overlay.matches) panel(false)
    }
    overlay.addEventListener('change', collapse)
    return () => overlay.removeEventListener('change', collapse)
  }, [])
  const [small, resize] = useState(innerWidth < 1360)
  useEffect(() => {
    const update = () => {
      const compact = innerWidth < 1360
      if (small !== compact) {
        resize(compact)
        rail(!compact)
      }
    }
    window.addEventListener('resize', update)
    return () => window.removeEventListener('resize', update)
  }, [small])

  const [db, set] = useState(() => load(key)),
    [stage, tab] = useState(project.id === 'sample' ? 1 : 0),
    [group, section] = useState(project.id === 'sample' ? 1 : 0),
    [right, panel] = useState(innerWidth >= 980),
    [left, rail] = useState(!small)
  const [view, show] = useState('read'),
    [dialog, modal] = useState(null),
    [msg, toast] = useState(''),
    [refs, attach] = useState([]),
    [chat, say] = useState([]),
    [input, type] = useState(''),
    [model, choose] = useState(prefs.engine),
    [pending, wait] = useState(false),
    [preview, suggest] = useState(null),
    [previous, undo] = useState(null)
  const [variant, pick] = useState(prefs.model),
    [fault, faultMode] = useState(false),
    [failed, retry] = useState(false)
  const bottom = useRef(),
    box = useRef(),
    body = useRef(),
    timer = useRef()
  const review = stage < 2,
    adapt = stage === 1,
    book = db[review ? stage : 1],
    { versions, edits, notes, rev, plan } = book,
    current = versions.at(-1),
    base = current.items,
    head = versions.length,
    proposal = view === 'plan' ? plan : null
  const patch = (changes) => set((old) => ({ ...old, [stage]: { ...old[stage], ...changes } }))
  const [active, focus] = useState(project.id === 'sample' ? 'hospital' : 'lead'),
    [compareOriginal, contrast] = useState(true),
    [trail, remember] = useState([]),
    [filter, filterChanges] = useState('全部'),
    [busy, working] = useState(false)
  const position = useRef({}),
    jump = useRef(null)
  const scope = groups[group],
    path =
      stages[stage] +
      ' / ' +
      (review
        ? view === 'plan'
          ? '修订方案'
          : view === 'changes'
            ? '版本变化'
            : (edits[active] || base[active]).name
        : stage === 2
          ? '第 ' + episode + ' 集'
          : '交付预览')
  const diff = Object.values(edits).map((i) => ({
    id: i.id,
    title: groups[i.group] + '编辑 · ' + i.name,
    text: [
      base[i.id].name !== i.name ? base[i.id].name + ' → ' + i.name : '',
      base[i.id].text !== i.text ? base[i.id].text + ' → ' + i.text : '',
    ]
      .filter(Boolean)
      .join('\n'),
  }))
  const changes = [...diff, ...Object.entries(notes).map(([k, text]) => ({ id: k, title: k + '意见', text }))]
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(db))
    } catch {
      toast('此浏览器无法保存演示进度')
    }
  }, [db])
  useEffect(() => {
    if (msg) {
      let t = setTimeout(() => toast(''), 2600)
      return () => clearTimeout(t)
    }
  }, [msg])
  useEffect(() => {
    bottom.current?.scrollIntoView({ block: 'nearest' })
  }, [chat, pending, right])
  const bookmark = stage + '-' + group + '-' + view
  function go(id, linked = false) {
    if (linked) remember((t) => [...t, { id: active, offset: body.current.scrollTop, view }])
    else remember([])
    const target = base[id]
    if (target.group === 4 && group === 4 && view === 'read' && !linked && !trail.length) {
      const node = body.current.querySelector('[data-id="' + id + '"]')
      body.current.scrollTop = node.offsetTop
    } else jump.current = { id }
    section(target.group)
    focus(id)
    show('read')
    modal(null)
  }
  function back() {
    const last = trail.at(-1)
    jump.current = last
    focus(last.id)
    section(base[last.id].group)
    show(last.view)
    remember(trail.slice(0, -1))
    if (last.view === view && base[last.id].group === group) {
      body.current.scrollTop = last.offset
      jump.current = null
    }
  }
  useLayoutEffect(() => {
    const root = body.current
    const saved = jump.current
    jump.current = null
    const entry = () => root.querySelector('[data-id="' + active + '"]')
    root.scrollTop =
      saved?.offset ??
      (saved && group === 4 && view === 'read'
        ? (entry()?.offsetTop || 0) - (trail.length ? 56 : 0)
        : saved
          ? 0
          : position.current[bookmark] || 0)
    const track = () => {
      position.current[bookmark] = root.scrollTop
      if (group !== 4 || view !== 'read' || !review) return
      const nodes = Array.from(root.querySelectorAll('[data-id]'))
      const visible = nodes.find((n) => n.offsetTop + n.offsetHeight > root.scrollTop + 75)
      if (visible) focus(visible.dataset.id)
    }
    root.addEventListener('scroll', track)
    return () => root.removeEventListener('scroll', track)
  }, [bookmark, group === 4 ? 'episodes' : active, trail.length])
  useEffect(() => {
    if (preview !== null) document.querySelector('.suggest')?.scrollIntoView({ block: 'nearest' })
  }, [preview])
  function stop() {
    clearTimeout(timer.current)
    wait(false)
  }
  function fresh() {
    stop()
    say([])
    attach([])
    type('')
    suggest(null)
  }
  function add(...list) {
    attach((prev) =>
      Array.from(
        new Map(
          [...prev, ...list.map((r) => ({ origin: path, version: head, ...r }))].map((r) => [
            r.origin + r.id,
            r,
          ]),
        ).values(),
      ),
    )
    panel(true)
    modal(null)
    setTimeout(() => box.current?.focus(), 80)
  }
  function update(k, value, isNote = false, send = false) {
    const next = { ...(isNote ? notes : edits) }
    const remove = !value || (!isNote && JSON.stringify(value) === JSON.stringify(base[k]))
    if (remove) delete next[k]
    else next[k] = value
    patch({ [isNote ? 'notes' : 'edits']: next, rev: rev + 1 })
    modal(null)
    if (send && !remove)
      add(
        isNote
          ? { id: k, title: k + '意见', text: value }
          : {
              id: k,
              title: '编辑 · ' + value.name,
              text: base[k].name + ' → ' + value.name + '\n' + base[k].text + ' → ' + value.text,
            },
      )
    else toast(remove ? '已撤销修改' : '已加入本轮修改')
  }
  const topic = chat
    .filter((m) => m.stage === stage && m.user)
    .map((m) => m.text)
    .join('\n')
  function build() {
    const idea = [...Object.values(notes), topic].join('\n')
    const hospital = adapt && (edits.hospital || /精神病院|康复中心|医院|封闭/.test(idea))
    const place =
      (edits.hospital?.name !== base.hospital.name && edits.hospital?.name) ||
      (idea.lastIndexOf('康复') > idea.lastIndexOf('精神') ? clinic : mental)
    const implied = hospital ? scenario(base, place) : {}
    const adjusted = { ...implied, ...edits }
    if (hospital && edits.hospital?.text === base.hospital.text) adjusted.hospital = implied.hospital
    const ending = adapt && !hospital && /收尾|结尾|船舷/.test(idea)
    const names = Object.values(edits)
      .map((i) => i.name)
      .join('、')
    const content = hospital
      ? [
          '让林澄的求助更难被听见，也让周屿找到她的过程更可信。冲突来自哥哥控制信息，医生保持职业中立。',
          '将' +
            base.hospital.name +
            '调整为' +
            place +
            '。' +
            adjusted.hospital.text +
            ' 周屿从修船时的暗号得到线索，转而核实入院材料。',
          '第 12 集 · 林澄失去与外界联系的机会。\n第 13 集 · 周屿从水管声中辨认出求助暗号。\n第 18 集 · 许医生核实信息后，两人重逢。' +
            (Object.keys(edits).some((k) => !implied[k]) ? '\n同时保留手改的' + names + '。' : ''),
          '保留第 18 集重逢和第 21 集找到交接单的节点。人物身份、集数对应关系不变。',
        ]
      : [
          adapt
            ? '保住林澄主动寻找证据的动机，让周屿找到她的过程更可信。'
            : '厘清林澄的求助与周屿找到她之间的因果，避免把主治医生误认为知情人。',
          (names ? '保留对' + names + '的直接编辑。' : '') +
            '明确林澄用敲击暗号求助，周屿据此寻找她。' +
            Object.values(notes).join(' '),
          '核对第 13 集的敲击声与第 18 集重逢，更新「被阻断的求助」线索。',
          '保留原有身份、结局和集数对应关系。',
        ]
    if (ending) {
      content.splice(
        0,
        4,
        '让父女的和解落在一个动作上。',
        '用父女熟悉的暗号呼应林澄当初的求助。',
        '第 60 集让林澄主动敲响船舷，由父亲回应。',
        '保留旧港重新开工的结局。',
      )
      if (!edits.e60)
        adjusted.e60 = {
          ...base.e60,
          text: '旧港开工。林澄在船舷上敲出当年求助的暗号。林海放下工具，笑着回了两下。',
        }
    } else if (!hospital && names && !/探视|医生|求助|暗号/.test(idea)) {
      content[0] = '按编剧的直接修改调整本轮资料。'
      content[1] = '保留对' + names + '的编辑。' + Object.values(notes).join(' ')
      content[2] = '仅演示手动修改，未推演关联变化。'
    } else if (!hospital && !edits.rescue)
      adjusted.rescue = { ...base.rescue, text: '林澄敲出父亲教过的暗号，周屿听出求助信号，最终见到林澄。' }
    if (hospital && place === clinic)
      content[0] = '通过信息差阻断探视，保留林澄主动求助的行动，降低强制收治带来的戏剧冲突。'
    if (hospital && notes['场景']) content[1] += '\n场景要求：' + notes['场景']
    retry(false)
    patch({ plan: { count: changes.length, content, rev, adjusted, base: head, manual: Object.keys(edits) } })
    show('plan')
    modal(null)
    if (innerWidth < 980) panel(false)
  }
  function execute() {
    if (busy) return
    if (!plan || plan.rev !== rev || head !== plan.base) return
    working(true)
    setTimeout(() => {
      working(false)
      if (fault) {
        faultMode(false)
        retry(true)
        return
      }
      retry(false)
      patch({ ...first(), versions: [...versions, { items: { ...base, ...plan.adjusted }, plan }] })
      filterChanges('全部')
      remember([])
      show('changes')
      modal(null)
      fresh()
      toast('演示执行完成 · 新版待复核')
    }, 850)
  }
  function send(text = input) {
    if (!text.trim() || pending) return
    const post = { user: true, text, refs, stage, origin: path }

    say([...chat, post])
    attach([])
    type('')
    wait(true)
    timer.current = setTimeout(() => {
      wait(false)
      const response =
        stage === 2 && episode !== 12
          ? '第 13 集让周屿听见暗号，第 14 集再用两声回应让林澄知道门外有人。试写台词可回到第 12 集。'
          : stage === 2
            ? '这句台词可以更短。把质问放在开头，保留交接单这条关键线索。'
            : stage === 3
              ? '当前交付预览包含中文剧本和剧集映射表。第 12 集对应原第 12 集。交付页只能查询，要改台词请回到剧本。'
              : !adapt
                ? '第 13 集里，林澄主动敲响水管，第 18 集才见到周屿。建议核对求助线索，许医生并不知道哥哥的企图。创意改动留到改编设计。'
                : /收尾|结尾|船舷/.test(text)
                  ? '可以让林澄主动敲响船舷，由父亲回应。第 13 集她敲击水管是为了求助，第 60 集她主动打招呼，同一个动作就有了新的意义。'
                  : /保持中立|重逢|暗号/.test(text)
                    ? '让周屿在第 13 集认出父亲教过的敲击暗号。他只知道林澄在求助，仍然无法见面。许医生独立复核材料，直到第 18 集才安排探视。'
                    : /康复/.test(text)
                      ? '康复中心能降低冲突强度。让哥哥隐瞒林澄的联系请求，保留水管暗号和第 18 集重逢。'
                      : '可以。医院在这段戏里的作用是切断联系。让哥哥控制信息，许医生因材料矛盾而复核，就能增加营救难度，也保住医生的中立立场。\n\n第 13 集让周屿听见求助暗号，第 18 集再重逢。想弱化强制收治的情节，也可以换成海湾康复中心。'
      say((old) => [...old, { text: response, stage }])
      if (stage === 2 && episode === 12) suggest(/温和|委婉/.test(text) ? 2 : /短/.test(text) ? 1 : 0)
    }, 680)
  }
  function navigate(i) {
    retry(false)
    stop()
    tab(i)
    show('read')
    section(i === 0 ? 0 : 1)
    focus(i === 0 ? 'lead' : 'hospital')
    remember([])
    if (small) rail(false)
    suggest(null)
    modal(null)
    if (innerWidth < 980) panel(false)
  }
  const quoteItem = (i) => add({ id: i.id, title: groups[i.group] + ' · ' + i.name, text: i.text })
  const reviewPlan = () => {
    show('plan')
    modal(null)
    if (innerWidth < 980) panel(false)
  }
  const history = (i) => modal({ kind: 'history', index: i })
  const historyEntry = versions[dialog?.index]
  const latest = dialog?.kind === 'history' ? historyEntry : current
  function planText(p, editable = false) {
    return fields.map((field, i) => (
      <div className="part" key={field}>
        <h3>
          <em>0{i + 1}</em>
          {field}
        </h3>
        {editable ? (
          <textarea rows={i === 2 ? 4 : 3} required name={'p' + i} defaultValue={p.content[i]} />
        ) : (
          <p>{p.content[i]}</p>
        )}
      </div>
    ))
  }
  function compare(v) {
    const from = versions[v.plan.base - 1].items
    return Object.values(v.plan.adjusted)
      .filter(
        (i) =>
          dialog ||
          proposal ||
          filter === '全部' ||
          filter === (v.plan.manual.includes(i.id) ? '直接编辑' : '关联调整'),
      )
      .map((i) => (
        <article key={i.id}>
          <div className="bar">
            <h3>{i.name}</h3>
            <small>{v.plan.manual.includes(i.id) ? '直接编辑' : '关联调整'}</small>
            <div className="grow" />
            {!dialog && !proposal && (
              <button className="flat green" onClick={() => go(i.id, true)}>
                查看内容
                <ChevronRight />
              </button>
            )}
          </div>
          <del>
            {from[i.id].name}　{from[i.id].text}
          </del>
          <p>{i.text}</p>
        </article>
      ))
  }
  const shortcuts = adapt
    ? active === 'e60'
      ? ['结尾怎样呼应第 13 集的暗号？']
      : active === 'doctor'
        ? ['许医生怎样保持中立，又能帮到林澄？']
        : active === 'e13' || active === 'e18' || active === 'rescue'
          ? ['怎样保留第 18 集的重逢？', '周屿为什么认得求助暗号？']
          : active !== 'hospital'
            ? ['怎样保留第 18 集的重逢？', '结尾怎样呼应第 13 集的暗号？']
            : [instruct, '换成海湾康复中心会更自然吗？', '怎样保留第 18 集的重逢？']
    : stage === 0
      ? ['这段求助到底是谁发起的？']
      : stage === 2
        ? episode !== 12
          ? ['怎样承接上集的暗号？']
          : ['这句台词再短一点', '让林澄说得委婉一点']
        : ['第 12 集对应原来的哪一集？']
  async function copyScene(whole = false) {
    const text =
      episode !== 12
        ? ['@' + base.hospital.name + '-夜-内', ...extra].join('\n')
        : [
            '@' + base.hospital.name + '-夜-内',
            ...Array.from(body.current.querySelectorAll('.script > p, .script > .dialogue'), (node) =>
              node.classList.contains('dialogue')
                ? '@林澄 “' + db.line + '”'
                : Array.from(node.childNodes, (n) =>
                    n.nodeName === 'Q' ? '“' + n.textContent + '”' : n.textContent,
                  ).join(''),
            ),
          ].join('\n')
    try {
      await navigator.clipboard.writeText(text)
      toast(whole ? '已复制本集节选' : '已复制本场正文')
    } catch {
      modal({ kind: 'copy', text })
    }
  }
  const toggle = () => panel(!right)
  const [marked, mark] = useState('')
  const restore = useRef({})
  function selectStage(i) {
    if (i === stage) return
    restore.current[stage] = { active, group, trail, view }
    navigate(i)
    const dest = restore.current[i]
    if (dest) {
      focus(dest.active)
      section(dest.group)
      remember(dest.trail)
      show(dest.view)
    }
    mark('')
  }
  return (
    <div className={'shell ' + (right ? 'withAI ' : '') + (left ? 'wide' : '')}>
      <Rail {...{ studio, left, rail, modal, busy }} />
      {left && small && <button className="popShade" aria-label="收起项目" onClick={() => rail(false)} />}
      <main inert={busy}>
        <header>
          <button className="icon mobileMenu" title="打开项目" onClick={() => rail(true)}>
            <PanelLeft />
          </button>
          <strong title={project.name}>{project.name}</strong>
          <span className="meta">60 集</span>
          <button className="badge" onClick={() => modal({ kind: 'help' })}>
            原型走读
          </button>
          <div className="grow" />
          {review && (
            <button className="flat" onClick={() => history(head - 1)} title="版本历史">
              <History />
              <span>版本历史</span>
            </button>
          )}
          {!right && (
            <button className="solid" onClick={toggle}>
              <Sparkles />
              助手
            </button>
          )}
        </header>
        <nav>
          {stages.map((name, i) => (
            <button key={name} className={i === stage ? 'active' : ''} onClick={() => selectStage(i)}>
              <span>0{i + 1}</span>
              {name}
            </button>
          ))}
        </nav>
        {review && (
          <div className="workspaceBar">
            <button className="catalog" onClick={() => modal({ kind: 'index' })}>
              <PanelLeft />
              目录
            </button>
            <strong>
              {adapt ? '改编蓝本' : '原剧资料'} V{head}
            </strong>
            <span className="pill">
              {view === 'plan' ? '方案待批准' : view === 'changes' ? '待复核' : '待审阅'}
            </span>
            <div className="grow" />
            {view === 'read' && adapt && (
              <button
                className={'flat contrast ' + (compareOriginal ? 'on' : '')}
                aria-pressed={compareOriginal}
                onClick={() => contrast(!compareOriginal)}
              >
                <Layers />
                对照原剧
              </button>
            )}
            <button className="flat general" onClick={() => modal({ kind: 'note', scope: '全剧' })}>
              全剧意见{notes['全剧'] ? ' •' : ''}
            </button>
            <button onClick={() => modal({ kind: 'list' })}>
              <ListChecks />
              修改清单 · {changes.length}
            </button>
          </div>
        )}
        <div className="desk">
          {review && view === 'read' && (
            <aside className="directory">
              <Index {...{ active, group, go, edits, notes }} records={base} />
            </aside>
          )}
          <div className="scroll" ref={body}>
            <div className="paper" key={stage + '-' + view}>
              {review && view === 'read' && (
                <>
                  {trail.length > 0 && (
                    <button className="return" onClick={back}>
                      <ArrowLeft />
                      返回{trail.at(-1).view === 'changes' ? '本轮变化' : base[trail.at(-1).id].name}
                    </button>
                  )}
                  {head > 1 && (
                    <button className="summary" onClick={() => show('changes')}>
                      <History />
                      查看 V{head} 变化与本版修订方案
                      <ChevronRight />
                    </button>
                  )}
                  {!adapt && <p className="hint">在这里核对原剧。更换人物设定或场景，请前往改编设计。</p>}
                  {group === 4 && (
                    <div className="bar">
                      <h2>分集大纲</h2>
                      <div className="grow" />
                      <button onClick={() => modal({ kind: 'note', scope })}>
                        分集大纲意见{notes[scope] ? ' •' : ''}
                      </button>
                    </div>
                  )}
                  {(group === 4 ? episodes.map((e) => base[e.id]) : [base[active]]).map((row) => (
                    <Record
                      key={row.id}
                      row={row}
                      origin={db[0].versions.at(-1).items[row.id]}
                      edit={edits[row.id]}
                      notes={notes[scope]}
                      compare={compareOriginal}
                      go={go}
                      adapt={adapt}
                      change={() => modal({ kind: 'edit', item: edits[row.id] || row })}
                      revert={() => update(row.id, null)}
                      opinion={() => modal({ kind: 'note', scope })}
                      quote={() => (edits[row.id] ? add(diff.find((c) => c.id === row.id)) : quoteItem(row))}
                    />
                  ))}
                  {group !== 4 && (
                    <div className="paging">
                      {[-1, 1].map((dir) => {
                        const list = items.filter((i) => i.group === group),
                          target = list[list.findIndex((i) => i.id === active) + dir]
                        return target ? (
                          <button key={dir} className="flat" onClick={() => go(target.id)}>
                            {dir < 0 && <ArrowLeft />}
                            {target.name}
                            {dir > 0 && <ArrowRight />}
                          </button>
                        ) : (
                          <span key={dir} />
                        )
                      })}
                    </div>
                  )}
                </>
              )}
              {review && view !== 'read' && (
                <>
                  <button className="flat" onClick={() => show('read')}>
                    <ArrowLeft />
                    返回{stages[stage]}
                  </button>
                  <div className="bar">
                    <h1>{proposal ? '修订方案' : '本轮变化'}</h1>
                    <span className="pill">
                      {proposal ? '待批准 · 基于 V' + plan.base : 'V' + head + ' · 待复核'}
                    </span>
                  </div>
                  {proposal ? (
                    <>
                      <article>
                        <div className="bar planTools">
                          <small>
                            {plan.count ? '生成时纳入全部 ' + plan.count + ' 项修改' : '根据讨论生成'} ·
                            展示预设结果
                          </small>
                          <div className="grow" />
                          <button className="flat green" onClick={() => modal({ kind: 'editPlan' })}>
                            <PenLine />
                            编辑方案
                          </button>
                        </div>
                        {planText(plan)}
                        <details>
                          <summary>演示将应用的变化 · {Object.keys(plan.adjusted).length} 项</summary>
                          {compare({ plan })}
                        </details>
                      </article>
                      {failed && (
                        <p className="note" role="alert">
                          演示执行失败。原版本、修改和方案已保留，可重试。
                        </p>
                      )}
                      <p className="hint">
                        原型使用预设结果。编辑方案会更新记录，执行演示仅应用上方列出的数据。
                      </p>
                    </>
                  ) : (
                    <>
                      <article>
                        <h3>本版修订方案</h3>
                        <p>{current.plan.content[0]}</p>
                        <button className="flat green" onClick={() => history(head - 1)}>
                          查看完整方案 <ChevronRight />
                        </button>
                      </article>
                      <div className="bar changeFilters">
                        <strong>
                          V{current.plan.base} → V{head}
                        </strong>
                        {['全部', '直接编辑', '关联调整'].map((f, k) => {
                          const count = Object.keys(current.plan.adjusted).filter(
                            (id) => !k || current.plan.manual.includes(id) === (k === 1),
                          ).length
                          return (
                            <button
                              key={f}
                              disabled={!count}
                              className={filter === f ? 'on' : ''}
                              onClick={() => filterChanges(f)}
                            >
                              {f} {count}
                            </button>
                          )
                        })}
                      </div>
                      {compare(current)}
                    </>
                  )}
                </>
              )}
              {stage === 2 && (
                <>
                  <div className="bar">
                    <h1>第 {episode} 集</h1>
                    <small>原第 {episode} 集 · 节选</small>
                    <button onClick={() => copyScene(true)} className="solid">
                      复制本集节选
                    </button>
                    <div className="grow" />
                    <select
                      aria-label="切换剧集"
                      value={episode}
                      disabled={pending}
                      onChange={(e) => {
                        episodeTo(+e.target.value)
                        suggest(null)
                        mark('')
                        body.current.scrollTop = 0
                      }}
                    >
                      {[12, 13, 14].map((n) => (
                        <option key={n} value={n}>
                          第 {n} 集
                        </option>
                      ))}
                    </select>
                    {episode === 12 && previous && (
                      <button
                        onClick={() => {
                          set({ ...db, line: previous })
                          undo(null)
                        }}
                      >
                        <Undo2 />
                        撤销
                      </button>
                    )}
                  </div>
                  {episode !== 12 ? (
                    <article className="script">
                      <h3>
                        <MapPin />
                        {base.hospital.name} · 夜 · 内<span className="grow" />
                        <button onClick={() => copyScene()}>复制本场</button>
                      </h3>
                      {extra.map((t) => (
                        <p key={t}>{t}</p>
                      ))}
                    </article>
                  ) : (
                    <>
                      <p className="hint">选中台词或引用整句，请助手试写。接受之前原文不变。</p>
                      <article className="script">
                        <h3>
                          <MapPin />
                          {base.hospital.name} · 夜 · 内<span className="grow" />
                          <button onClick={() => copyScene()}>复制本场</button>
                        </h3>
                        <p>中景，走廊尽头的灯闪了一下。林澄在病床上睁开眼，下意识地伸手去摸床头柜。</p>
                        <p>手机不在。门边的人影动了动。</p>
                        <p>
                          <b>@林远</b> 把手伸到她面前。<q>东西呢？</q>
                        </p>
                        <p>近景，林澄把手往被子里缩了缩，抬眼盯着哥哥。</p>
                        <div className="dialogue">
                          <strong>@林澄</strong>{' '}
                          <q
                            onMouseUp={() => {
                              const text = getSelection()?.toString().trim()
                              mark(text || '')
                            }}
                          >
                            {db.line}
                          </q>
                          <div className="bar">
                            <button
                              className="flat green"
                              onClick={() => {
                                add({
                                  id: 'line',
                                  title: marked ? '第 12 集 · 台词选区' : '第 12 集 · 林澄',
                                  text: marked || db.line,
                                })
                                mark('')
                              }}
                            >
                              <Quote />
                              {marked ? '引用选区' : '引用台词'}
                            </button>
                            <button
                              onClick={() => {
                                panel(true)
                                send('让林澄这句话更有火气')
                              }}
                            >
                              <WandSparkles />
                              试写一句
                            </button>
                          </div>
                        </div>
                        {preview !== null && (
                          <div className="suggest">
                            <h3>修改预览</h3>
                            <del>{db.line}</del>
                            <p>{lines[preview]}</p>
                            <footer>
                              <button onClick={() => suggest(null)}>放弃</button>
                              <button onClick={() => suggest((preview + 1) % 3)}>换一句</button>
                              <button
                                className="solid"
                                onClick={() => {
                                  mark('')
                                  undo(db.line)
                                  set({ ...db, line: lines[preview] })
                                  suggest(null)
                                  toast('台词已保存')
                                }}
                              >
                                接受修改
                              </button>
                            </footer>
                          </div>
                        )}
                        <p>林远缓缓收回手，转身拉上百叶窗。</p>
                      </article>
                    </>
                  )}
                </>
              )}
              {stage === 3 && (
                <>
                  <h1>交付预览</h1>
                  <p className="hint">这里可以向助手查询交付内容，需修改时回到相应阶段。</p>
                  <article>
                    <h3>
                      <Files />
                      中文剧本 · 60 集
                    </h3>
                    <p>第 12 集　{db.line}</p>
                    <button
                      onClick={() => {
                        episodeTo(12)
                        navigate(2)
                      }}
                    >
                      返回剧本
                    </button>
                  </article>
                  <article>
                    <h3>
                      <Layers />
                      剧集映射表
                    </h3>
                    <p>逐集保留 · 共 60 集</p>
                    <details>
                      <summary>查看剧集映射</summary>
                      {Array.from({ length: 60 }, (_, i) => (
                        <p key={i}>
                          第 {i + 1} 集　←　原第 {i + 1} 集
                        </p>
                      ))}
                    </details>
                    <button onClick={() => toast('已模拟导出剧集映射表 · 不生成文件')}>
                      导出 Excel · 演示
                    </button>
                  </article>
                </>
              )}
            </div>
          </div>
        </div>
        {review && (
          <footer className="dock">
            {proposal ? (
              <>
                <button
                  onClick={() => {
                    add({ id: 'plan', title: '待审方案', text: plan.content.join('\n') })
                  }}
                >
                  继续讨论
                </button>
                <div className="grow" />
                <small>执行后生成 V{head + 1}，仍需复核</small>
                {plan.rev !== rev ? (
                  <>
                    <small className="stale">草稿已变化</small>
                    <button className="solid" onClick={build}>
                      重新生成方案
                    </button>
                  </>
                ) : (
                  <button className="solid" disabled={pending} onClick={execute}>
                    <Check />
                    {failed ? '重新执行' : '批准并执行'}
                  </button>
                )}
              </>
            ) : (
              <>
                <small>
                  {view === 'changes'
                    ? '演示新版 · 尚未确认'
                    : plan
                      ? '方案已保存'
                      : changes.length
                        ? '本轮 ' + changes.length + ' 项修改 · 已保存'
                        : '已保存到本机'}
                </small>
                <div className="grow" />
                {view === 'changes' ? (
                  <button onClick={() => show('read')}>查看完整版本</button>
                ) : plan ? (
                  <button className="solid" onClick={reviewPlan}>
                    查看待审方案
                    <ArrowRight />
                  </button>
                ) : !changes.length ? (
                  <button className="solid" onClick={() => modal({ kind: 'confirm' })}>
                    <Check />
                    确认{adapt ? '改编蓝本' : '原剧理解'}
                  </button>
                ) : (
                  <button
                    className="solid"
                    onClick={build}
                    disabled={(!changes.length && !topic.trim()) || pending}
                  >
                    <ClipboardList />
                    生成修订方案
                  </button>
                )}
              </>
            )}
          </footer>
        )}
      </main>
      {right && (
        <>
          <div className="shade" onClick={toggle} />
          <aside className="chat" inert={busy}>
            <header>
              <Sparkles />
              <strong>编剧助手</strong>
              <div className="grow" />
              <button
                className="icon"
                title="新讨论"
                onClick={() => {
                  fresh()
                  toast('已开启新讨论，草稿和方案仍保留')
                }}
              >
                <Plus />
              </button>
              <button className="icon" title="收起助手" onClick={toggle}>
                <PanelRightClose />
              </button>
            </header>
            <div className="context">
              <span className="dot" />
              <span title={path}>正在看 · {path.split(' / ').at(-1)}</span>
              <div className="grow" />
              <select
                aria-label="演示内核"
                value={model}
                onChange={(e) => {
                  choose(e.target.value)
                  pick('')
                  fresh()
                  toast('已切换演示内核，开启新讨论')
                }}
              >
                {roles.map((r) => (
                  <option key={r}>{r}</option>
                ))}
              </select>
            </div>
            <div className="engine">
              <small>模型 · 演示</small>
              <select
                aria-label="演示模型"
                value={variant}
                onChange={(e) => {
                  pick(e.target.value)
                  toast('已调整本次讨论的演示模型')
                }}
              >
                <option value="">跟随内核配置</option>
                {models[model].map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
            </div>
            <div className="feed">
              {!chat.length && (
                <div className="welcome">
                  <div className="spark">
                    <Sparkles />
                  </div>
                  <h2>
                    {adapt
                      ? '想怎么改这段故事？'
                      : stage === 0
                        ? '一起核对原剧'
                        : stage === 2
                          ? '想试试另一种说法？'
                          : '核对交付内容'}
                  </h2>
                  <p>
                    {adapt
                      ? '讨论不会改动蓝本，批准方案后才会执行。下方是本剧的示例问题。'
                      : '试试下面的问题，或引用左侧内容。'}
                  </p>
                  {shortcuts.map((t) => (
                    <button className="shortcut" key={t} onClick={() => send(t)}>
                      {t}
                      <ArrowUp />
                    </button>
                  ))}
                </div>
              )}
              {chat.map((m, i) => (
                <div key={i} className={m.user ? 'user' : 'answer'}>
                  {m.user ? (
                    <small>{m.origin}</small>
                  ) : (
                    <strong>
                      <Sparkles />
                      编剧助手
                    </strong>
                  )}
                  {m.refs?.map((r) => (
                    <details key={r.id}>
                      <summary>{r.title}</summary>
                      {r.text}
                    </details>
                  ))}
                  <p>{m.text}</p>
                </div>
              ))}
              {pending && <div className="answer">正在整理思路…</div>}
              {!pending && chat.at(-1)?.stage === stage && review && (
                <>
                  <p className="hint">
                    将汇总本阶段讨论{changes.length ? '和本轮全部 ' + changes.length + ' 项修改' : ''}
                    。未发送的输入不会纳入。
                  </p>
                  <button className="solid full" onClick={build}>
                    <ClipboardList />
                    {plan ? '更新修订方案' : '生成修订方案'}
                  </button>
                </>
              )}
              {stage === 2 && preview !== null && (
                <button
                  className="solid full"
                  onClick={() => {
                    if (innerWidth < 980) panel(false)
                    document.querySelector('.suggest')?.scrollIntoView({ block: 'nearest' })
                  }}
                >
                  查看修改预览
                </button>
              )}
              <div ref={bottom} />
            </div>
            <div className="composer">
              <div className="chips">
                {refs.length > 0 && <small>已引用</small>}
                {refs.map((r, i) => (
                  <div key={i}>
                    <button title={r.text} onClick={() => modal({ kind: 'ref', ref: r })}>
                      <Quote />
                      {r.title}
                    </button>
                    <button title="移除引用" onClick={() => attach(refs.filter((x) => x !== r))}>
                      <X />
                    </button>
                  </div>
                ))}
              </div>
              <textarea
                ref={box}
                value={input}
                rows={3}
                onChange={(e) => type(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault()
                    send()
                  }
                }}
                placeholder="说说你的想法，或引用内容…"
              />
              <div className="bar">
                {review && (
                  <button className="flat" onClick={() => modal({ kind: 'list' })}>
                    <Plus />
                    引用修改
                  </button>
                )}
                <div className="grow" />
                <button
                  className="solid icon"
                  disabled={!pending && !input.trim()}
                  title={pending ? '停止' : '发送'}
                  onClick={() => (pending ? stop() : send())}
                >
                  {pending ? <Square /> : <ArrowUp />}
                </button>
              </div>
            </div>
            <small className="foot">对话不保存 · 回复为预设样例</small>
          </aside>
        </>
      )}
      {dialog && (
        <Dialog key={dialog.kind} close={() => modal(null)}>
          <StudioDialog
            studio={studio}
            kind={dialog.kind}
            modal={modal}
            models={models}
            apply={(v) => {
              modal(null)
              toast('模拟切换至' + v)
            }}
            enter={() => {
              navigate(2)
              toast(
                dialog.kind === 'failure'
                  ? '已补齐第 32 集并完成衔接检查 · 演示'
                  : '已完成 60 集写作与衔接检查 · 展示 3 集节选',
              )
            }}
          />
          {dialog.kind === 'copy' && (
            <>
              <h2>请手动复制正文</h2>
              <textarea
                aria-label="本场正文"
                rows={10}
                readOnly
                value={dialog.text}
                onFocus={(e) => e.target.select()}
              />
            </>
          )}
          {dialog.kind === 'confirm' && (
            <>
              <h2>
                确认{adapt ? '改编蓝本' : '原剧理解'} V{head}？
              </h2>
              <p>
                当前整版将用于{adapt ? '正式写作，确认后另行启动写作' : '改编设计'}
                。原型仅演示进入下一阶段。
              </p>
              <footer>
                <button onClick={() => modal(null)}>继续审阅</button>
                <button className="solid" onClick={() => (adapt ? modal({ kind: 'write' }) : navigate(1))}>
                  {adapt ? '确认并查看写作设置' : '进入改编设计'}
                </button>
              </footer>
            </>
          )}
          {dialog.kind === 'index' && (
            <>
              <h2>资料目录</h2>
              <Index {...{ active, group, go, edits, notes }} records={base} />
              <button onClick={() => modal({ kind: 'note', scope: '全剧' })}>全剧意见</button>
            </>
          )}
          {dialog.kind === 'help' && (
            <>
              <h2>双主题工作台 · 原型走读</h2>
              <p>
                这是独立的合成样例。每个阶段都可自由进入，回复和执行结果为预设演示，不连接真实模型或项目。
              </p>
              <p>① 在「改编设计」引用医院，点击助手里的建议问题，生成方案并批准。打开版本历史查看记录。</p>
              <p>② 也可以编辑场景、写场景意见，在修改清单直接生成方案。</p>
              <p>③ 打开「剧本」试写台词，预览后决定是否接受。</p>
              <label>
                <input type="checkbox" checked={fault} onChange={(e) => faultMode(e.target.checked)} />
                模拟下次批准后执行失败
              </label>
              <div className="bar">
                <button onClick={() => modal({ kind: 'failure' })}>写作中断与恢复</button>
                <button onClick={() => modal({ kind: 'conflict' })}>同步冲突</button>
                <button onClick={() => modal({ kind: 'update' })}>更新失败</button>
              </div>
              <button onClick={() => modal({ kind: 'reset' })}>重置样例</button>
            </>
          )}
          {dialog.kind === 'reset' && (
            <>
              <h2>重新体验样例？</h2>
              <p>仅清除当前样例项目的演示进度。</p>
              <button
                className="solid"
                onClick={() => {
                  restore.current = {}
                  position.current = {}
                  episodeTo(12)
                  set(seed())
                  fresh()
                  undo(null)
                  faultMode(false)
                  navigate(1)
                  panel(innerWidth > 980)
                }}
              >
                确认重置
              </button>
            </>
          )}
          {dialog.kind === 'ref' && (
            <>
              <h2>{dialog.ref.title}</h2>
              <small>
                {dialog.ref.origin} · V{dialog.ref.version}
              </small>
              <p>{dialog.ref.text}</p>
            </>
          )}
          {dialog.kind === 'edit' && <Edit item={dialog.item} save={(i, a) => update(i.id, i, false, a)} />}
          {dialog.kind === 'note' && (
            <Edit
              scope={dialog.scope}
              text={notes[dialog.scope]}
              save={(v, a) => update(dialog.scope, v, true, a)}
            />
          )}
          {dialog.kind === 'editPlan' && (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                const form = new FormData(e.target)
                patch({ plan: { ...plan, content: fields.map((_, i) => form.get('p' + i)) } })
                modal(null)
              }}
            >
              <h2>编辑方案</h2>
              {planText(plan, true)}
              <button className="solid">保存方案</button>
            </form>
          )}
          {dialog.kind === 'list' && (
            <>
              <h2>本轮修改 · {changes.length}</h2>
              {!changes.length ? (
                <p>还没有修改。编辑具体内容，或在分类页写下意见。</p>
              ) : (
                <form
                  onSubmit={(e) => {
                    e.preventDefault()
                    const data = new FormData(e.target),
                      list = changes.filter((c) => data.has(c.id))
                    if (list.length) add(...list)
                    else toast('请先选择修改')
                  }}
                >
                  <p className="hint">勾选项只用于讨论。生成方案时会纳入本轮的全部修改。</p>
                  {changes.map((c) => (
                    <div className="change" key={c.id}>
                      <label>
                        <input name={c.id} type="checkbox" defaultChecked />
                        {c.title}
                      </label>
                      <p>{c.text}</p>
                    </div>
                  ))}
                  <footer>
                    <button>添加所选到会话</button>
                    <button type="button" className="solid" onClick={build}>
                      用全部修改生成方案
                    </button>
                  </footer>
                </form>
              )}
            </>
          )}
          {dialog.kind === 'history' && (
            <>
              <h2>版本历史 · {stages[stage]}</h2>
              <div className="bar">
                {versions.map((v, i) => (
                  <button key={i} className={v === latest ? 'solid' : ''} onClick={() => history(i)}>
                    V{i + 1}
                  </button>
                ))}
              </div>
              {latest.plan ? (
                <>
                  <h3>本版修订方案</h3>
                  {planText(latest.plan)}
                  <button
                    onClick={() =>
                      add({
                        id: 'version' + dialog.index,
                        version: dialog.index + 1,
                        origin: stages[stage] + ' / 历史方案',
                        title: 'V' + (dialog.index + 1) + ' 修订方案',
                        text: latest.plan.content.join('\n'),
                      })
                    }
                  >
                    引用方案到会话
                  </button>
                  <details>
                    <summary>查看实际变化</summary>
                    {compare(latest)}
                  </details>
                </>
              ) : (
                <p>初始版本，没有修订方案。</p>
              )}
            </>
          )}
        </Dialog>
      )}
      {busy && (
        <div className="busy">
          <strong>
            正在按方案修订 · V{head} → V{head + 1}
          </strong>
          <progress />
        </div>
      )}
      {msg && <div className="toast">{msg}</div>}
    </div>
  )
}
createRoot(document.querySelector('#root')).render(<Studio Editor={App} />)
