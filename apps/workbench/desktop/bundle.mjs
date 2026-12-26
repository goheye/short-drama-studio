import { buildConfig } from '../server/infrastructure/config.ts'
import { parse } from 'yaml'
import { createHash } from 'node:crypto'
import { build } from 'esbuild'
import { cpSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import pkg from '../package.json' with { type: 'json' }
const { cloud, updates } = buildConfig(process.env)
const out = 'out/service/'
mkdirSync(out, { recursive: true })
await build({
  entryPoints: ['desktop/worker.ts'],
  outfile: out + 'worker.mjs',
  external: ['@aws-sdk/client-s3'],
  platform: 'node',
  define: { __BUILT_CLOUD__: JSON.stringify(cloud) },
  format: 'esm',
  bundle: true,
  target: 'node24',
  banner: {
    js: "import {createRequire as _create} from 'node:module';const require=_create(import.meta.url);",
  },
})
cpSync('server/skills', out + 'skills', { recursive: true })
cpSync(process.execPath, out + (process.platform === 'win32' ? 'node.exe' : 'node'))
writeFileSync(
  out + 'version.json',
  JSON.stringify({ version: pkg.version, builtAt: new Date().toISOString() }),
)

// Keep the source inside app.asar. The installer metadata uses the same validated base.
// The isolated Windows upgrade rehearsal needs updater cache metadata even in offline packages.
writeFileSync('out/main/updates.json', JSON.stringify(updates))
const builder = parse(readFileSync('electron-builder.yml', 'utf8'))
builder.publish = { provider: 'generic', url: updates || 'https://updates.invalid/' }
writeFileSync('out/builder.json', JSON.stringify(builder))
if (updates) {
  console.log('UPDATE_SHA256', createHash('sha256').update(updates).digest('hex'))
  console.log('CLOUD_SHA256', createHash('sha256').update(cloud).digest('hex'))
}
