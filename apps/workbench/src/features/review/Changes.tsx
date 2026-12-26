import { type Change } from '../../../shared/domain/model.ts'

function difference(a: string | undefined, b: string) {
  if (!a || a === b) return b
  let first = 0,
    end = 0
  while (first < b.length && a[first] === b[first]) first++
  while (end < Math.min(a.length, b.length) - first && a.at(-1 - end) === b.at(-1 - end)) end++
  return (
    <>
      {b.slice(0, first)}
      <mark>{b.slice(first, b.length - end)}</mark>
      {b.slice(b.length - end)}
    </>
  )
}
export function Changes({
  title,
  data,
  undo,
  select,
}: {
  title?: string
  data: Change[]
  select?: { selection: number[]; toggle: (i: number) => void }
  undo?: (i: number) => void
}) {
  if (!data.length) return null
  return (
    <section className="changes">
      {title && (
        <h3>
          {title} · {data.length}
        </h3>
      )}
      {data.map((c, i) => (
        <article key={i}>
          <div className="flex">
            {select && (
              <input
                type="checkbox"
                aria-label={'选择' + c.title}
                checked={select.selection.includes(i)}
                onChange={() => select.toggle(i)}
              />
            )}
            <b>{c.title}</b>
            {undo && (
              <button className="right link" onClick={() => undo(i)}>
                撤销
              </button>
            )}
          </div>
          {c.reason && <small>{c.reason}</small>}
          {c.before && (
            <p className="before">
              <small>{title === '批注与答复' ? '批注' : '修改前'}</small>
              {difference(c.after, c.before)}
            </p>
          )}
          {c.after && (
            <p className="after">
              <small>{title === '批注与答复' ? '答复' : '修改后'}</small>
              {difference(c.before, c.after)}
            </p>
          )}
        </article>
      ))}
    </section>
  )
}
