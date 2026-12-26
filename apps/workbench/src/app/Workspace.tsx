import { FeedbackButton } from '../features/feedback/Feedback.tsx'
import { readPreference, savePreference } from '../shared/preferences.ts'
import { ThemeSwitch } from '../shared/appearance/Appearance.tsx'
import { Desktop } from '../features/desktop/Desktop.tsx'
import { AccountButton, AccountDialog, useSync, syncLabel } from '../features/sync/Cloud.tsx'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  Archive,
  ArchiveRestore,
  Ellipsis,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  X,
} from 'lucide-react'
import type { ProjectChange, ProjectRow } from '../../shared/domain/projects.ts'
import { Dialog } from '../shared/Dialog.tsx'
import { SettingsButton } from '../features/settings/SettingsPanel.tsx'

const preference = 'workbench-sidebar-collapsed'
const narrow = window.matchMedia('(max-width: 1080px)')

const tight = window.matchMedia('(max-width: 1359px)')

export function Workspace({
  assistantOpen,
  reading,
  children,
  items,
  current,
  busy,
  open,
  create,
  manage,
}: {
  assistantOpen: boolean
  reading: boolean
  children: ReactNode
  items: ProjectRow[]
  current?: string
  busy: boolean
  open: (id: string) => void
  create: () => void
  manage: (item: ProjectRow, action: ProjectChange) => Promise<void>
}) {
  const ui = useSync()
  const sync = ui.state
  const blocked = current && sync?.conflicts[current]
  const account = () => {
    show(false)
    ui.toggle(true)
  }
  useEffect(() => {
    const openAccount = () => ui.toggle(true)
    window.addEventListener('account-workbench', openAccount)
    return () => window.removeEventListener('account-workbench', openAccount)
  }, [ui.toggle])
  const [small, resize] = useState(narrow.matches)
  const [collapsed, fold] = useState(() => readPreference(preference))
  const [drawer, show] = useState(false)
  const [query, search] = useState('')
  const [target, edit] = useState<ProjectRow>()
  const [error, fail] = useState('')
  const mobile = useRef<HTMLDialogElement>(null)
  const active = items.filter((m) => !m.archived)
  const archived = items.filter((m) => m.archived)
  const match = (row: ProjectRow) => row.name.toLowerCase().includes(query.trim().toLowerCase())
  const [limited, limit] = useState(tight.matches)
  const [expanded, expand] = useState(false)
  const autoFold = !small && (reading || (limited && assistantOpen))
  const mini = !small && (autoFold ? !expanded : collapsed === null ? limited : collapsed === 'yes')
  useEffect(() => {
    const change = () => limit(tight.matches)
    tight.addEventListener('change', change)
    return () => tight.removeEventListener('change', change)
  }, [])
  useEffect(() => {
    expand(false)
  }, [autoFold])
  useEffect(() => {
    const change = () => {
      resize(narrow.matches)
      show(false)
    }
    narrow.addEventListener('change', change)
    return () => narrow.removeEventListener('change', change)
  }, [])
  useEffect(() => {
    const el = mobile.current
    if (!el || !drawer) return
    el.showModal()
    return () => el.close()
  }, [drawer, small])
  useEffect(() => {
    search('')
  }, [current])
  function toggle() {
    if (small) show(!drawer)
    else if (autoFold) expand(!expanded)
    else {
      const next = mini ? 'no' : 'yes'
      savePreference(preference, next)
      fold(next)
    }
  }
  async function submit(row: ProjectRow, action: ProjectChange) {
    fail('')
    try {
      await manage(row, action)
      edit(undefined)
      show(false)
      search('')
    } catch (e) {
      fail((e as Error).message)
    }
  }
  function entry(m: ProjectRow) {
    const selected = m.id === current
    return (
      <div className={'projectItem' + (selected ? ' current' : '')} key={m.id}>
        <button
          className="openProject"
          title={m.name}
          disabled={busy}
          aria-current={selected ? 'page' : undefined}
          onClick={() => {
            show(false)
            if (!selected) open(m.id)
          }}
        >
          <b>{m.name}</b>
          <small>
            {m.running && <i />}
            {m.phase} · {m.episodes} 集{' '}
            {sync?.enabled && syncLabel(sync, m.id) !== '已同步' ? ' · ' + syncLabel(sync, m.id) : ''}
          </small>
        </button>
        <button
          aria-label={'管理项目 ' + m.name}
          disabled={busy}
          onClick={() => {
            fail('')
            edit(m)
          }}
        >
          <Ellipsis />
        </button>
      </div>
    )
  }
  const panel = (
    <div className="projectPanel" role="complementary" aria-label="项目侧栏">
      <div className="panelBrand">
        {!mini && (
          <>
            <img src="/favicon.ico?brand" alt="" width="28" height="28" />
            编剧工作台
          </>
        )}
        <button
          onClick={toggle}
          title={mini ? '展开侧栏' : '收起侧栏'}
          aria-label={mini ? '展开侧栏' : '收起侧栏'}
        >
          {mini ? <PanelLeftOpen /> : small ? <X /> : <PanelLeftClose />}
        </button>
      </div>
      <div className="projectTools">
        <button
          className="newProject"
          title="新建项目"
          aria-label="新建项目"
          disabled={busy}
          onClick={() => {
            show(false)
            search('')
            create()
          }}
        >
          <Plus />
          {!mini && '新建项目'}
        </button>
        {!mini && (
          <label className="projectSearch">
            <Search />
            <input
              type="search"
              value={query}
              onChange={(e) => search(e.target.value)}
              aria-label="搜索项目"
              placeholder="搜索项目"
            />
          </label>
        )}
      </div>
      {!mini && (
        <>
          <div className="projectCount">
            我的项目 <span>{active.length}</span>
          </div>
          <div className="projectList">
            {active.filter(match).map(entry)}
            {!active.some(match) && <small>{query ? '没有匹配的项目' : '暂无项目'}</small>}
            {!!archived.length && (
              <details open={query.trim() && archived.some(match) ? true : undefined}>
                <summary>
                  <Archive />
                  已归档 · {archived.length}
                </summary>
                {archived.filter(match).map((m) => (
                  <button
                    key={m.id}
                    disabled={busy}
                    className="restoreProject"
                    title={'恢复项目 ' + m.name}
                    onClick={() => {
                      fail('')
                      edit(m)
                    }}
                  >
                    {m.name}
                    <ArchiveRestore />
                  </button>
                ))}
              </details>
            )}
          </div>
        </>
      )}
      <div className="panelBottom">
        <div id="desktop-actions" />
        <AccountButton ui={ui} mini={mini} open={account} />
        <FeedbackButton closePanel={() => show(false)} mini={mini} />
        <div className="appearanceRow">
          <SettingsButton compact={mini} />
          <ThemeSwitch compact={mini} />
        </div>
      </div>
    </div>
  )
  return (
    <div className={'workspace' + (mini ? ' compact' : '')}>
      <Desktop mini={mini} />
      {small ? (
        <>
          <button className="mobileMenu" aria-label="打开项目侧栏" onClick={toggle}>
            <PanelLeftOpen />
          </button>
          <dialog
            ref={mobile}
            className="mobileDrawer"
            onCancel={() => show(false)}
            onClick={(e) => {
              if (e.target === e.currentTarget) show(false)
            }}
          >
            {panel}
          </dialog>
        </>
      ) : (
        panel
      )}
      <div className="projectSpace">
        {(!sync && !ui.error) || sync?.initializing ? (
          <p className="notice">正在检查本机项目…</p>
        ) : blocked ? (
          <div className="notice">
            此项目有两份修改。<button onClick={account}>选择继续使用的版本</button>
          </div>
        ) : (
          children
        )}
      </div>
      <AccountDialog ui={ui} />
      {target && (
        <Dialog close={() => edit(undefined)} busy={busy}>
          <h2>{target.archived ? '恢复项目' : '管理项目'}</h2>
          {error && (
            <div className="alert" role="alert">
              {error}
            </div>
          )}
          {target.archived ? (
            <>
              <p>将「{target.name}」放回我的项目列表。</p>
              <button className="primary" onClick={() => submit(target, { type: 'restore' })}>
                恢复项目
              </button>
            </>
          ) : (
            <>
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  void submit(target, {
                    type: 'rename',
                    name: String(new FormData(e.currentTarget).get('name')),
                  })
                }}
              >
                <label>
                  项目名称
                  <input
                    name="name"
                    required
                    maxLength={60}
                    defaultValue={target.name}
                    disabled={target.running}
                  />
                </label>
                {target.running ? (
                  <p>任务完成或停止后可重命名和归档。</p>
                ) : (
                  <div className="flex">
                    <button type="button" onClick={() => submit(target, { type: 'archive' })}>
                      <Archive />
                      归档项目
                    </button>
                    <button className="primary right">保存名称</button>
                  </div>
                )}
              </form>
              {!target.running && (
                <p className="muted">归档会将项目移至「已归档」，保留原稿和全部记录，可随时恢复。</p>
              )}
            </>
          )}
        </Dialog>
      )}
    </div>
  )
}
