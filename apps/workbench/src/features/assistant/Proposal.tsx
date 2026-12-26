import { useState, useEffect } from 'react'
import {
  parts,
  type Action,
  type Proposal,
  type ProposalBody,
  type Version,
} from '../../../shared/domain/model.ts'
import { useAssistant } from './Assistant.tsx'

const keys = Object.keys(parts) as (keyof ProposalBody)[]
export function ProposalText({
  proposal,
  version,
  pending,
}: {
  proposal: Proposal
  version: Version
  pending?: boolean
}) {
  const a = useAssistant()
  return (
    <>
      {keys.map((key, i) => (
        <section className="planField" key={key}>
          <h3>
            0{i + 1}　{parts[key]}
          </h3>
          <p>{proposal.body[key]}</p>
        </section>
      ))}
      <button
        onClick={() => {
          a.add(version.stage, version.id, {
            key: 'proposal:' + proposal.id,
            title: 'V' + version.number + ' · 修订方案',
            after: keys.map((k) => parts[k] + ' · ' + proposal.body[k]).join('\n'),
          })
        }}
      >
        {pending ? '继续讨论' : '引用方案到会话'}
      </button>
    </>
  )
}
export function Approval({
  proposal: p,
  version,
  revision,
  act,
  busy,
}: {
  proposal: Proposal
  version: Version
  revision: number
  act: (action: Action) => void
  busy: boolean
}) {
  const [edit, change] = useState(false)
  const a = useAssistant()
  useEffect(() => a.locate('修订方案 · V' + version.number), [version.id])
  const stale = revision !== p.revision || version.id !== p.base
  return (
    <div className="approval paper pad">
      <h2>审阅修订方案</h2>
      <p>基于 V{version.number} · 仅执行下方方案及生成时的全部草稿。后续讨论需重新生成才会纳入。</p>
      {edit ? (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            act({
              type: 'editProposal',
              id: p.id,
              body: Object.fromEntries(new FormData(e.currentTarget)) as ProposalBody,
            })
          }}
        >
          {keys.map((k) => (
            <label key={k}>
              {parts[k]}
              <textarea required name={k} maxLength={12000} rows={4} defaultValue={p.body[k]} />
            </label>
          ))}
          <button type="button" onClick={() => change(false)}>
            取消
          </button>{' '}
          <button disabled={busy} className="primary">
            保存方案
          </button>
        </form>
      ) : (
        <>
          {stale && <div className="alert">草稿已变化，请重新生成方案。</div>}
          <ProposalText proposal={p} version={version} pending />
          <div className="flex planActions">
            <button
              className="link"
              disabled={busy}
              onClick={() => act({ type: 'discardProposal', id: p.id })}
            >
              放弃方案
            </button>
            {!stale && <button onClick={() => change(true)}>编辑方案</button>}
            <button
              disabled={busy || a.busy}
              onClick={() => {
                void a.send({ mode: 'proposal' })
              }}
            >
              重新生成方案
            </button>
            {!stale && (
              <button
                className="primary right"
                disabled={busy || a.busy}
                onClick={() => act({ type: 'approveRevision', id: p.id })}
              >
                批准并执行
              </button>
            )}
          </div>
          <small>执行后生成待复核新版，不会确认版本或启动下一阶段。放弃方案仍保留草稿。</small>
        </>
      )}
    </div>
  )
}
