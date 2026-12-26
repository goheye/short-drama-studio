import { z } from 'zod'
const fields = z
  .object({
    id: z
      .string()
      .regex(/^[a-z][a-z0-9-]{0,60}$/)
      .refine((id) => !Object.hasOwn(Object.prototype, id) && id !== 'all'),
    refs: z.array(z.string()).optional(),
    info: z.string().trim().max(180),
    text: z.string().trim().min(1).max(20000),
  })
  .strict()
export const item = z.discriminatedUnion('group', [
  fields.extend({ group: z.enum(['people', 'places', 'story']), name: z.string().trim().min(1).max(100) }),
  fields.extend({ group: z.literal('episodes'), info: z.string().regex(/^第 [1-9]\d* 集$/) }),
])
export const projectName = z.string().trim().min(1).max(60)
const paragraph = z.string().trim().min(1).max(12000)
export const proposalBody = z.strictObject({
  intent: paragraph,
  approach: paragraph,
  effects: paragraph,
  preserve: paragraph,
})
export const command = z.intersection(
  z.object({ serial: z.number().int().nonnegative(), stage: z.enum(['source', 'plan']) }),
  z.discriminatedUnion('type', [
    z.object({ type: z.literal('edit'), value: item }),
    z.object({ type: z.enum(['remove', 'undo', 'undoNote']), id: z.string() }),
    z.object({ type: z.literal('note'), id: z.string(), value: z.string().trim().max(4000) }),
    z.object({ type: z.literal('thread'), index: z.int().nonnegative(), text: z.string().trim().max(20000) }),
    z.object({ type: z.literal('editProposal'), id: z.uuid(), body: proposalBody }),
    z.object({ type: z.enum(['approveRevision', 'discardProposal']), id: z.uuid() }),
    z.object({ type: z.enum(['confirm', 'reopen', 'back', 'cancel']) }),
  ]),
)
export const operation = z.object({
  serial: z.number().int().positive(),
  type: z.enum([
    'understand',
    'reduce',
    'approve',
    'design',
    'write',
    'check',
    'stop',
    'save',
    'resolve',
    'export',
  ]),
  start: z.number().int().positive().optional(),
  no: z.number().int().positive().optional(),
  revision: z.number().int().positive().optional(),
  text: z.string().max(250000).optional(),
})
