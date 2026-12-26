import { savePreference } from '../preferences.ts'
import { useSyncExternalStore, useState } from 'react'
import { Sun, Moon, Monitor, MapPin, Bookmark, Check, RotateCcw } from 'lucide-react'

const modes = { light: ['浅色', Sun], dark: ['深色', Moon], system: ['跟随系统', Monitor] } as const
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
const colors = { pine: '松青', blue: '靛蓝', purple: '藤紫', clay: '赤陶', graphite: '石墨' }
export function Appearance({ close }: { close: () => void }) {
  const { selected, saved } = useAppearance()
  const [paper, setPaper] = useState(root.dataset.paper === 'warm')
  const [accent, setAccent] = useState(root.dataset.accent || 'pine')
  const [ok, stored] = useState(true)
  function palette(color: string, warm: boolean) {
    root.dataset.accent = color
    root.dataset.paper = warm ? 'warm' : 'neutral'
    setAccent(color)
    setPaper(warm)
    stored(savePreference('workbench-accent', color) && savePreference('workbench-paper', root.dataset.paper))
  }
  return (
    <>
      <div className="setline">
        <div>
          显示模式<p className="hintText">可随系统自动切换。</p>
        </div>
        <div className="segment">
          {(Object.keys(modes) as Mode[]).map((k) => {
            const Icon = modes[k][1]
            return (
              <button key={k} aria-pressed={selected === k} onClick={() => choose(k)}>
                <Icon />
                {k === 'light' ? '浅色' : k === 'dark' ? '深色' : '跟随系统'}
              </button>
            )
          })}
        </div>
      </div>
      <div className="setline">
        <div>
          阅读底色<p className="hintText">调整正文和侧栏的底色。</p>
        </div>
        <div className="segment">
          <button aria-pressed={!paper} onClick={() => palette(accent, false)}>
            中性
          </button>
          <button aria-pressed={paper} onClick={() => palette(accent, true)}>
            暖纸
          </button>
        </div>
      </div>
      <div className="setline">
        <div>
          强调色<p className="hintText">用于选中项和主要按钮。</p>
        </div>
        <div className="swatches">
          {Object.entries(colors).map(([k, label]) => (
            <button
              key={k}
              title={label}
              aria-label={label}
              aria-pressed={accent === k}
              data-accent={k}
              onClick={() => palette(k, paper)}
            >
              <span>{accent === k && <Check />}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="previewHead">
        <b>审阅预览</b>
        <small>第 12 集 · 雾中的灯塔</small>
      </div>
      <div className="specimen">
        <div className="miniNav">
          <div className="sel">
            <span>01</span>旧灯塔值班室
          </div>
          <div>
            <span>02</span>灯塔外廊
          </div>
          <div>
            <span>03</span>旧灯塔值班室
          </div>
        </div>
        <div className="miniScript">
          <div className="flex">
            <span className="location">
              <MapPin />
              旧灯塔值班室
            </span>
            <small>昏 · 内</small>
            <small className="right">
              <Bookmark />
              待核
            </small>
          </div>
          <div className="line1">
            两声短笛，一声紧跟着一声。<b>@诺拉</b>的手停在半空。
          </div>
          <div className="line2">
            <b>@伊莱</b> 两声短笛，是你爸叫你回家的暗号。
          </div>
        </div>
      </div>
      <p className="hintText">人物、场景和待核标记保持各自的颜色与符号。</p>
      <div className="prefActions flex">
        <button
          onClick={() => {
            choose('light')
            palette('pine', false)
          }}
        >
          <RotateCcw />
          恢复默认配色
        </button>
        <small className="right">
          {saved && ok ? '即时生效，仅此设备' : '无法保存偏好，本次切换仅在当前窗口生效'}
        </small>
        <button className="primary" onClick={close}>
          返回工作台
        </button>
      </div>
    </>
  )
}
