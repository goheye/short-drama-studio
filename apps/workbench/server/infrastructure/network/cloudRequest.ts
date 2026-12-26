import { Conflict } from '../../modules/projects/conflict.ts'
export async function cloudRequest(
  endpoint: string,
  token: string | undefined,
  conflict: () => void,
  path: string,
  body?: unknown,
  base?: number,
) {
  if (!endpoint) throw new Conflict('当前未配置云服务，请使用本地功能。')
  const url = new URL(endpoint)
  if (url.protocol !== 'https:' && url.hostname !== '127.0.0.1') throw new Conflict('需要 HTTPS')
  const zip = Buffer.isBuffer(body)
  const r = await fetch(endpoint + '/api/' + path, {
    redirect: 'error',
    signal: AbortSignal.timeout(
      zip || path === 'feedback/intake' || path.includes('snapshots') ? 60000 : 8000,
    ),
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      ...(token ? { authorization: 'Bearer ' + token } : {}),
      'content-type': zip ? 'application/zip' : 'application/json',
      ...(zip ? { 'if-match': 'revision-' + base } : {}),
    },
    body: zip ? new Uint8Array(body) : JSON.stringify(body),
  })
  if (!r.ok) {
    if (r.status === 409) conflict()
    throw new Conflict(
      r.status === 401
        ? token
          ? '登录已过期，请退出后重新登录'
          : '账号或密码错误'
        : r.status === 409
          ? '云端有更新，正在重新检查'
          : r.status === 429
            ? '请求频繁，请稍后重试'
            : '云端请求失败，请核对输入或稍后重试',
    )
  }
  return r
}
