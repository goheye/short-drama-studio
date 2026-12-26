import type { Version } from '../../../shared/domain/model.ts'
import type { Token } from '../../../shared/domain/body.ts'

export function Render({
  tokens,
  version,
  inspect,
  active,
}: {
  tokens: Token[]
  version: Version
  inspect?: (id: string) => void
  active?: string
}) {
  return (
    <>
      {tokens.map((t, i) => (
        <span
          key={i}
          className={'tok ' + t.kind + (active && active === t.id ? ' picked' : '')}
          {...(inspect && t.id && t.kind !== 'dialogue'
            ? {
                role: 'button',
                tabIndex: 0,
                onClick: () => {
                  if (getSelection()?.isCollapsed) inspect(t.id!)
                },
                onKeyDown: (e: React.KeyboardEvent) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    inspect(t.id!)
                  }
                },
              }
            : {})}
          title={t.id ? version.items.find((r) => r.id === t.id)?.info : undefined}
        >
          {t.text}
        </span>
      ))}
    </>
  )
}
