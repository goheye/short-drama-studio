// SWAS transport only. The application and signed manifest have no provider dependencies.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { deployment } from './deployment.mjs'
export async function publish({ dir, version, platform, files, endpoint, id }) {
  const { region, instance } = deployment()
  const args = ['--region', region, '-i', instance]
  function workbench(command) {
    try {
      return execFileSync('workbench', command, { encoding: 'utf8', stdio: 'pipe' })
    } catch {
      throw Error('部署命令失败，请在维护机核实')
    }
  }
  function remote(command) {
    const result = workbench(['exec', ...args, '-c', 'set -eu; ' + command + '; echo DEPLOY_OK'])
    if (!result.trim().endsWith('DEPLOY_OK')) throw Error('部署结果未确认')
  }
  const root = '/srv/chuhai-updates/desktop/' + platform
  const stage = '/tmp/chuhai-release-' + id
  const path = root + '/' + version
  remote('mkdir -m700 ' + stage + '; sudo mkdir -p ' + root + '; sudo mkdir ' + path)
  const digest = (data) => createHash('sha256').update(data).digest('hex')
  for (const name of files) {
    const file = dir + '/' + name
    const sha = digest(readFileSync(file))
    const tmp = stage + '/' + name
    workbench(['upload', file, tmp, ...args])
    remote(
      'echo "' +
        sha +
        '  ' +
        tmp +
        '" | sha256sum -c; sudo install -m644 ' +
        tmp +
        ' ' +
        path +
        '/' +
        name +
        '; rm ' +
        tmp,
    )
    const r = await fetch(endpoint + '/' + version + '/' + name, {
      redirect: 'error',
      signal: AbortSignal.timeout(300000),
    })
    if (!r.ok || digest(Buffer.from(await r.arrayBuffer())) !== sha)
      throw Error('公网文件校验失败，未切换清单')
  }
  const latest = readFileSync(dir + '/latest.json')
  const swap = root + '/.' + id
  remote(
    'echo ' +
      latest.toString('base64') +
      ' | base64 -d > ' +
      stage +
      '/latest.json; sudo install -m644 ' +
      stage +
      '/latest.json ' +
      swap +
      '; sudo mv -T ' +
      swap +
      ' ' +
      root +
      '/latest.json; rm ' +
      stage +
      '/latest.json; rmdir ' +
      stage,
  )
  const check = await fetch(endpoint + '/latest.json', { redirect: 'error' })
  if (!check.ok || (await check.text()) !== latest.toString()) throw Error('发布后清单复核失败')
}
