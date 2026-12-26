import type { Operation } from '../../shared/domain/model.ts'
export type Run = (op: Operation) => Promise<boolean>
