import { groups, type Item } from './model.ts'

// Evaluate the same display names that the script parser uses, across both kinds.
export function nameConflicts(items: Item[]) {
  const byName = new Map<string, Item[]>()
  const appearances = new Map<string, string[]>()
  for (const row of items) {
    if (row.group === 'episodes') {
      for (const ref of new Set(row.refs)) {
        if (!appearances.has(ref)) appearances.set(ref, [])
        appearances.get(ref)!.push(row.info)
      }
    } else if (row.group === 'people' || row.group === 'places') {
      if (!byName.has(row.name)) byName.set(row.name, [])
      byName.get(row.name)!.push(row)
    }
  }
  return [...byName].flatMap(([name, rows]) => {
    const problems = []
    if (rows.length > 1) problems.push('重名')
    if (/[@{}\r\n]/.test(name)) problems.push('名称中含 @、花括号或换行')
    return problems.length
      ? [
          {
            name,
            reason: problems.join('，'),
            entries: rows.map((r) => ({
              id: r.id,
              kind: groups[r.group],
              info: r.info,
              episodes: appearances.get(r.id) ?? [],
            })),
          },
        ]
      : []
  })
}
export type NameConflict = ReturnType<typeof nameConflicts>[number]
