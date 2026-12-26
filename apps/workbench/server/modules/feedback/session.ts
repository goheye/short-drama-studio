import { mkdirSync, mkdtempSync, rm } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { z } from 'zod'
import { feedbackContext, reply } from './schema.ts'
import { cleanSummary } from '../../../shared/contracts/feedback.ts'
import { screenshot } from '../../infrastructure/agents/image.ts'
import { openChannel, type Open } from '../../infrastructure/agents/channel.ts'
import { settings } from '../settings/settings.ts'
import { skill } from '../execution/skills.ts'
import { Conflict } from '../projects/conflict.ts'

const input = z
  .strictObject({
    session: z.uuid(),
    context: feedbackContext,
    message: z.string().max(4000),
    image: screenshot.optional(),
  })
  .refine((q) => q.message.trim() || q.image)
type Session = {
  dir: string
  controller: AbortController
  active: boolean
  timer?: NodeJS.Timeout
  turn?: Awaited<ReturnType<Open>>
  context: string
}

export class FeedbackSessions {
  private sessions = new Map<string, Session>()
  private open: Open
  private root: string
  constructor(root: string, open: Open = openChannel) {
    this.root = root
    this.open = open
  }
  stop(id: string) {
    const s = this.sessions.get(id)
    if (!s) return
    this.sessions.delete(id)
    clearTimeout(s.timer)
    s.controller.abort()
    rm(s.dir, { recursive: true, force: true, maxRetries: 3 }, (err) => {
      if (err) console.warn('反馈临时目录未清理')
    })
  }
  close() {
    for (const id of this.sessions.keys()) this.stop(id)
  }
  async chat(raw: unknown) {
    const q = input.parse(raw)
    const { task: _, ...context } = q.context
    const id = q.session
    let s = this.sessions.get(id)
    if (s?.active) throw new Conflict('还在整理上一条消息。')
    if (!s) {
      if (this.sessions.size >= 8) throw new Conflict('打开的反馈窗口较多，请关闭其他窗口后重试。')
      s = {
        dir: mkdtempSync(join(tmpdir(), 'adapt-feedback-')),
        controller: new AbortController(),
        context: JSON.stringify(context),
        active: false,
      }
      this.sessions.set(id, s)
    }
    const session = s
    const { signal } = session.controller
    clearTimeout(session.timer)
    session.active = true
    const expire = () => {
      if (this.sessions.get(id) === session) this.stop(id)
    }
    session.timer = setTimeout(expire, 120000).unref()
    const lifetime = new AbortController()
    let result = ''
    try {
      const cancelled = new Promise<never>((_, reject) =>
        signal.addEventListener('abort', () => reject(Error()), { once: true, signal: lifetime.signal }),
      )
      const run = async () => {
        if (!session.turn) {
          const { engine, model } = settings(this.root)
          const workspace = join(session.dir, 'work')
          mkdirSync(workspace, { mode: 0o700 })
          session.turn = await this.open(engine, model, workspace, signal)
        }
        signal.throwIfAborted()
        const prompt = [
          skill('workbench-guide'),
          skill('feedback-intake'),
          '打开反馈时的现场 ' + session.context,
          JSON.stringify({ message: cleanSummary(q.message), image: !!q.image }),
        ].join('\n')
        await session.turn(
          prompt,
          (chunk) => {
            if (signal.aborted || lifetime.signal.aborted) return
            if (result.length + chunk.length > 24000) {
              expire()
              return
            }
            result += chunk
          },
          true,
          q.image,
        )
      }
      await Promise.race([run(), cancelled])
      signal.throwIfAborted()
      const answer = reply.parse(
        JSON.parse(
          result
            .trim()
            .replace(/^```(?:json)?\s*/i, '')
            .replace(/\s*```$/, ''),
        ),
      )
      answer.message = cleanSummary(answer.message)
      if (answer.type === 'ready') answer.summary = cleanSummary(answer.summary)
      return answer
    } catch {
      expire()
      throw new Conflict(
        q.image ? '暂时没能看清图片。可以用文字描述，或直接反馈。' : '助手暂时无法回答，你可以直接反馈。',
      )
    } finally {
      lifetime.abort()
      session.active = false
      if (!signal.aborted) {
        clearTimeout(session.timer)
        session.timer = setTimeout(expire, 15 * 60000).unref()
      }
    }
  }
}
