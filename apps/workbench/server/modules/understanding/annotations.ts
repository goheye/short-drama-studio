import type { Episode } from '../../../shared/contracts/word.ts'

// Word exports mix bare mentions, attached prose and bracketed location descriptions.
// Only seed names with a recognisable boundary. Unmatched text stays in the full script.
const speaker = /[@＠]([\p{Script=Han}A-Za-z·]{1,10})(?:\s*内心OS[）)])?\s*[{｛]/gu
const standalone = /[@＠]([\p{Script=Han}A-Za-z·]{1,8})(?=\s|$)/gu
const location =
  /^[@＠]([^@＠{}｛｝，。；：、！？,;:()（）\s-]{1,24}?)(?=-|[（(，,\s]|以(?:竖屏|横屏|全景|中景|远景|近景|特写|镜头)|竖屏|镜头|低机位|高机位|$)/u
// The camera direction is frequently glued directly to the location.
const camera =
  /(?:的?竖屏|画面|先给|先用|开篇|硬切|切换到|切(?=近景|双人)|切到|切回|切为|转到|拉成|采用|继续保持|低角度|(?:以|用)(?=.{0,12}(?:镜头|视角|景|特写))|(?:双人|单人|多人)?(?:中近景|中远景|近景|特写|中景|全景)).*$/u
const description = /^(?:-(?:日|夜|晨|昏|傍晚|白天|夜晚)-(?:内|外)|[（(][^()（）\n]{1,32}[）)])/u
type Hint = {
  name: string
  count: number
  episodes: number[]
  first: { episode: number; paragraph: number }
  variants: string[]
}

export function annotations(episodes: Episode[]) {
  const people = new Set<string>(),
    places = new Set<string>()
  for (const { lines } of episodes)
    for (const { text } of lines) {
      for (const [, name] of text.matchAll(speaker)) people.add(name)
      for (const hit of text.matchAll(standalone)) if (hit.index > 0) people.add(hit[1])
      const name = text
        .match(location)?.[1]
        ?.replace(camera, '')
        .replace(/(?:先|的)$/u, '')
      if (name) places.add(name)
    }
  // Use the longest known prefix for unpunctuated action lines. A mention need
  // not mean the character appeared, nor that they actually spoke the line.
  const names = new Set([...people, ...places])
  const longest = 24 // Maximum capture length above, independent of the number of names.
  const roles = new Map<string, Hint>(),
    scenes = new Map<string, Hint>()
  for (const { no, lines } of episodes)
    for (const { text, paragraph } of lines) {
      for (const hit of text.matchAll(/[@＠]/g)) {
        const tail = text.slice(hit.index + 1)
        let name = tail.slice(0, longest)
        while (name && !names.has(name)) name = name.slice(0, -1)
        if (!name) continue
        const scene = places.has(name) && !people.has(name)
        if (scene && hit.index !== 0) continue
        const target = scene ? scenes : roles
        const hint: Hint = target.get(name) ?? {
          name,
          count: 0,
          episodes: [],
          first: { episode: no, paragraph },
          variants: [],
        }
        hint.count++
        if (hint.episodes.at(-1) !== no) hint.episodes.push(no)
        const variant = scene && tail.slice(name.length).match(description)?.[0]
        if (variant && !hint.variants.includes(variant)) hint.variants.push(variant)
        target.set(name, hint)
      }
    }
  const sorted = (group: Map<string, Hint>) =>
    [...group.values()].sort((a, b) => b.episodes.length - a.episodes.length || b.count - a.count)
  return { people: sorted(roles), places: sorted(scenes) }
}
