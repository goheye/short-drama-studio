import { Appearance } from '../../shared/appearance/Appearance.tsx'
import { createPortal } from 'react-dom'
import { useEffect, useState } from 'react'
import { Settings2, RefreshCw, Palette, Cpu, HardDrive, Cloud, Info, Search } from 'lucide-react'
import './settings.css'
import { Storage } from './Storage.tsx'
import { Dialog } from '../../shared/Dialog.tsx'
import {
  engines,
  stages,
  type Settings,
  type Engine,
  type Catalog,
  type Stage,
} from '../../../shared/contracts/settings.ts'

async function api<T>(path: string, data?: unknown): Promise<T> {
  const r = await fetch(
    '/api/' + path,
    data
      ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }
      : {},
  )
  const body = await r.json()
  if (!r.ok) throw Error(body.error)
  return body
}
export function SettingsButton({ label = '设置', compact = false }: { label?: string; compact?: boolean }) {
  const [open, toggle] = useState(false)
  return (
    <>
      <button aria-label={label} title={label} onClick={() => toggle(true)}>
        <Settings2 />
        {!compact && label}
      </button>
      {open &&
        createPortal(<Panel adjust={label === '调整设置'} close={() => toggle(false)} />, document.body)}
    </>
  )
}
const keys = Object.keys(engines) as Engine[]
const modules = Object.keys(stages) as Stage[]
const pages = [
  ['外观', Palette, '颜色 配色 主题 暖纸 深色 浅色 显示模式 跟随系统 强调色 底色'],
  [
    '模型与任务',
    Cpu,
    '内核 Agent DSH Codex Claude Code 全局 推理强度 分阶段 正式写作 原剧 改编 批次 每批集数 并发 限流 429',
  ],
  ['存储与备份', HardDrive, '路径 位置 迁移 项目库 导出 交付 恢复 空间'],
  ['账号与同步', Cloud, '登录 密码 云端 设备 冲突 定时 频率 恢复副本'],
  ['关于与更新', Info, '诊断 反馈 版本 自动检查 升级 安装'],
] as const
function Panel({ close, adjust }: { close: () => void; adjust: boolean }) {
  const [page, go] = useState(adjust ? 1 : 0),
    [query, search] = useState(''),
    [advanced, expand] = useState(adjust)
  const [initial, remember] = useState<Settings>()
  const [storageBusy, lock] = useState(false)
  const visible = pages.filter(([title, , keywords]) =>
    (title + keywords).toLowerCase().includes(query.trim().toLowerCase()),
  )
  function jump(idx: number) {
    if (idx === 1 && query.trim()) expand(true)
    search('')
    go(idx)
  }

  const [version, showVersion] = useState('')
  const [data, set] = useState<Settings>()
  const [list, update] = useState<Partial<Record<Engine, Catalog | null>>>({})
  const [error, warn] = useState('')
  const [busy, save] = useState(false)
  const [refresh, scan] = useState(0)
  useEffect(() => {
    api<{ version: string }>('runtime')
      .then((r) => showVersion(r.version === 'dev' ? '开发版' : r.version))
      .catch(() => showVersion('无法读取，请重新启动工作台'))
    api<Settings>('settings')
      .then((v) => {
        remember(v)
        set(v)
      })
      .catch((e) => warn(e.message))
  }, [])
  useEffect(() => {
    if (page !== 1) return
    let live = true
    update({})
    for (const engine of keys)
      api<Catalog>('catalog', { engine, model: '' })
        .catch(() => null)
        .then((c) => {
          if (live) update((prev) => ({ ...prev, [engine]: c }))
        })
    return () => {
      live = false
    }
  }, [refresh, page])
  const [specific, selected] = useState<Catalog | null>()
  const custom = data?.engine === 'dsh' && data.model
  useEffect(() => {
    let live = true
    selected(undefined)
    if (custom)
      api<Catalog>('catalog', { engine: 'dsh', model: custom })
        .catch(() => null)
        .then((c) => {
          if (live) selected(c)
        })
    return () => {
      live = false
    }
  }, [custom, refresh])
  const catalog = data && list[data.engine]
  const current = catalog?.models.find((m) => m.id === catalog.current)
  const groups = new Map<string, Catalog['models']>()
  for (const item of catalog?.models ?? []) {
    const key = item.groupId ?? ''
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)!.push(item)
  }
  const options = (model: string, inherit = false) => (
    <>
      <option value="">
        {inherit
          ? '继承全局模型'
          : '跟随内核配置' +
            (data?.engine === 'dsh' && current
              ? ' · ' + [current.group, current.name].filter(Boolean).join(' / ')
              : '')}
      </option>
      {model && !catalog?.models.some((m) => m.id === model) && (
        <option value={model} disabled>
          {catalog ? '已不可用，请重新选择' : '等待检测'}
        </option>
      )}
      {Array.from(groups, ([key, items]) => {
        const rows = items.map((m) => (
          <option key={m.id} value={m.id}>
            {m.name}
          </option>
        ))
        return key ? (
          <optgroup key={key} label={items[0].group || key}>
            {rows}
          </optgroup>
        ) : (
          rows
        )
      })}
    </>
  )
  const efforts =
    (custom ? specific : catalog)?.models
      .find((m) => m.id === (data?.model || catalog?.current))
      ?.efforts.filter(Boolean) ?? []
  function leave() {
    if (
      !busy &&
      !storageBusy &&
      (JSON.stringify(initial) === JSON.stringify(data) ||
        confirm('放弃尚未保存的模型设置？外观选择会保留。'))
    )
      close()
  }
  return (
    <Dialog close={leave} busy={busy || storageBusy}>
      <div className="settingsShell" id="prefs">
        <div className="rail">
          <h2>设置</h2>
          <div className="lookup">
            <Search />
            <input
              aria-label="搜索设置"
              type="search"
              placeholder="搜索设置"
              value={query}
              onChange={(e) => search(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing && visible.length)
                  jump(pages.indexOf(visible[0]))
              }}
            />
          </div>
          <div className="categories">
            {visible.map((p) => {
              const Icon = p[1]
              return (
                <button
                  key={p[0]}
                  aria-pressed={page === pages.indexOf(p)}
                  className={page === pages.indexOf(p) ? 'here' : ''}
                  onClick={() => jump(pages.indexOf(p))}
                >
                  <Icon />
                  {p[0]}
                </button>
              )
            })}
            {!visible.length && <small>未找到对应设置</small>}
          </div>
          <small className="version">当前运行版本 · {version}</small>
        </div>
        <div className="prefView" key={page}>
          <h2>{pages[page][0]}</h2>
          {page === 0 && <Appearance close={leave} />}
          {page === 2 && <Storage dirty={JSON.stringify(initial) !== JSON.stringify(data)} lock={lock} />}
          {page === 3 && (
            <>
              <p>登录不会自动同步。开启后，本机所有项目（含归档、原稿和交付文件）都将上传。</p>
              <div className="setline">
                <div>
                  账号与云端同步<p className="hintText">登录、同步频率、项目冲突和恢复副本</p>
                </div>
                <button onClick={() => window.dispatchEvent(new Event('account-workbench'))}>
                  管理账号与同步
                </button>
              </div>
            </>
          )}
          {page === 4 && (
            <>
              <p>出海改编工作台 · {version}</p>
              <div className="setline">
                <div>
                  更新与诊断<p className="hintText">检查版本、管理自动检查、预览或导出诊断。</p>
                </div>
                <button onClick={() => window.dispatchEvent(new Event('about-workbench'))}>
                  关于与更新 · 诊断反馈
                </button>
              </div>
            </>
          )}
          {page === 1 && (
            <div className="pref">
              <div className="flex">
                <strong>Agent 内核</strong>
                <button
                  className="right"
                  onClick={() => {
                    warn('')
                    scan((n) => n + 1)
                  }}
                >
                  <RefreshCw />
                  重新检测
                </button>
              </div>
              {data && (
                <>
                  <div className="hosts">
                    {keys.map((k) => (
                      <button
                        key={k}
                        aria-pressed={k === data.engine}
                        disabled={!list[k]?.models.length}
                        onClick={() => {
                          if (k === data.engine) return
                          const next = structuredClone(data)
                          for (const key of modules) next.stages[key].model = ''
                          set({ ...next, engine: k, effort: '', model: '' })
                          warn('')
                        }}
                      >
                        {engines[k]}
                        <small>
                          {list[k] === undefined
                            ? '检测中…'
                            : !list[k]
                              ? '检测失败'
                              : list[k]?.models.length
                                ? list[k]?.models.length + ' 个模型选项'
                                : '无模型选项'}
                        </small>
                      </button>
                    ))}
                  </div>
                  <small>选项由本机内核提供。检测不发送剧本，也不验证模型额度。</small>
                  <div className="prefModels">
                    <label>
                      全局模型
                      <select
                        value={data.model}
                        onChange={(e) => set({ ...data, model: e.target.value, effort: '' })}
                      >
                        {options(data.model)}
                      </select>
                    </label>
                    <label>
                      推理强度
                      <select
                        disabled={!efforts.length}
                        value={data.effort}
                        onChange={(e) => set({ ...data, effort: e.target.value })}
                      >
                        <option value="">跟随内核配置</option>
                        {efforts.map((v) => (
                          <option key={v}>{v}</option>
                        ))}
                      </select>
                    </label>
                  </div>
                  {catalog === null && (
                    <div className="alert">无法读取模型。请确认内核已安装并已配置模型，再重新检测。</div>
                  )}
                  {custom && specific === null && <div className="alert">无法选择该模型，请重新选择。</div>}
                  <details open={advanced} onToggle={(e) => expand(e.currentTarget.open)}>
                    <summary>分阶段设置 · 模型、批次与并发</summary>
                    <div className="prefRow">
                      <span>阶段</span>
                      <span>使用模型</span>
                      <span>每批集数</span>
                      <span>最大并发</span>
                    </div>
                    {modules.map((k) => {
                      const row = data.stages[k]
                      const change = (patch: Partial<typeof row>) =>
                        set({ ...data, stages: { ...data.stages, [k]: { ...row, ...patch } } })
                      return (
                        <div className="prefRow" key={k}>
                          <b>{stages[k]}</b>
                          <select
                            aria-label={stages[k] + '模型'}
                            value={row.model}
                            onChange={(e) => change({ model: e.target.value })}
                          >
                            {options(row.model, true)}
                          </select>
                          {(['size', 'limit'] as const).map((f) => (
                            <input
                              key={f}
                              aria-label={stages[k] + (f === 'size' ? '每批集数' : '最大并发')}
                              type="number"
                              min="1"
                              max={f === 'size' ? 60 : 12}
                              value={row[f] || ''}
                              onChange={(e) => change({ [f]: Number(e.target.value) })}
                            />
                          ))}
                        </div>
                      )
                    })}
                    <small>
                      每批 1–60 集，同时运行 1–12
                      批。写作时批内逐集保存。阶段另选模型时，推理强度跟随该模型。遇到限流会自动降速。
                    </small>
                  </details>
                  <div className="prefSave flex">
                    <small>适用于所有项目，下次启动或继续时生效。</small>
                    <button
                      className="primary right"
                      disabled={
                        busy ||
                        !catalog?.models.length ||
                        (!!custom && specific?.current !== custom) ||
                        [data.model, ...modules.map((k) => data.stages[k].model)].some(
                          (id) => id && !catalog.models.some((m) => m.id === id),
                        )
                      }
                      onClick={async () => {
                        if (
                          document.querySelector<HTMLInputElement>('.pref input:invalid') ||
                          modules.some((k) => !data.stages[k].limit || !data.stages[k].size)
                        ) {
                          expand(true)
                          warn('请核对每批集数和最大并发。')
                          return
                        }
                        save(true)
                        warn('')
                        try {
                          await api('settings', data)
                          close()
                        } catch (e) {
                          warn((e as Error).message)
                          save(false)
                        }
                      }}
                    >
                      {busy ? '正在验证…' : '保存设置'}
                    </button>
                  </div>
                </>
              )}
              {error && (
                <div role="alert" className="alert">
                  {error}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </Dialog>
  )
}
