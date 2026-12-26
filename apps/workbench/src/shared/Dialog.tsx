import { useEffect, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'

export function Dialog({
  children,
  close,
  busy = false,
}: {
  children: ReactNode
  close: () => void
  busy?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) close()
      }}
    >
      <button aria-label="关闭" className="close" disabled={busy} onClick={close}>
        <X />
      </button>
      <fieldset disabled={busy}>{children}</fieldset>
    </dialog>
  )
}
