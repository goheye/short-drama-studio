import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { parseEnv } from 'node:util'
import { z } from 'zod'

// https://fetch.spec.whatwg.org/#port-blocking — URL parsing alone permits these.
const blockedPorts = new Set([
  0, 1, 7, 9, 11, 13, 15, 17, 19, 20, 21, 22, 23, 25, 37, 42, 43, 53, 69, 77, 79, 87, 95, 101, 102, 103, 104,
  109, 110, 111, 113, 115, 117, 119, 123, 135, 137, 139, 143, 161, 179, 389, 427, 465, 512, 513, 514, 515,
  526, 530, 531, 532, 540, 548, 554, 556, 563, 587, 601, 636, 989, 990, 993, 995, 1719, 1720, 1723, 2049,
  3659, 4045, 4190, 5060, 5061, 6000, 6566, 6665, 6666, 6667, 6668, 6669, 6679, 6697, 10080,
])

// Only these two public values may enter an official build. Never echo invalid input.
function address(path: string, local = false) {
  return z
    .string()
    .refine((value) => {
      if (!URL.canParse(value) || /[\s\\?#@%]/.test(value)) return false
      const url = new URL(value)
      if (url.port && blockedPorts.has(Number(url.port))) return false
      const canonical = value.replace(/^(https:\/\/[^/:]+):443(?=\/|$)/, '$1')
      if (url.pathname !== path || (canonical !== url.href && canonical + '/' !== url.href)) return false
      const host = url.hostname
      if (local && host === '127.0.0.1') return ['http:', 'https:'].includes(url.protocol)
      return (
        url.protocol === 'https:' &&
        (z.regexes.domain.test(host) || z.regexes.ipv4.test(host)) &&
        !/^(127\.|0\.)|\.(localhost|local|invalid)$/.test(host)
      )
    })
    .transform((value) => new URL(value).href)
}
const service = address('/')
const development = address('/', true)
export function updateBase(value: unknown) {
  const result = address('/updates/desktop/').safeParse(value)
  if (!result.success) throw Error('WORKBENCH_UPDATES 需要有效的 HTTPS 更新目录')
  return result.data
}
export function buildConfig(env: NodeJS.ProcessEnv) {
  if (!env.WORKBENCH_OFFICIAL) return { cloud: '', updates: '' }
  if (
    env.WORKBENCH_OFFICIAL !== '1' ||
    (env.GITHUB_ACTIONS &&
      (env.GITHUB_EVENT_NAME !== 'workflow_dispatch' ||
        env.GITHUB_REF !== 'refs/heads/master' ||
        env.GITHUB_REPOSITORY !== 'goheye/short-drama-studio'))
  )
    throw Error('无效的官方构建环境')
  const cloud = service.safeParse(env.WORKBENCH_CLOUD)
  if (!cloud.success) throw Error('WORKBENCH_CLOUD 需要有效的 HTTPS 服务根地址')
  return { cloud: cloud.data.slice(0, -1), updates: updateBase(env.WORKBENCH_UPDATES) }
}

declare const __BUILT_CLOUD__: string
export function cloudEndpoint() {
  if (typeof __BUILT_CLOUD__ !== 'undefined' && __BUILT_CLOUD__) return __BUILT_CLOUD__
  const value = development.safeParse(process.env.WORKBENCH_CLOUD)
  return value.success ? value.data.slice(0, -1) : ''
}

function optionalEnv(path: string): NodeJS.ProcessEnv {
  try {
    return parseEnv(readFileSync(path, 'utf8'))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw Error('无法读取本机驱动配置')
    return {}
  }
}

const absolute = z.string().refine((s) => isAbsolute(s) && !/[\0\r\n"]/.test(s))

// Only the user's external drivers.env can grant access. A profile, process variable or
// project file naming a secret is not authorization to forward it.
const modelVariable = z
  .string()
  .regex(/^[A-Za-z_][A-Za-z0-9_]*$/)
  .refine(
    (name) =>
      !/^(?:RELEASE|DEPLOY|SIGNING|CSC|WIN_CSC|APPLE|ALIYUN|ALIBABA_CLOUD|AWS|GH|GITHUB|CI|ACTIONS|RUNNER|NODE|LD|DYLD|WORKBENCH|DSH|GIT|NPM|SSH)(?:_|$)/i.test(
        name,
      ),
  )
export function driverConfig(env = process.env, home = homedir()) {
  const file =
    env.CI || env.GITHUB_ACTIONS ? {} : optionalEnv(join(home, '.config/short-drama-studio/drivers.env'))
  const names = file.WORKBENCH_DSH_MODEL_ENV?.split(',').map((s) => s.trim())
  const modelEnv = z.array(modelVariable).optional().safeParse(names)
  if (!modelEnv.success) throw Error('本机 DSH 模型变量名无效或属于保留项')
  const result = z
    .object({
      dsh: absolute.optional(),
      patch: absolute.optional(),
      home: absolute.optional(),
    })
    .safeParse({
      dsh: env.WORKBENCH_DSH || file.WORKBENCH_DSH,
      patch: env.WORKBENCH_PATCH || file.WORKBENCH_PATCH,
      home: env.DSH_HOME || file.DSH_HOME,
    })
  if (!result.success) throw Error('本机驱动配置需要绝对路径')
  return { ...result.data, modelEnv: modelEnv.data }
}

const dshKeys = ['DEEPSEEK_API_KEY', 'OPENAI_API_KEY', 'ANTHROPIC_API_KEY']

// Parse JS driver credentials as data. Node's --env-file would also consume NODE_OPTIONS.
export function dshEnv(names: string[] = [], dot?: string) {
  const file = dot ? optionalEnv(dot) : {}
  const env: NodeJS.ProcessEnv = agentEnv('system')
  for (const key of [...dshKeys, ...names]) {
    const value = process.env[key] ?? file[key]
    if (value !== undefined) env[key] = value
  }
  return env
}

// Forward the operating environment and only the selected CLI's own settings.
export function agentEnv(engine: 'codex' | 'claude' | 'system', env = process.env) {
  const common = [
    'PATH',
    'PATHEXT',
    'HOME',
    'USER',
    'USERPROFILE',
    'HOMEDRIVE',
    'HOMEPATH',
    'APPDATA',
    'LOCALAPPDATA',
    'SYSTEMROOT',
    'WINDIR',
    'COMSPEC',
    'PROGRAMDATA',
    'PROGRAMFILES',
    'PROGRAMFILES(X86)',
    'TEMP',
    'TMP',
    'TMPDIR',
    'LANG',
    'LC_ALL',
    'XDG_CONFIG_HOME',
    'XDG_DATA_HOME',
    'XDG_CACHE_HOME',
    'XDG_RUNTIME_DIR',
    'HTTP_PROXY',
    'HTTPS_PROXY',
    'NO_PROXY',
    'NODE_EXTRA_CA_CERTS',
    'SSL_CERT_FILE',
  ]
  const keys = {
    system: [],
    claude: [
      'CLAUDE_CONFIG_DIR',
      'ANTHROPIC_API_KEY',
      'ANTHROPIC_AUTH_TOKEN',
      'ANTHROPIC_BASE_URL',
      'CLAUDE_CODE_OAUTH_TOKEN',
    ],
    codex: ['CODEX_HOME', 'OPENAI_API_KEY', 'OPENAI_BASE_URL'],
  }
  const allowed = new Set([...common, ...keys[engine]])
  return Object.fromEntries(Object.entries(env).filter(([key]) => allowed.has(key.toUpperCase())))
}
