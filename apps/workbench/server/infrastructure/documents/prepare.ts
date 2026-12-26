import type { Episode } from '../../../shared/contracts/word.ts'
import { full } from '../../modules/understanding/episode.ts'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { sourcePath } from '../../modules/execution/tasks.ts'
export function prepare(dir: string, episodes: Episode[]) {
  mkdirSync(join(dir, 'inputs'), { recursive: true })
  for (const ep of episodes) writeFileSync(join(dir, sourcePath(ep.no)), full(ep))
}
