import type { Episode } from '../../../shared/contracts/word.ts'
export function full(e: Episode) {
  return e.lines.map((l) => l.text).join('\n')
}
export function skim(e: Episode) {
  return e.lines
    .map(({ text }) => {
      const words = text.match(/(?:@[^{}@\s]{1,20})?[{｛][^}｝]+[}｝]|“[^”]+”/g) ?? []
      return text.length <= 100
        ? text
        : [text.slice(0, 48), ...words.filter((w) => !text.slice(0, 48).includes(w)), text.slice(-24)].join(
            '…',
          )
    })
    .join('\n')
}
