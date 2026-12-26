import type { Version } from '../../../shared/domain/model.ts'
import type { Token } from '../../../shared/domain/body.ts'

export function Render({ tokens, version }: { tokens: Token[]; version: Version }) {
  return (
    <>
      {tokens.map((t, i) => (
        <span
          key={i}
          className={'tok ' + t.kind}
          title={t.id ? version.items.find((r) => r.id === t.id)?.info : undefined}
        >
          {t.text}
        </span>
      ))}
    </>
  )
}
