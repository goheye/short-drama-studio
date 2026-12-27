import { Search } from 'lucide-react'
import { useEffect, useRef, type ComponentProps } from 'react'

export function StageSearch({
  openDirectory,
  ...props
}: ComponentProps<'input'> & { openDirectory?: () => void }) {
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const field = input.current!
    if (!field.closest('dialog')) return
    const ticket = requestAnimationFrame(() => field.focus())
    return () => cancelAnimationFrame(ticket)
  }, [])
  useEffect(() => {
    const field = input.current!
    const find = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'f' || event.isComposing) return
      const dialog = document.querySelector('dialog[open]')
      if (dialog && !dialog.contains(field)) return
      event.preventDefault()
      if (!field.offsetWidth) return openDirectory?.()
      field.focus()
      field.select()
    }
    window.addEventListener('keydown', find)
    return () => window.removeEventListener('keydown', find)
  }, [openDirectory])
  return (
    <label className="stageSearch">
      <Search />
      <input type="search" ref={input} aria-keyshortcuts="Control+f Meta+f" {...props} />
      {!props.value && <kbd aria-hidden="true">Ctrl F</kbd>}
    </label>
  )
}
