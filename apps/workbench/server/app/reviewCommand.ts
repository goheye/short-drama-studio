import type { Command } from '../../shared/domain/model.ts'
import type { Projects } from '../modules/projects/store.ts'
import type { Workflow } from './workflow.ts'
import type { Sync } from '../modules/sync/sync.ts'

// Only a committed transition can trigger sync, cancellation or a revision task.
export function reviewCommand(
  store: Projects,
  flow: Workflow,
  sync: Pick<Sync, 'assertWritable' | 'confirmed'>,
  id: string,
  c: Command,
) {
  sync.assertWritable(id)
  const { value: job, view } = store.act(id, c)
  if (c.type === 'confirm') sync.confirmed()
  if (c.type === 'reopen' || c.type === 'cancel') flow.abort(id)
  if (job) void flow.run(view, undefined, job)
  return view
}
