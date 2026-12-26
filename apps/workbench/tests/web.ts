// Playwright fixtures only. No HTTP listener ships in the desktop app.
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { join, extname } from 'node:path'
import { application as core } from '../server/app/application.ts'
export function application(...args: Parameters<typeof core>) {
  const local = core(...args)
  return createServer(async (req, res) => {
    const url = req.url!.replace('favicon.ico?brand', 'favicon.ico')
    if (!url.startsWith('/api/')) {
      if (!/^\/(?:theme\.js|favicon\.ico|assets\/[\w.-]+)?$/.test(url)) return res.writeHead(404).end()
      const path = url === '/' ? 'index.html' : url
      const mime: Record<string, string> = {
        '.js': 'text/javascript',
        '.css': 'text/css',
        '.ico': 'image/x-icon',
        '.svg': 'image/svg+xml',
      }
      res.setHeader('Content-Type', mime[extname(path)] ?? 'text/html')
      return res.end(await readFile(join(import.meta.dirname, '../out/renderer', path)))
    }
    if (url === '/api/updates') return res.end(JSON.stringify({ version: 'dev', phase: 'idle' }))
    if (url === '/api/runtime/stop') return res.writeHead((await local.exit()) ? 409 : 200).end()
    const chunks = []
    for await (const b of req) chunks.push(b)
    const ctl = new AbortController()
    res.on('close', () => {
      if (!res.writableEnded) ctl.abort()
    })
    const reply = await local.dispatch(
      {
        url,
        method: req.method === 'POST' ? 'POST' : 'GET',
        mime: req.headers['content-type'] || '',
        data: Buffer.concat(chunks),
      },
      (s) => {
        if (!res.headersSent) res.setHeader('Content-Type', 'application/x-ndjson')
        res.write(s)
      },
      ctl.signal,
    )
    if (!res.headersSent) {
      res.writeHead(reply.code, {
        'Content-Type': reply.mime,
        ...(reply.name
          ? { 'Content-Disposition': "attachment; filename*=UTF-8''" + encodeURIComponent(reply.name) }
          : {}),
      })
    }
    res.end(reply.data)
  }).on('close', () => local.close())
}
