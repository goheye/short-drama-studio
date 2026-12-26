export class Conflict extends Error {}
export function requireState(value: unknown, message: string): asserts value {
  if (!value) throw new Conflict(message)
}
