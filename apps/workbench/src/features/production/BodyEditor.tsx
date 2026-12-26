import { Render } from './Render.tsx'
import { useState } from 'react'
import type { Manuscript, Version } from '../../../shared/domain/model.ts'
import { parseBody, type Token } from '../../../shared/domain/body.ts'
import { Dialog } from '../../shared/Dialog.tsx'

import type { Run } from '../../shared/Run.ts'
export function BodyEditor({
  script,
  plan,
  run,
  close,
  error,
  busy,
}: {
  script: Manuscript
  plan: Version
  run: Run
  close: () => void
  error: string
  busy: boolean
}) {
  const [text, change] = useState(script.text)
  let rows: Token[][] = [],
    message = ''
  try {
    rows = parseBody(text, plan.items)
  } catch (e) {
    message = (e as Error).message
  }
  return (
    <Dialog close={close} busy={busy}>
      <h2>编辑第 {script.no} 集</h2>
      <small>人物用 @姓名，台词用 @姓名{'{台词}'}，转场用 @场景-日-外</small>
      <textarea
        className="bodyEdit"
        aria-label="整集正文"
        value={text}
        onChange={(e) => change(e.target.value)}
      />
      {(message || error) && <div className="alert">{message || error}</div>}
      <button
        className="primary"
        disabled={!!message}
        onClick={async () => {
          if (await run({ type: 'save', no: script.no, revision: script.revision, text })) close()
        }}
      >
        保存修改
      </button>
      <h4>阅读预览</h4>
      {rows.map((tokens, i) => (
        <p key={i}>
          <Render tokens={tokens} version={plan} />
        </p>
      ))}
    </Dialog>
  )
}
