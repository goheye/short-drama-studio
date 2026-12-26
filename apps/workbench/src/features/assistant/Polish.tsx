import { useEffect, useState, type RefObject } from 'react'
import type { Manuscript, Version } from '../../../shared/domain/model.ts'
import { parseBody, serialize } from '../../../shared/domain/body.ts'
import { useAssistant } from './Assistant.tsx'
import type { Run } from '../../shared/Run.ts'

type Picked = { original: string; offset: number; replacement?: string }

// DOM tokens are rendered in canonical order, including repeated, otherwise identical lines.
export function Polish({
  script: s,
  plan,
  root,
  run,
  disabled,
}: {
  script: Manuscript
  plan: Version
  root: RefObject<HTMLDivElement | null>
  run: Run
  disabled: boolean
}) {
  const a = useAssistant()
  const [pick, set] = useState<Picked>()
  const [undo, previous] = useState<{ text: string; revision: number }>()
  useEffect(() => {
    set(undefined)
  }, [s.revision])
  useEffect(() => {
    function read() {
      const sel = getSelection()
      if (!sel?.rangeCount || sel.isCollapsed || !root.current) return
      const range = sel.getRangeAt(0)
      const tokens = Array.from(root.current.querySelectorAll('.copytext .tok'))
      const selected = tokens.filter(
        (el) => range.intersectsNode(el) && el.matches('.text,.dialogue') && el.textContent?.trim(),
      )
      if (!selected.length) return
      if (selected.length !== 1) {
        set(undefined)
        return
      }
      const el = selected[0]
      const rows = parseBody(s.text, plan.items)
      const index = tokens.indexOf(el)
      const token = rows.flat()[index]
      if (!token || token.text !== el.textContent) return
      const dialogue = token.kind === 'dialogue'
      let start = dialogue ? 1 : 0,
        end = token.text.length - start
      if (!dialogue && el.contains(range.startContainer) && el.contains(range.endContainer)) {
        const prefix = range.cloneRange()
        prefix.selectNodeContents(el)
        prefix.setEnd(range.startContainer, range.startOffset)
        start = prefix.toString().length
        end = start + range.toString().length
      }
      const text = token.text.slice(start, end)
      const original = text.trim()
      if (!original) return
      let offset = start + text.indexOf(original)
      for (const row of rows) {
        if (row.includes(token)) {
          offset += row
            .slice(0, row.indexOf(token))
            .map((t) => t.text)
            .join('').length
          break
        }
        offset += serialize([row], 'plain').length + 2
      }
      if (s.text.slice(offset, offset + original.length) === original) set({ offset, original })
    }
    document.addEventListener('selectionchange', read)
    return () => document.removeEventListener('selectionchange', read)
  }, [s, root, plan])
  const save = (text: string) => run({ type: 'save', no: s.no, revision: s.revision, text })
  return (
    <div className="polish">
      {undo?.revision === s.revision && (
        <button
          className="link"
          disabled={disabled}
          onClick={async () => {
            if (await save(undo.text)) previous(undefined)
          }}
        >
          撤销上次润色
        </button>
      )}
      {pick && (
        <div className="aiPreview">
          <small>第 {s.no} 集 · 已选原文</small>
          <p>{pick.original}</p>
          {pick.replacement && (
            <>
              <h3>修改预览</h3>
              <p>{pick.replacement}</p>
            </>
          )}
          <div className="flex">
            <button onClick={() => set(undefined)}>放弃</button>
            <button
              onClick={() =>
                a.add('plan', plan.id, {
                  title: '第 ' + s.no + ' 集 · 正文选区',
                  key: 'script:' + s.no + ':' + s.revision + ':' + pick.offset,
                  after: pick.original,
                })
              }
            >
              引用选区
            </button>
            <button
              disabled={disabled || a.busy}
              onClick={() =>
                a.send({
                  mode: 'rewrite',
                  selection: { plan: plan.id, no: s.no, revision: s.revision, original: pick.original },
                  preview: (replacement) =>
                    set((current) => (current === pick ? { ...pick, replacement } : current)),
                })
              }
            >
              {pick.replacement ? '重新试写' : '试写选区'}
            </button>
            {pick.replacement && (
              <button
                className="primary"
                disabled={disabled || a.busy}
                onClick={async () => {
                  if (s.text.slice(pick.offset, pick.offset + pick.original.length) !== pick.original) return
                  const next =
                    s.text.slice(0, pick.offset) +
                    pick.replacement +
                    s.text.slice(pick.offset + pick.original.length)
                  if (await save(next)) {
                    previous({ revision: s.revision + 1, text: s.text })
                    set(undefined)
                  }
                }}
              >
                接受修改
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
