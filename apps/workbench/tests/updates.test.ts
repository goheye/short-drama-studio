import { test } from 'node:test'
import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import assert from 'node:assert/strict'
import { newer, verifyRelease, validatePackage } from '../desktop/manifest.ts'

const { publicKey, privateKey } = generateKeyPairSync('ed25519')
const key = Buffer.from(publicKey.export({ format: 'pem', type: 'spki' }))
const pkg = Buffer.from('test installer')
const item = {
  platform: 'windows-x64',
  version: '0.2.10',
  publishedAt: new Date().toISOString(),
  notes: ['修复'],
  size: pkg.length,
  sha256: createHash('sha256').update(pkg).digest('hex'),
  sha512: createHash('sha512').update(pkg).digest('base64'),
}
const signed = (body: unknown) => {
  const bytes = Buffer.from(JSON.stringify(body))
  return { payload: bytes.toString('base64'), signature: sign(null, bytes, privateKey).toString('base64') }
}
test('验证发布签名、平台、严格版本和升级方向', () => {
  assert(newer('0.2.10', '0.2.9'))
  assert(!newer('0.2.9', '0.2.10'))
  assert(!newer('0.2.9', '0.2.9'))
  const valid = signed(item)
  assert.deepEqual(verifyRelease(JSON.stringify(valid), key), item)
  assert.throws(() =>
    verifyRelease(JSON.stringify({ ...valid, payload: signed({ ...item, notes: ['替换'] }).payload }), key),
  )
  for (const bad of [{ version: '../../foo' }, { platform: 'linux' }, { url: 'https://example.org' }])
    assert.throws(() => verifyRelease(JSON.stringify(signed({ ...item, ...bad })), key))
})
test('更新下载必须绑定已签名版本、文件、大小和内容', () => {
  const signedRelease = verifyRelease(JSON.stringify(signed(item)), key)
  const f = { url: 'ScriptAdapt-Setup.exe', size: item.size, sha512: item.sha512 }
  const candidate = { version: item.version, files: [f] }
  validatePackage(signedRelease, candidate)
  for (const invalid of [
    { version: '9.0.0' },
    { files: [f, f] },
    { files: [{ ...f, url: 'https://example.org/x.exe' }] },
    { files: [{ ...f, sha512: 'invalid' }] },
    { files: [{ ...f, size: 12345 }] },
  ])
    assert.throws(() => validatePackage(signedRelease, { ...candidate, ...invalid }))
})
test('同一渠道按语义版本升级，禁止逆向、重复、混用标签或路径', () => {
  const versions = [
    '1.0.0-beta.1',
    '1.0.0-beta.2',
    '1.0.0-beta.10',
    '1.0.0-rc.1',
    '1.0.0',
    '1.0.1-beta.1',
    '1.0.1',
    '1.1.0',
    '2.0.0',
  ]
  for (const [i, version] of versions.entries()) {
    assert.equal(verifyRelease(JSON.stringify(signed({ ...item, version })), key).version, version)
    for (const [j, current] of versions.entries()) assert.equal(newer(version, current), i > j)
  }
  for (const version of [
    '1.0.0-beta.0',
    '1.0.0-beta.01',
    'v1.0.0',
    '1.0.0-beta',
    '1.0.0-rc.2/x',
    '1.0.0+build',
    '1.0.0-nightly.1',
    '01.0.0',
  ])
    assert.throws(() => newer(version, '1.0.0'))
})
