import type { FeedbackContext, FeedbackReply } from '../../../shared/contracts/feedback.ts'
import { z } from 'zod'
import { categories, pages } from '../../../../../packages/feedback-contracts/index.ts'

export const feedbackContext: z.ZodType<FeedbackContext> = z.strictObject({
  page: z.enum(pages),
  episode: z.int().positive().optional(),
  failed: z.boolean().optional(),
  confirmed: z.boolean().optional(),
  task: z.uuid().optional(),
})

const message = z.string().trim().min(1).max(2000)
export const reply: z.ZodType<FeedbackReply> = z.discriminatedUnion('type', [
  z.strictObject({ type: z.enum(['answer', 'clarify']), message }),
  z.strictObject({
    type: z.literal('ready'),
    message,
    summary: z.string().trim().min(1).max(4000),
    category: z.enum(categories),
  }),
])
