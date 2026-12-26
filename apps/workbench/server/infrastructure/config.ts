import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { parseEnv } from 'node:util'
import { z } from 'zod'

// Only these two public values may enter an official build. Never echo invalid input.
function address(path: string, local = false) {
  return z
    .string()
    .refine((value) => {
      if (!URL.canParse(value) || /[\s\\?#@%]/.test(value)) return false
      const url = new URL(value)
      if (url.pathname !== path || (value !== url.href && value + '/' !== url.href)) return false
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

const absolute = z.string().refine((s) => isAbsolute(s) && !/[\0\r\n"]/.test(s))
export function driverConfig(env = process.env, home = homedir()) {
  let file: NodeJS.ProcessEnv = {}
  if (!env.CI && !env.GITHUB_ACTIONS) {
    try {
      file = parseEnv(readFileSync(join(home, '.config/short-drama-studio/drivers.env'), 'utf8'))
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw Error('无法读取本机驱动配置')
    }
  }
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
  return result.data
}

// Forward the operating environment and only the selected CLI's own settings.
export function agentEnv(engine: 'dsh' | 'codex' | 'claude' | 'system', env = process.env) {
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
    dsh: ['DEEPSEEK_API_KEY', 'OPENAI_API_KEY', 'ANTHROPIC_API_KEY'],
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
