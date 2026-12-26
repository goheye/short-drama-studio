import { build } from 'esbuild'
import { cpSync, writeFileSync, mkdirSync } from 'node:fs'
import pkg from '../package.json' with { type: 'json' }
const out = 'out/service/'
mkdirSync(out, { recursive: true })
await build({
  entryPoints: ['desktop/worker.ts'],
  outfile: out + 'worker.mjs',
  external: ['@aws-sdk/client-s3'],
  platform: 'node',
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
