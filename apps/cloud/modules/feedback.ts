import { runtimeVersionPattern } from '../../../packages/feedback-contracts/version.ts'
const fields: Record<string, RegExp> = {
  event:
    /^(start|stop|task|finished|cancelled|rate-limit|timeout|task-failed|server-error|check-failed|download-failed|install|sync-failed)$/,
  time: /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/,
  version: runtimeVersionPattern,
  task: /^[a-f0-9-]{36}$/,
  stage: /^(source|plan|write)$/,
  engine: /^(codex|claude|dsh)$/,
  model: /^(glm|deepseek|gpt|claude|o[134])[-a-zA-Z0-9.]{0,50}$/i,
}
export function valid(data: any) {
  if (
    !data ||
    Object.keys(data).sort().join() !==
      'arch,desktop,events,platform,version' ||
    typeof data.version !== 'string' ||
    !fields.version.test(data.version) ||
    !['win32', 'linux', 'darwin'].includes(data.platform) ||
    !['x64', 'arm64'].includes(data.arch)
  )
    return false
  if (
    !Array.isArray(data.desktop) ||
    data.desktop.length > 15 ||
    !data.desktop.every(
      (v: unknown) =>
        typeof v === 'string' &&
        /^[0-9T:.Z-]{10,32} (start|stop|service exit|setup exit|install|updated|desktop|restart) [A-Za-z0-9.-]{1,48}$/.test(
          v,
        ),
    )
  )
    return false
  return (
    Array.isArray(data.events) &&
    data.events.length <= 50 &&
    data.events.every(
      (e: any) =>
        e?.event &&
        e.time &&
        e.version &&
        Object.entries(e).every(([k, v]) =>
          ['batch', 'limit', 'retries'].includes(k)
            ? Number.isSafeInteger(v)
            : typeof v === 'string' &&
              Object.hasOwn(fields, k) &&
              fields[k].test(v),
        ),
    )
  )
}
