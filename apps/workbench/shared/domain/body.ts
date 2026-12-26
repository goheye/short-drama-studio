import type { Item } from './model.ts'
export type Token = { kind: 'role' | 'location' | 'dialogue' | 'text'; text: string; id?: string }
export class PassageError extends Error {
  constructor(index: number, reason: string) {
    super('第 ' + (index + 1) + ' 段 · ' + reason)
    this.index = index
  }
  readonly index: number
}
export function bodyLines(raw: string) {
  return raw
    .trim()
    .split(/\r?\n+/)
    .map((s) => s.trim())
    .filter(Boolean)
}

// Normalize only explicit time and interior/exterior pairs. Never infer either from the place.
function sceneSuffix(input: string) {
  const match = input.match(
    /^(?:[-－—]\s*(白天|夜晚|日|夜|晨|昏|傍晚)\s*[-－—]\s*(室?[内外])|[（(]\s*(白天|夜晚|日|夜|晨|昏|傍晚)\s*[／/、-]\s*(室?[内外])\s*[）)])/,
  )
  if (!match) return
  const time = (match[1] ?? match[3]).replace('白天', '日').replace('夜晚', '夜')
  return { length: match[0].length, text: '-' + time + '-' + (match[2] ?? match[4]).slice(-1) }
}

export function parseBody(raw: string, items: Item[]) {
  const entries = items
    .filter((i): i is Item & { name: string } => i.group === 'people' || i.group === 'places')
    .sort((a, b) => b.name.length - a.name.length)
  const lines = bodyLines(raw)
  if (!lines.length || !lines[0].startsWith('@'))
    throw new PassageError(0, '请在整集开头写明场景，如 @街角-日-外')
  const out = lines.map((rawLine, index) => {
    // A standalone thought has a clear boundary. Never guess where mixed dialogue ends.
    const line = rawLine
      .replaceAll('｛', '{')
      .replaceAll('｝', '}')
      // Only a complete registered speaker at the beginning of a dialogue is unambiguous.
      .replace(/^[^@{}]+(?=\{)/, (prefix) => {
        const name = prefix.trimEnd()
        return entries.some((row) => row.group === 'people' && row.name === name) ? '@' + name : prefix
      })
      .replace(/^(（@[^@{}（）]+ 内心OS）)[ \t]*([^@{}｛｝\s][^@{}｛｝]*)$/, '$1{$2}')
    const tokens: Token[] = []
    const fail = (msg: string) => new PassageError(index, msg)
    let offset = 0
    while (offset < line.length) {
      const tail = line.slice(offset)
      const os = tail.startsWith('（@') && /^（@[^{}@]+ 内心OS）\{/.test(tail)
      if (!os && /^（@[^@{}（）]+ 内心OS）/.test(tail)) throw fail('请将内心独白写成 （@人物 内心OS）{内容}')
      if (!os && !tail.startsWith('@')) {
        if (/^[{}｛｝]/.test(tail)) throw fail('对白须写为 @人物{台词}，请检查说话人与括号。')
        const text = tail.match(/^(?:(?!（@)[^@{}｛｝])+/)?.[0] ?? tail[0]
        tokens.push({ kind: 'text', text })
        offset += text.length
        continue
      }
      if (os) {
        tokens.push({ kind: 'text', text: '（' })
        offset++
      }
      const names = entries.filter((i) => line.startsWith(i.name, offset + 1))
      const row = names[0]
      if (!row || names[1]?.name === row.name) throw fail('名称未登记或重名，请核对蓝本 ' + tail.slice(0, 16))
      let text = '@' + row.name
      offset += text.length
      if (row.group === 'places') {
        const suffix = sceneSuffix(line.slice(offset))
        if (!suffix || os) throw fail('场景标记不完整，如 @街角-日-外')
        tokens.push({ kind: 'location', text: text + suffix.text, id: row.id })
        offset += suffix.length
        continue
      }
      tokens.push({ kind: 'role', text, id: row.id })
      if (os) {
        tokens.push({ kind: 'text', text: ' 内心OS）' })
        offset += ' 内心OS）'.length
      }
      if (line[offset] === '{' || os) {
        const words = line.slice(offset).match(/^\{([^@{}]+)\}/)
        if (!words?.[1].trim()) throw fail('台词不能为空、跨行或嵌套标记')
        tokens.push({ kind: 'dialogue', text: words[0], id: row.id })
        offset += words[0].length
      }
    }
    return tokens
  })
  if (out[0][0]?.kind !== 'location') throw new PassageError(0, '第一行需要场景标记')
  return out
}
const esc = (s: string) =>
  s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
export function serialize(rows: Token[][], mode: 'plain' | 'html' | 'storage') {
  return rows
    .map((tokens) =>
      tokens
        .map(({ kind, text }) => {
          if (mode === 'plain') return text
          if (kind === 'text' || kind === 'dialogue') return mode === 'html' ? esc(text) : text
          const name = esc(text.slice(1)),
            type = kind === 'role' ? 'character' : 'scene'
          if (mode === 'storage') return '<' + kind + '>' + name + '</' + kind + '>'
          return (
            '<span class="mention-tag mention-tag--' +
            type +
            '" contenteditable="false" data-member="' +
            name +
            '" data-type="image" data-mention-kind="' +
            type +
            '" data-storage-tag="' +
            kind +
            '">@' +
            name +
            '</span>'
          )
        })
        .join(''),
    )
    .join(mode === 'html' ? '<br><br>' : '\n\n')
}
export function sliceTokens(tokens: Token[], start: number, end: number) {
  let pos = 0
  const spans = tokens.map((t) => {
    const left = pos
    pos += t.text.length
    return { left, right: pos }
  })
  tokens.forEach((t, i) => {
    if (t.kind !== 'dialogue') return
    const os = tokens[i - 1].text === ' 内心OS）'
    const left = spans[i - (os ? 3 : 1)].left
    if (start < spans[i].right && end > left) {
      start = Math.min(start, left)
      end = Math.max(end, spans[i].right)
    }
  })
  return tokens.flatMap((t, i) => {
    const { left, right } = spans[i]
    if (right <= start || left >= end) return []
    return [t.kind === 'text' ? { ...t, text: t.text.slice(Math.max(0, start - left), end - left) } : t]
  })
}

// Preserve original line boundaries even when a legacy paragraph contains a transition.
export function sceneBlocks(rows: Token[][]) {
  const blocks: { row: number; tokens: Token[] }[][] = []
  rows.forEach((tokens, row) => {
    for (const token of tokens) {
      if (token.kind === 'location' || !blocks.length) blocks.push([])
      const block = blocks.at(-1)!
      if (block.at(-1)?.row !== row) block.push({ row, tokens: [] })
      block.at(-1)!.tokens.push(token)
    }
  })
  return blocks
}
