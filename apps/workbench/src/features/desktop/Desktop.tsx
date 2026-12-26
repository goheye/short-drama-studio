import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowUpCircle } from 'lucide-react'
import type { UpdateState as State } from '../../../shared/contracts/updates.ts'
import { Dialog } from '../../shared/Dialog.tsx'
async function request<T>(path: string, data?: object): Promise<T> {
  const r = await fetch(
    '/api/' + path,
    data
      ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) }
      : {},
  )
  const body = await r.json()
  if (!r.ok) throw Error(body.error)
  return body
}

// Keep a short-lived lease while an editor in any tab has unsaved input.
function useEditorLease() {
  useEffect(() => {
    const id = crypto.randomUUID()
    let active: HTMLDialogElement | null = null
    const signal = () => {
      void request('runtime/editor', { id, active: !!active }).catch(() => {})
    }
    function edited(e: Event) {
      const dialog = e.target instanceof Element ? e.target.closest('dialog') : null
      if (
        !dialog ||
        dialog.matches('.mobileDrawer') ||
        dialog.querySelector('.about') ||
        (dialog.querySelector('.settingsShell') &&
          !(e.target instanceof Element && e.target.closest('.pref'))) ||
        active === dialog
      )
        return
      active = dialog
      signal()
    }
    const observer = new MutationObserver(() => {
      if (active && !active.isConnected) {
        active = null
        signal()
      }
    })
    observer.observe(document.body, { childList: true, subtree: true })
    const heartbeat = setInterval(() => {
      if (active) signal()
    }, 25000)
    const leave = () => {
      if (active)
        navigator.sendBeacon(
          '/api/runtime/editor',
          new Blob([JSON.stringify({ id, active: false })], { type: 'application/json' }),
        )
    }
    document.addEventListener('input', edited)
    window.addEventListener('pagehide', leave)
    return () => {
      clearInterval(heartbeat)
      observer.disconnect()
      document.removeEventListener('input', edited)
      window.removeEventListener('pagehide', leave)
      leave()
    }
  }, [])
}
export function Desktop({ mini }: { mini: boolean }) {
  useEditorLease()
  const [state, set] = useState<State>()
  const [visible, show] = useState(false)
  const [report, preview] = useState('')
  const [notice, note] = useState('')
  const [message, msg] = useState('')
  const [waiting, wait] = useState(false)
  const [hidden, hide] = useState('')
  const initiated = useRef('')
  const target = useRef('')
  const start = useRef(0)
  const sequence = useRef(0)
  const running = state?.phase === 'installing'
  const downloading = state?.phase === 'downloading'
  const release = state?.release
  function apply(s: State) {
    if ((target.current || initiated.current) === s.version) {
      sessionStorage.setItem('updated', s.version)
      location.reload()
      return
    }
    if (s.phase === 'idle') initiated.current = ''
    if (s.phase === 'installing' && s.release) {
      target.current = s.release.version
      start.current ||= Date.now()
      show(true)
    } else if (target.current) {
      target.current = ''
      start.current = 0
    }
    set(s)
  }
  async function run(body: object) {
    if ('action' in body && body.action === 'install') initiated.current = release?.version ?? ''
    const n = ++sequence.current
    note('')
    wait(true)
    try {
      const s = await request<State>('updates', body)
      if (n === sequence.current) apply(s)
    } catch (e) {
      note((e as Error).message)
    } finally {
      wait(false)
    }
  }
  useEffect(() => {
    const open = () => {
      show(true)
      note('')
      preview('')
      msg('')
    }
    window.addEventListener('about-workbench', open)
    if (location.hash === '#updates') {
      history.replaceState(null, '', location.pathname)
      open()
      void run({ action: 'check' })
    }
    const v = sessionStorage.getItem('updated')
    if (v) {
      sessionStorage.removeItem('updated')
      note('已更新至 ' + v)
      show(true)
    }
    return () => window.removeEventListener('about-workbench', open)
  }, [])
  useEffect(() => {
    if (waiting) return
    let live = true
    let timer: number
    async function poll() {
      const n = sequence.current
      try {
        const s = await request<State>('updates')
        if (live && n === sequence.current) apply(s)
      } catch {
        if (live && n === sequence.current && initiated.current && !target.current) {
          target.current = initiated.current
          start.current = Date.now()
          set((s) => s && { ...s, phase: 'installing' })
          show(true)
        } else if (live && visible && !target.current) note('暂时无法连接工作台，请稍后重试。')
      }
      if (!live) return
      if (start.current && Date.now() - start.current > 180000) {
        note('更新等待超时。请从开始菜单重新打开工作台，必要时使用安装包修复。')
        start.current = 0
        target.current = ''
        set(undefined)
        return
      }
      timer = window.setTimeout(poll, running || downloading ? 800 : visible ? 2500 : 30000)
    }
    void poll()
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [visible, waiting, running, downloading])
  const close = () => {
    hide(release?.version ?? '')
    show(false)
  }
  async function feedback(upload: boolean) {
    wait(true)
    msg('')
    try {
      if (upload) {
        const r = await request<{ id: string }>('diagnostics', { report })
        msg('已收到反馈，编号 ' + r.id)
      } else preview(JSON.stringify(await request('diagnostics')))
    } catch (e) {
      msg((e as Error).message)
    } finally {
      wait(false)
    }
  }
  const actions = document.getElementById('desktop-actions')
  return (
    <>
      {actions &&
        release &&
        (hidden !== release.version || downloading || state?.phase === 'ready') &&
        createPortal(
          <button className="updateBadge" aria-label="查看更新" title="查看更新" onClick={() => show(true)}>
            <ArrowUpCircle />
            {!mini &&
              (downloading
                ? '正在下载更新'
                : state?.phase === 'ready'
                  ? '更新已就绪'
                  : '发现新版本 ' + release.version)}
          </button>,
          actions,
        )}
      {visible &&
        createPortal(
          <Dialog close={close} busy={running}>
            <div className="about">
              <div className="flex">
                <img src="/favicon.ico" width="44" height="44" alt="" />
                <div>
                  <h2>关于与更新</h2>
                  <small>出海改编工作台 · {state?.version === 'dev' ? '开发版' : state?.version}</small>
                </div>
              </div>
              {notice && <p role="status">{notice}</p>}
              {state?.active && (
                <>
                  {!running && (
                    <div className="flex">
                      <label>
                        <input
                          type="checkbox"
                          checked={state.auto}
                          disabled={waiting}
                          onChange={(e) => void run({ action: 'auto', enabled: e.target.checked })}
                        />{' '}
                        自动检查更新
                      </label>
                      <button
                        className="right"
                        disabled={waiting || state.checking || state.phase !== 'idle'}
                        onClick={() => void run({ action: 'check' })}
                      >
                        {state.checking ? '正在检查…' : '检查更新'}
                      </button>
                    </div>
                  )}
                  {state.error && <div className="alert">{state.error}</div>}
                  {release ? (
                    <section>
                      <strong>{running ? '正在安装并重新连接工作台' : '新版本 ' + release.version}</strong>
                      <small>
                        {new Date(release.publishedAt).toLocaleDateString()} ·{' '}
                        {(release.size / 1048576).toFixed(1)} MB
                      </small>
                      <ul>
                        {release.notes.map((n, i) => (
                          <li key={i}>{n}</li>
                        ))}
                      </ul>
                      {downloading ? (
                        <>
                          <progress value={state.received} max={release.size} /> 下载中{' '}
                          {Math.floor((100 * state.received) / release.size)}%
                        </>
                      ) : running ? (
                        <p>正在重启工作台，请稍候。</p>
                      ) : (
                        <>
                          <p>{state.blocked || '请先保存编辑。更新将重启工作台，保留项目和设置。'}</p>
                          <div className="flex">
                            <button onClick={close}>稍后再说</button>
                            <button
                              className="primary right"
                              disabled={waiting || !!state.blocked || state.checking}
                              onClick={() => void run({ action: 'install', version: release.version })}
                            >
                              {state.phase === 'ready' ? '继续安装' : '立即更新'}
                            </button>
                          </div>
                        </>
                      )}
                    </section>
                  ) : (
                    state.checked &&
                    !state.error && <small>已是最新版本 · {new Date(state.checked).toLocaleString()}</small>
                  )}
                </>
              )}
              {!running && (
                <>
                  <hr />
                  <strong>诊断与反馈</strong>
                  <small>
                    仅包含运行版本、任务编号、内核、错误分类和更新记录等。请先预览，确认后再发送。登录后可发送，无需开启项目同步。
                  </small>
                  {!report ? (
                    <button disabled={waiting} onClick={() => void feedback(false)}>
                      预览诊断信息
                    </button>
                  ) : (
                    <>
                      <pre>{JSON.stringify(JSON.parse(report), null, 2)}</pre>
                      <div className="flex">
                        <a
                          download="workbench-diagnostics.json"
                          href={'data:application/json;charset=utf-8,' + encodeURIComponent(report)}
                        >
                          导出诊断文件
                        </a>
                        <button
                          onClick={() =>
                            navigator.clipboard
                              .writeText(report)
                              .then(() => msg('已复制'))
                              .catch(() => msg('请导出诊断文件'))
                          }
                        >
                          复制
                        </button>
                        <button disabled={waiting} onClick={() => void feedback(true)}>
                          发送反馈
                        </button>
                      </div>
                    </>
                  )}
                  {message && <p role="status">{message}</p>}
                </>
              )}
            </div>
          </Dialog>,
          document.body,
        )}
    </>
  )
}
