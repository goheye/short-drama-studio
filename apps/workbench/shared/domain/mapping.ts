import type { Mapping } from './model.ts'

export function initialMapping(numbers: number[]): Mapping[] | undefined {
  if (numbers.length <= 60) return numbers.map((n) => ({ original: n, no: n }))
}
