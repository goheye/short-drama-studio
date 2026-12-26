import React, { useState, useEffect } from 'react'
import {
  PanelLeft,
  Plus,
  Search,
  BookOpen,
  Settings,
  Cloud,
  CloudOff,
  Moon,
  Sun,
  Monitor,
  Check,
  FileText,
  Upload,
  ArrowRight,
  TriangleAlert,
  Archive,
  RotateCcw,
  RefreshCw,
  SlidersHorizontal,
} from 'lucide-react'
import { Harbor } from '../src/appearance/Harbor.tsx'

const media = matchMedia('(prefers-color-scheme: dark)')
function resolve() {
  const r = document.documentElement
  r.dataset.active =
    r.dataset.preference === 'system' ? (media.matches ? 'dark' : 'light') : r.dataset.preference
}
function stored(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem('walk-' + key)) ?? fallback
  } catch {
    return fallback
  }
}
function saved(k, v) {
  try {
    localStorage.setItem('walk-' + k, JSON.stringify(v))
  } catch {}
}
const modes = { light: ['暖纸', Sun], dark: ['夜航', Moon], system: ['跟随系统', Monitor] }
const defaults = { engine: 'DSH', parallel: 6, cloud: false, delay: 30, model: '' }
export function Studio({ Editor }) {
  const [projects, update] = useState(() => stored('projects', [{ id: 'sample', name: '潮汐之后' }]))
  const [id, open] = useState(() => stored('active', 'sample'))
  const [prefs, set] = useState(() => stored('options', defaults))
  const [theme, select] = useState(() => document.documentElement.dataset.preference)
  const [night, dark] = useState(media.matches)
  useEffect(() => {
    const sync = () => {
      resolve()
      dark(media.matches)
    }
    media.addEventListener('change', sync)
    sync()
    return () => media.removeEventListener('change', sync)
  }, [])
  function choose(v) {
    document.documentElement.dataset.preference = v
    resolve()
    saved('theme', v)
    select(v)
  }
  function settings(v) {
    set(v)
    saved('options', v)
  }
  function list(v) {
    update(v)
    saved('projects', v)
  }
  function switchTo(v) {
    open(v)
    saved('active', v)
  }
  function create(name) {
    const p = { name, id: String(Date.now()) }
    list([p, ...projects])
    switchTo(p.id)
  }
  const project = projects.find((p) => p.id === id && !p.archived) ?? projects.find((p) => !p.archived)
  const effective = theme === 'system' ? (night ? 'dark' : 'light') : theme
  const context = { project, projects, create, list, switchTo, prefs, settings, theme, effective, choose }
  return <Editor key={project.id} studio={context} />
}

export function Rail({ studio, left, rail, modal, busy }) {
  const { project, projects, switchTo, prefs, theme, effective, choose } = studio
  const [query, find] = useState('')
  const filtered = projects.filter((p) => !p.archived && p.name.includes(query.trim()))
  const Theme = modes[effective][1]
  function action(label, Icon, fn, cls = '') {
    return (
      <button title={label} aria-label={label} className={cls} onClick={fn}>
        <Icon />
        {left && label}
      </button>
    )
  }
  const launch = (kind) => () => {
    modal({ kind })
    if (innerWidth < 1360) rail(false)
  }
  return (
    <aside className="rail" inert={busy}>
      <button className="brand" title="切换项目侧栏" onClick={() => rail(!left)}>
        <img src="./studio.ico" alt="" />
        {left && (
          <>
            编剧工作台
            <span className="grow" />
            <PanelLeft />
          </>
        )}
      </button>
      {action('新建项目', Plus, launch('create'), 'newProject')}
      {left ? (
        <>
          <label className="search">
            <Search />
            <input
              type="search"
              placeholder="搜索项目"
              value={query}
              onChange={(e) => find(e.target.value)}
            />
          </label>
          <small>我的项目　{filtered.length}</small>
          <div className="projects">
            {filtered.map((p) => (
              <button
                className={p.id === project.id ? 'project' : ''}
                key={p.id}
                onClick={() => {
                  switchTo(p.id)
                  if (innerWidth < 1360) rail(false)
                }}
              >
                <BookOpen />
                <span>{p.name}</span>
              </button>
            ))}
            {!filtered.length && <small>没有匹配的项目</small>}
          </div>
        </>
      ) : (
        action('项目', PanelLeft, () => rail(true))
      )}
      <div className="grow" />
      {action('管理项目', Archive, launch('manage'))}
      {action(prefs.cloud ? '已同步 · 演示' : '本地模式', prefs.cloud ? Cloud : CloudOff, launch('cloud'))}
      <div className="railEnd">
        {action('设置', Settings, launch('options'))}
        <button
          title="切换日夜"
          aria-label="切换日夜"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => choose(effective === 'dark' ? 'light' : 'dark')}
        >
          <Theme />
          {left && modes[theme][0]}
        </button>
      </div>
    </aside>
  )
}
export function StudioDialog({ studio, kind, modal, models, apply, enter }) {
  const { project, projects, create, list, prefs, settings, theme, effective, choose } = studio
  const [draft, edit] = useState(prefs)
  const [name, rename] = useState('潮汐之后 · 试改 ' + projects.length)
  const [loaded, load] = useState(false)
  const [choice, pick] = useState('')
  const [archive, hide] = useState(false)
  const close = () => modal(null)
  const show = (kind) => modal({ kind })
  const duplicate = projects.some((p) => p.name === name.trim())
  switch (kind) {
    case 'create':
      return (
        <>
          <Harbor />
          <h2>新建项目</h2>
          <p>使用合成的 60 集 Word 样例体验导入。不会读取本机文件。</p>
          {!loaded ? (
            <button className="drop" onClick={() => load(true)}>
              <Upload />
              选择样例原稿 · 潮汐之后.docx
            </button>
          ) : (
            <>
              <article>
                <h3>
                  <FileText />
                  潮汐之后.docx
                </h3>
                <p>已识别 60 集 · 集号连续 · 正文完整</p>
              </article>
              <label>
                项目名称
                <input maxLength={36} value={name} onChange={(e) => rename(e.target.value)} />
              </label>
              {duplicate && <small>已有同名项目</small>}
              <footer>
                <button onClick={() => load(false)}>重新选择</button>
                <button
                  className="solid"
                  disabled={!name.trim() || duplicate}
                  onClick={() => create(name.trim())}
                >
                  开始原剧理解 <ArrowRight />
                </button>
              </footer>
            </>
          )}
        </>
      )
    case 'manage':
      return (
        <>
          <h2>管理项目</h2>
          <div className="bar">
            {['使用中', '已归档'].map((t, i) => (
              <button key={t} className={archive === !!i ? 'on' : ''} onClick={() => hide(!!i)}>
                {t}
              </button>
            ))}
          </div>
          {projects
            .filter((p) => !!p.archived === archive)
            .map((p) => (
              <article key={p.id} className="bar">
                <BookOpen />
                {p.name}
                <div className="grow" />
                {p.id === project.id ? (
                  <small>当前项目</small>
                ) : (
                  <button
                    onClick={() =>
                      list(projects.map((a) => (a.id === p.id ? { ...p, archived: !archive } : a)))
                    }
                  >
                    {archive ? '恢复' : '归档'}
                  </button>
                )}
              </article>
            ))}
          {archive && !projects.some((p) => p.archived) && <p>暂无归档项目</p>}
        </>
      )
    case 'options':
      return (
        <>
          <h2>工作台设置</h2>
          <h3>外观</h3>
          <div className="choices">
            {Object.entries(modes).map(([id, [text, Icon]]) => (
              <button
                key={id}
                aria-pressed={theme === id}
                className={theme === id ? 'on' : ''}
                onClick={() => choose(id)}
              >
                <Icon />
                {text}
              </button>
            ))}
          </div>
          <small>当前为{modes[effective][0]}，选择后立即生效，仅保存在此浏览器。</small>
          <h3>
            <SlidersHorizontal />
            任务默认值 · 演示
          </h3>
          <div className="choices">
            {Object.keys(models).map((m) => (
              <button
                key={m}
                className={draft.engine === m ? 'on' : ''}
                onClick={() => edit({ ...draft, engine: m, model: '' })}
              >
                {m}
              </button>
            ))}
          </div>
          <label className="bar">
            全局模型
            <div className="grow" />
            <select value={draft.model} onChange={(e) => edit({ ...draft, model: e.target.value })}>
              <option value="">跟随内核配置</option>
              {models[draft.engine].map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
          </label>
          <label className="bar">
            并行批次
            <div className="grow" />
            <select
              value={draft.parallel}
              onChange={(e) => edit({ ...draft, parallel: Number(e.target.value) })}
            >
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
          <footer>
            <button onClick={() => show('update')}>检查更新</button>
            <button
              className="solid"
              onClick={() => {
                settings(draft)
                close()
              }}
            >
              保存任务设置
            </button>
          </footer>
        </>
      )
    case 'cloud':
      return (
        <>
          <h2>账号与同步</h2>
          <article>
            <h3>
              <Cloud />
              {prefs.cloud ? '林编剧 · 已同步' : '仅在本机工作'}
            </h3>
            <p>
              {prefs.cloud ? '本机与云端项目一致。' : '登录后可在另一台电脑继续全部项目。'}{' '}
              本页只模拟同步，不发送数据。
            </p>
          </article>
          {prefs.cloud && (
            <>
              <label className="bar">
                停止编辑后同步
                <div className="grow" />
                <select
                  value={prefs.delay}
                  onChange={(e) => settings({ ...prefs, delay: Number(e.target.value) })}
                >
                  {[10, 30, 60, 120].map((n) => (
                    <option key={n} value={n}>
                      {n} 秒
                    </option>
                  ))}
                </select>
              </label>
              <button onClick={() => show('conflict')}>模拟双端修改</button>
            </>
          )}
          <footer>
            <button className="solid" onClick={() => settings({ ...prefs, cloud: !prefs.cloud })}>
              {prefs.cloud ? '退出演示账号' : '使用演示账号开启同步'}
            </button>
          </footer>
        </>
      )
    case 'conflict':
      return (
        <>
          <h2>选择要继续的版本</h2>
          <p>《{project.name}》有两份修改。保留另一份以便恢复。</p>
          {[
            '本机 · 家里　20:16｜改编蓝本 V2，修改了医院场景与第 13 集。',
            '云端 · 公司　18:40｜改编蓝本 V2，补充了许医生的动机。',
          ].map((t) => (
            <button className={'version ' + (choice === t ? 'on' : '')} key={t} onClick={() => pick(t)}>
              {choice === t && <Check />}
              {t}
            </button>
          ))}
          <footer>
            <button disabled={!choice} className="solid" onClick={() => apply(choice.split('｜')[0])}>
              使用所选版本
            </button>
          </footer>
        </>
      )
    case 'update':
      return (
        <>
          <h2>工作台更新</h2>
          <article>
            <h3>
              <TriangleAlert />
              更新包下载中断
            </h3>
            <p>当前版本可继续使用。请检查网络后重试。</p>
          </article>
          <button onClick={() => show('ready')}>
            <RefreshCw />
            重新下载
          </button>
        </>
      )
    case 'ready':
      return (
        <>
          <h2>已准备好更新</h2>
          <p>演示下载完成，不会实际安装或退出工作台。</p>
          <button onClick={close}>返回工作台</button>
        </>
      )
    case 'write':
      return (
        <>
          <h2>开始正式写作</h2>
          <p>使用确认后的蓝本分 6 批写作，每批 10 集。完成后统一检查衔接。</p>
          <article>
            {prefs.engine} · {prefs.model || '跟随内核配置'} · 同时 {prefs.parallel} 批
          </article>
          <footer>
            <button className="solid" onClick={() => show('running')}>
              开始写作
            </button>
          </footer>
        </>
      )
    case 'running':
      return (
        <>
          <h2>正式写作 · 演示</h2>
          <progress max="60" value="40" />
          <h3>已完成 40 / 60 集</h3>
          <p>已保存 4 批，剩余 2 批。完成后将统一检查跨集衔接。</p>
          <button className="solid" onClick={enter}>
            跳到完成并查看剧本
          </button>
        </>
      )
    case 'failure':
      return (
        <>
          <h2>正式写作暂停</h2>
          <progress max="60" value="59" />
          <h3>已保存 59 / 60 集</h3>
          <p>第 32 集遇到模型限流。其余结果已经保留，继续时只补齐缺失内容。</p>
          <button className="solid" onClick={enter}>
            <RotateCcw />
            继续生成
          </button>
        </>
      )
    default:
      return null
  }
}
