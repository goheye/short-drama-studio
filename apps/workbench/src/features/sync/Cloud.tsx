import { useEffect, useRef, useState } from 'react'
import { Cloud, CloudOff, CloudAlert, RefreshCw } from 'lucide-react'
import type { SyncState as Status } from '../../../shared/contracts/sync.ts'
import { Dialog } from '../../shared/Dialog.tsx'
async function api(action?: object): Promise<Status> {
  const res = await fetch(
    '/api/sync',
    action
      ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(action) }
      : {},
  )
  const data = await res.json()
  if (!res.ok) throw Error(data.error)
  return data
}
export function useSync() {
  const [state, set] = useState<Status>()
  const [show, toggle] = useState(false)
  const [error, fail] = useState('')
  const [waiting, wait] = useState(false)
  const [message, note] = useState('')
  const seen = useRef('')
  const changes = useRef('')
  const seq = useRef(0)
  const checked = useRef(false)
  function apply(s: Status) {
    const key = Object.keys(s.conflicts).join()
    if (key && key !== seen.current) toggle(true)
    seen.current = key
    const update = JSON.stringify(s.changed)
    if (update !== changes.current && update !== '{}') window.dispatchEvent(new Event('sync-pulled'))
    changes.current = update
    set(s)
  }
  async function send(action: { action: string; [key: string]: unknown }) {
    note('')
    fail('')
    wait(true)
    seq.current++
    try {
      apply(await api(action))
      if (action.action === 'settings') note('同步设置已保存')
      if (action.action === 'password') note('密码已修改')
    } catch (e) {
      fail((e as Error).message)
    } finally {
      wait(false)
    }
  }
  useEffect(() => {
    let live = true
    async function poll() {
      if (waiting) return
      const n = ++seq.current
      try {
        const s = await api(checked.current ? undefined : { action: 'check' })
        checked.current = true
        if (live && n === seq.current) apply(s)
      } catch {
        if (live && !state) fail('无法连接本机服务，请刷新重试')
      }
    }
    void poll()
    const timer = setInterval(poll, state?.initializing ? 400 : 2000)
    return () => {
      live = false
      clearInterval(timer)
    }
  }, [waiting, state?.initializing])
  useEffect(() => {
    if (!state?.enabled) return
    const online = () => void send({ action: 'now' })
    window.addEventListener('online', online)
    return () => {
      window.removeEventListener('online', online)
    }
  }, [state?.enabled])
  return { state, show, toggle, error, waiting, send, message }
}
export function syncLabel(s: Status | undefined, id?: string) {
  if (!s?.enabled) return ''
  if (id ? s.conflicts[id] : Object.keys(s.conflicts).length) return '需要选择版本'
  if (s.error) return s.error
  if (id ? s.errors[id] : Object.keys(s.errors).length) return '同步未完成'
  if (s.busy) return '正在同步'
  if (id ? s.pending.includes(id) : s.pending.length) return '已存本机，待同步'
  return '已同步'
}
type SyncUI = ReturnType<typeof useSync>
export function AccountButton({ ui, mini, open }: { ui: SyncUI; mini: boolean; open: () => void }) {
  const s = ui.state
  const label = syncLabel(s)
  const Icon = s?.error ? CloudOff : label === '需要选择版本' ? CloudAlert : Cloud
  return (
    <button type="button" title={label || '账号与云端同步'} aria-label="账号与云端同步" onClick={open}>
      <Icon />
      {!mini && (
        <span className="accountTitle">
          {s?.username || '未登录'}
          <small>{label || '仅本机'}</small>
        </span>
      )}
    </button>
  )
}
const time = (t: number) => new Date(t).toLocaleString('zh-CN', { hour12: false })
export function AccountDialog({ ui }: { ui: SyncUI }) {
  const { state: s, send, waiting, error, toggle } = ui
  const message = ui.message
  if (!ui.show || !s) return null
  return (
    <Dialog busy={waiting} close={() => toggle(false)}>
      <h2>账号与云端同步</h2>
      {message && <p role="status">{message}</p>}
      {error && (
        <div className="alert" role="alert">
          {error}
        </div>
      )}
      {!s.username ? (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void send({ action: 'login', ...Object.fromEntries(new FormData(e.currentTarget)) })
          }}
        >
          <p>登录后可在公司和家里接着工作。登录不会自动上传项目。</p>
          <label>
            用户名
            <input autoComplete="username" required name="username" />
          </label>
          <label>
            密码
            <input type="password" autoComplete="current-password" required name="password" />
          </label>
          <button className="primary">登录</button>
        </form>
      ) : (
        <>
          <p>
            {s.username} · {s.device} · {syncLabel(s) || '仅本机'}
          </p>
          {Object.entries(s.conflicts).map(([id, c]) => (
            <section key={id} className="syncCompare">
              <h3>「{c.local.name}」有两份修改</h3>
              <p>选择要继续的版本。另一份在此设备保留 7 天。</p>
              <div>
                {(['local', 'remote'] as const).map((side) => {
                  const v = side === 'local' ? c.local : c.remote.summary
                  const label = side === 'local' ? '本机' : '云端'
                  return (
                    <article key={side}>
                      <strong>
                        {label} · {v?.device}
                      </strong>
                      <p>
                        {v?.name} {v?.archived ? '（已归档）' : ''}
                      </p>
                      {v && (
                        <>
                          <small>{time(v.updated)}</small>
                          <p>
                            {v.phase} · 正文已保存 {v.saved} 集
                          </p>
                          <p>{v.change}</p>
                        </>
                      )}
                      <button
                        onClick={() =>
                          send({ action: side, id, stamp: c.stamp, revision: c.remote.currentRevision })
                        }
                      >
                        使用{label}版本
                      </button>
                    </article>
                  )
                })}
              </div>
            </section>
          ))}
          {Object.entries(s.errors).map(([id, e]) => (
            <p className="alert" key={id}>
              {e}
            </p>
          ))}
          {s.enabled ? (
            <>
              <p className="muted">{s.last ? '上次同步 ' + time(s.last) : '等待首次同步完成'}</p>
              <div className="flex">
                <button className="primary" disabled={s.busy} onClick={() => send({ action: 'now' })}>
                  <RefreshCw />
                  立即同步
                </button>
                <button onClick={() => send({ action: 'disable' })}>关闭同步</button>
              </div>
              <details>
                <summary>高级同步设置</summary>
                <form
                  key={JSON.stringify(s.options)}
                  onSubmit={(e) => {
                    e.preventDefault()
                    const f = new FormData(e.currentTarget)
                    void send({
                      action: 'settings',
                      options: {
                        idle: Number(f.get('idle')),
                        minutes: Number(f.get('minutes')),
                        confirm: f.has('confirm'),
                        task: f.has('task'),
                        exit: f.has('exit'),
                      },
                    })
                  }}
                >
                  <label>
                    停止编辑后同步（秒）
                    <input
                      type="number"
                      name="idle"
                      min={5}
                      max={3600}
                      required
                      defaultValue={s.options.idle}
                    />
                  </label>
                  <label>
                    定时同步（分钟）
                    <input
                      type="number"
                      name="minutes"
                      min={1}
                      max={120}
                      required
                      defaultValue={s.options.minutes}
                    />
                  </label>
                  {(['confirm', 'task', 'exit'] as const).map((k, i) => (
                    <label className="syncCheck" key={k}>
                      <input type="checkbox" name={k} defaultChecked={s.options[k]} />
                      {['阶段确认后同步', '任务完成后同步', '关闭页面时尝试同步'][i]}
                    </label>
                  ))}
                  <button>保存同步设置</button>
                </form>
              </details>
              {s.recovery.length > 0 && (
                <details>
                  <summary>恢复副本（本机保留 7 天）</summary>
                  {s.recovery.map((r) => (
                    <p key={r.file}>
                      {r.name} · {time(r.date)}{' '}
                      <button
                        onClick={() => {
                          if (confirm('恢复后将同步到其他电脑，当前内容会另存为副本。'))
                            void send({ action: 'recover', file: r.file })
                        }}
                      >
                        恢复
                      </button>
                    </p>
                  ))}
                </details>
              )}
            </>
          ) : (
            <>
              <p>
                开启后，本机已有和新建的全部项目（含归档、原稿与交付文件）都会上传至当前账号，并下载云端项目。换电脑前请确认已同步。
              </p>
              <button className="primary" onClick={() => send({ action: 'enable' })}>
                确认并开启云端同步
              </button>
            </>
          )}
          <details>
            <summary>修改密码</summary>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                void send({ action: 'password', ...Object.fromEntries(new FormData(e.currentTarget)) })
                e.currentTarget.reset()
              }}
            >
              <label>
                当前密码
                <input required type="password" name="old" />
              </label>
              <label>
                新密码（至少 10 位）
                <input required minLength={10} type="password" name="password" />
              </label>
              <button>修改密码并退出其他设备</button>
            </form>
          </details>
          <button onClick={() => send({ action: 'logout' })}>退出登录</button>
        </>
      )}
    </Dialog>
  )
}
