import { savePreference } from '../preferences.ts'
import { useSyncExternalStore } from 'react'
import { Sun, Moon, Monitor } from 'lucide-react'

const modes = { light: ['暖纸', Sun], dark: ['夜航', Moon], system: ['跟随系统', Monitor] } as const
type Mode = keyof typeof modes
const key = 'workbench-appearance'
const system = matchMedia('(prefers-color-scheme: dark)')
const root = document.documentElement
function valid(mode?: string | null): Mode {
  return mode === 'dark' || mode === 'system' ? mode : 'light'
}
let mode = valid(root.dataset.theme)
let persisted = true
const listeners = new Set<() => void>()
function refresh() {
  root.dataset.theme = mode
  root.dataset.scheme = mode === 'system' ? (system.matches ? 'dark' : 'light') : mode
  for (const listener of listeners) listener()
}
system.addEventListener('change', () => {
  if (mode === 'system') refresh()
})
refresh()
function choose(next: Mode) {
  mode = next
  persisted = savePreference(key, mode)
  refresh()
}
window.addEventListener('storage', (event) => {
  if (event.key !== key && event.key !== null) return
  persisted = true
  mode = valid(event.newValue)
  refresh()
})
function subscribe(listener: () => void) {
  listeners.add(listener)

  return () => {
    listeners.delete(listener)
  }
}
function useAppearance() {
  const selected = useSyncExternalStore(subscribe, () => mode)
  const night = useSyncExternalStore(subscribe, () => root.dataset.scheme === 'dark')
  const saved = useSyncExternalStore(subscribe, () => persisted)
  return { selected, night, saved }
}
export function ThemeSwitch({ compact }: { compact: boolean }) {
  const { selected, night } = useAppearance()
  const Icon = night ? Moon : Sun
  const next = night ? 'light' : 'dark'
  const title = '切换到' + modes[next][0]
  return (
    <button
      title={title}
      aria-label={title}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => choose(next)}
    >
      <Icon />
      {!compact && modes[selected][0]}
    </button>
  )
}
export function Appearance() {
  const { selected, night, saved } = useAppearance()
  return (
    <section className="appearance">
      <strong>外观</strong>
      <div role="group" aria-label="外观">
        {(Object.keys(modes) as Mode[]).map((id) => {
          const [label, Icon] = modes[id]
          return (
            <button type="button" key={id} aria-pressed={selected === id} onClick={() => choose(id)}>
              <Icon />
              {label}
            </button>
          )
        })}
      </div>
      <small>
        当前为{night ? '夜航' : '暖纸'} ·{' '}
        {saved ? '即时生效，仅保存在此设备' : '无法保存偏好，本次切换仅在当前窗口生效'}
      </small>
    </section>
  )
}
