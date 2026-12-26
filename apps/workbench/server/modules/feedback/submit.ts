import { z } from 'zod'
import { categories, isIntake, type Intake } from '../../../../../packages/feedback-contracts/index.ts'
import { feedbackContext } from './schema.ts'
import { cleanSummary } from '../../../shared/contracts/feedback.ts'
import { diagnostics } from '../../infrastructure/desktop/diagnostics.ts'
import { runtime } from '../../infrastructure/desktop/runtime.ts'
import { screenshot } from '../../infrastructure/agents/image.ts'
import { Conflict } from '../projects/conflict.ts'

const submission = z.strictObject({
  id: z.uuid(),
  context: feedbackContext,
  category: z.enum(categories),
  summary: z.string().min(1).max(4000),
  image: screenshot.optional(),
})
export function buildIntake(root: string, raw: unknown): Intake {
  const {
    context: { task, ...context },
    ...fields
  } = submission.parse(raw)
  if (fields.summary !== cleanSummary(fields.summary)) throw new Conflict('请先核对隐藏隐私后的反馈内容。')
  const intake = { ...fields, context, version: runtime.version }
  if (!isIntake(intake)) throw new Conflict('请检查反馈文字或重新选择截图。')
  if (!task) return intake
  const report = diagnostics(root)
  const events = report.events.filter((event) => event.task === task)
  return events.length ? { ...intake, diagnostics: { ...report, events, desktop: [] } } : intake
}
