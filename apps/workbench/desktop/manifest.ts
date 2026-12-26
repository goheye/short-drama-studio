import semver from 'semver'
import { desktopVersion, release, type Release } from '../shared/contracts/updates.ts'
import { verify } from 'node:crypto'
import { z } from 'zod'
export function newer(next: string, current: string) {
  return semver.gt(desktopVersion.parse(next), desktopVersion.parse(current))
}
export function verifyRelease(raw: string, key: Buffer | string) {
  const { payload, signature } = z
    .strictObject({ payload: z.string().max(40000), signature: z.string().max(100) })
    .parse(JSON.parse(raw))
  const bytes = Buffer.from(payload, 'base64')
  if (!verify(null, bytes, key, Buffer.from(signature, 'base64'))) throw Error('signature')
  return release.parse(JSON.parse(bytes.toString()))
}
export const updateAction = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('auto'), enabled: z.boolean() }),
  z.strictObject({ action: z.literal('check') }),
  z.strictObject({ action: z.literal('install'), version: z.string() }),
])
export function validatePackage(
  item: Release,
  info: { version: string; files: { url: string; sha512: string; size?: number }[] },
) {
  const f = info.files[0]
  const expected = item.platform === 'windows-x64' ? 'ScriptAdapt-Setup.exe' : 'desktop.zip'
  if (
    item.version !== info.version ||
    info.files.length !== 1 ||
    f.url !== expected ||
    f.sha512 !== item.sha512 ||
    f.size !== item.size
  )
    throw Error('安装包与签名清单不符')
}
