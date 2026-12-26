import { useState } from 'react'
import { Trash2 } from 'lucide-react'
import { groups, labelOf, type Action, type Item } from '../../../shared/domain/model.ts'

export function Editor({
  row,
  exists,
  save,
  entries,
}: {
  entries?: Item[]
  row: Item
  exists: boolean
  save: (a: Action) => void
}) {
  const [remove, ask] = useState(false)
  if (remove)
    return (
      <>
        <h2>移除「{labelOf(row)}」？</h2>
        <p>仅修改当前草稿，原有版本仍会保留。</p>
        <button onClick={() => ask(false)}>取消</button>{' '}
        <button className="danger" onClick={() => save({ type: 'remove', id: row.id })}>
          确认移除
        </button>
      </>
    )
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        const form = new FormData(e.currentTarget)
        const value =
          row.group === 'episodes'
            ? {
                ...row,
                text: String(form.get('text')),
                ...(entries
                  ? {
                      refs: (() => {
                        const next = form.getAll('refs').map(String)
                        return next.length === row.refs?.length && next.every((id) => row.refs?.includes(id))
                          ? row.refs
                          : next
                      })(),
                    }
                  : {}),
              }
            : {
                ...row,
                name: String(form.get('name')),
                info: String(form.get('info')),
                text: String(form.get('text')),
              }
        save({ type: 'edit', value })
      }}
    >
      <h2>
        {exists ? '编辑' : '补充'}
        {groups[row.group]}
        {row.group === 'episodes' && ' · ' + row.info}
      </h2>
      {row.group !== 'episodes' && (
        <>
          <label>
            名称
            <input name="name" required maxLength={100} defaultValue={row.name} />
          </label>
          <label>
            身份或集数
            <input name="info" maxLength={180} defaultValue={row.info} />
          </label>
        </>
      )}
      <label>
        内容
        <textarea name="text" defaultValue={row.text} required maxLength={20000} />
      </label>
      {row.group === 'episodes' && entries && (
        <details className="assign">
          <summary>调整本集人物与场景 · {row.refs?.length ?? 0} 项</summary>
          {entries
            .filter((r) => r.group === 'people' || r.group === 'places')
            .map((r) => (
              <label key={r.id}>
                <input type="checkbox" name="refs" value={r.id} defaultChecked={row.refs?.includes(r.id)} />
                {labelOf(r)} <small>{r.info}</small>
              </label>
            ))}
        </details>
      )}
      <div className="flex">
        {exists && ['people', 'places'].includes(row.group) && (
          <button className="danger" type="button" onClick={() => ask(true)}>
            <Trash2 />
            移除
          </button>
        )}
        <button className="primary right">保存到草稿</button>
      </div>
    </form>
  )
}
