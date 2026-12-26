import type { Version, Manuscript } from '../../../shared/domain/model.ts'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
export function stageScripts(dir: string, plan: Version, scripts: Manuscript[]) {
  for (const s of scripts)
    writeFileSync(join(dir, 'inputs', 'script-' + plan.id + '-' + s.no + '.txt'), s.text)
}
