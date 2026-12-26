// Maintainer-only routing. Never load a deployment target from a checkout or a PR.
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { parseEnv } from 'node:util'

export function deployment() {
  let instance = process.env.RELEASE_INSTANCE
  let region = process.env.RELEASE_REGION
  if (!instance) {
    const file = join(homedir(), '.config/chuhai-release/deploy.env')
    const local = parseEnv(readFileSync(file, 'utf8'))
    instance = local.RELEASE_INSTANCE
    region ||= local.RELEASE_REGION
  }
  region ||= 'cn-shanghai'
  if (!/^[a-f0-9]{32}$/i.test(instance ?? '') || !/^[a-z][a-z0-9-]+$/.test(region))
    throw Error('请核对本机 SWAS 部署配置')
  return { instance, region }
}
