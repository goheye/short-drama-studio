import type { Production, WorkStep } from '../../../shared/domain/model.ts'

export function elapsed(ms: number) {
  const seconds = Math.max(0, Math.floor(ms / 1000))
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .slice(seconds < 3600 ? 1 : 0)
    .map((n) => String(n).padStart(2, '0'))
    .join(':')
}

export function ranges(numbers: number[]) {
  const parts: string[] = []
  for (let i = 0; i < numbers.length; i++) {
    const start = numbers[i]
    while (numbers[i + 1] === numbers[i] + 1) i++
    parts.push(start === numbers[i] ? String(start) : start + '–' + numbers[i])
  }
  return parts.join('、')
}

// Only compare new results from the same step. Cached results have no timing signal.
export function estimate(step: WorkStep, remaining: number, now: number) {
  if (step.reduced || step.units.some((u) => u.failed || u.waiting)) return
  const samples = step.units.filter((u) => u.finished !== undefined && !u.reused)
  const active = step.units.filter((u) => !u.finished)
  if (!remaining || !active.length || samples.length < 2 || active.some((u) => u.retry)) return
  const mean = samples.reduce((sum, u) => sum + u.finished! - u.started, 0) / samples.length
  if (mean < 1000) return
  const longest = Math.max(...active.map((u) => now - u.started))
  if (longest >= mean * 1.5) return
  const lanes = step.kind === 'write' ? active.length : Math.min(step.limit, remaining)
  // A queued batch needs a free slot. Dividing total work by parallelism
  // alone underestimates the last wave when only one batch remains queued.
  const slots = Array.from({ length: lanes }, (_, i) =>
    active[i] ? Math.max(0, mean - Math.max(0, now - active[i].started)) : 0,
  )
  for (let i = active.length; i < remaining; i++) slots[slots.indexOf(Math.min(...slots))] += mean
  const ms = Math.max(...slots)
  if (ms <= 0) return
  return ms < 60000 ? '预计本步还需不到 1 分钟' : '预计本步还需约 ' + Math.ceil(ms / 60000) + ' 分钟'
}

export function batches(data: Production, step: WorkStep) {
  const scope =
    step.kind === 'read' ? data.numbers : data.map!.filter((m) => m.no !== null).map((m) => m.original)
  const rows = []
  for (let i = 0; i < scope.length; i += step.size) {
    const numbers = scope.slice(i, i + step.size)
    const unit = step.units.find((u) => u.episodes[0] === numbers[0])
    rows.push({ numbers, unit })
  }
  return rows
}
