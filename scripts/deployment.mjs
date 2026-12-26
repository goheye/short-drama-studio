// Maintainer-only routing. Never load a deployment target from a checkout or a PR.
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { parseEnv } from 'node:util'

// This module also runs in the standalone feedback CLI, without npm dependencies.
export function deployment(env = process.env, home = homedir()) {
  try {
    const local =
      env.RELEASE_INSTANCE || env.CI || env.GITHUB_ACTIONS
        ? {}
        : parseEnv(readFileSync(join(home, '.config/chuhai-release/deploy.env'), 'utf8'))
    const instance = env.RELEASE_INSTANCE || local.RELEASE_INSTANCE
    const region = env.RELEASE_REGION || local.RELEASE_REGION || 'cn-shanghai'
    if (!/^[a-f0-9]{32}$/i.test(instance ?? '') || !/^[a-z][a-z0-9-]+$/.test(region)) throw Error()
    return { instance, region }
  } catch {
    throw Error('请核对本机 SWAS 部署配置')
  }
}
