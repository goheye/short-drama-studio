// Maintainer-only routing. Never load a deployment target from a checkout or a PR.
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { parseEnv } from 'node:util'
import { z } from 'zod'

const routing = z.object({
  instance: z.string().regex(/^[a-f0-9]{32}$/i),
  region: z.string().regex(/^[a-z][a-z0-9-]+$/),
})
export function deployment(env = process.env, home = homedir()) {
  try {
    const local =
      env.RELEASE_INSTANCE || env.CI || env.GITHUB_ACTIONS
        ? {}
        : parseEnv(readFileSync(join(home, '.config/chuhai-release/deploy.env'), 'utf8'))
    return routing.parse({
      instance: env.RELEASE_INSTANCE || local.RELEASE_INSTANCE,
      region: env.RELEASE_REGION || local.RELEASE_REGION || 'cn-shanghai',
    })
  } catch {
    throw Error('请核对本机 SWAS 部署配置')
  }
}
