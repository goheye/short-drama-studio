import { z } from 'zod'
import { Invalid } from '../execution/agentPort.ts'
import type { Version, Manuscript } from '../../../shared/domain/model.ts'
import { PassageError, parseBody, serialize } from '../../../shared/domain/body.ts'
export function normalize(raw: unknown, plan: Version) {
  try {
    const text = z.string().max(250000).parse(raw)
    return serialize(parseBody(text, plan.items), 'plain')
  } catch (e) {
    if (e instanceof PassageError && typeof raw === 'string') {
      const problem = new BodyInvalid(e.message)
      problem.index = e.index
      throw problem
    }
    throw new BodyInvalid('本集正文为空、类型错误或超过长度限制')
  }
}
export class BodyInvalid extends Invalid {
  index?: number
}

export function verify(plan: Version, scripts: Manuscript[]) {
  const map = plan.map!.filter((m) => m.no !== null)
  if (
    map.length !== scripts.length ||
    map.some((m) => !scripts.some((s) => s.no === m.no && s.original === m.original))
  )
    throw new Invalid('仍有缺集或剧集对应错误')
  for (const s of scripts) normalize(s.text, plan)
}
