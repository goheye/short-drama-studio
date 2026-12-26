import { unzipSync } from 'fflate'
import { SaxesParser } from 'saxes'

import type { Episode } from '../../../shared/contracts/word.ts'

export function readWord(data: Uint8Array): Episode[] {
  const max = 24 * 1024 * 1024
  let xml: string
  try {
    const doc = unzipSync(data, {
      filter: (entry) => entry.name === 'word/document.xml' && entry.originalSize <= max,
    })['word/document.xml']
    if (!doc || doc.length > max) throw Error()
    xml = new TextDecoder('utf-8', { fatal: true }).decode(doc)
  } catch {
    throw Error('请上传有效的 DOCX 文件，正文 XML 不超过 24 MB。')
  }
  const list: Episode[] = []
  let current: Episode | undefined,
    part: number | undefined,
    paragraph = 0,
    raw = '',
    inside = false
  function consume(line: string) {
    const text = line.trim()
    if (!text) return
    const title = text.match(/^第\s*(\d+)\s*集(?:\s*第\s*(\d+)\s*段)?$/)
    if (title) {
      const n = Number(title[1])
      if (title[2]) {
        if (n !== current?.no) throw Error('Word 第 ' + paragraph + ' 段引用了无法对应的第 ' + n + ' 集')
        part = Number(title[2])
        return
      }
      const expected = list.length + 1
      if (n !== expected)
        throw Error(
          'Word 第 ' +
            paragraph +
            ' 段应为第 ' +
            expected +
            ' 集，读到第 ' +
            n +
            ' 集。请检查缺集、重号或顺序。',
        )
      part = undefined
      current = { no: n, lines: [] }
      list.push(current)
    } else if (/^第\s*[\d一二三四五六七八九十百零〇]+\s*集/.test(text)) {
      throw Error('Word 第 ' + paragraph + ' 段集号不明确，请用独立一行的「第1集」格式。')
    } else current?.lines.push({ paragraph, part, text })
  }
  const parser = new SaxesParser({ xmlns: true })
  const word = (uri: string) =>
    uri.endsWith('/wordprocessingml/2006/main') || uri.endsWith('/wordprocessingml/main')
  parser.on('doctype', () => {
    throw Error('不支持带 DTD 的 Word')
  })
  parser.on('opentag', (tag) => {
    if (!word(tag.uri)) return
    if (tag.local === 'p') {
      paragraph++
      raw = ''
    }
    if (tag.local === 't') inside = true
    if (['br', 'cr'].includes(tag.local)) raw += '\n'
    if (tag.local === 'tab') raw += '\t'
  })
  parser.on('text', (t) => {
    if (inside) raw += t
  })
  parser.on('closetag', (tag) => {
    if (!word(tag.uri)) return
    if (tag.local === 't') inside = false
    if (tag.local === 'p') raw.split(/\r?\n/).forEach(consume)
  })
  parser.write(xml).close()
  if (!list.length) throw Error('没有找到集号。每集请以独立一行的「第1集」开始。')
  const empty = list.find((e) => !e.lines.length)
  if (empty) throw Error('第 ' + empty.no + ' 集没有正文，请检查原稿。')
  return list
}
