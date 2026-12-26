export { cleanSummary, type Category, type Context } from '../../../../packages/feedback-contracts/index.ts'
import type { Category, Context } from '../../../../packages/feedback-contracts/index.ts'
export type FeedbackContext = Context & { task?: string }
export type FeedbackReply =
  | { type: 'answer' | 'clarify'; message: string }
  | { type: 'ready'; message: string; summary: string; category: Category }
