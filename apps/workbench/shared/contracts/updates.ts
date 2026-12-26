import { desktopVersionPattern } from '../../../../packages/feedback-contracts/version.ts'
import { z } from 'zod'

// The single pilot feed accepts only canonical beta, rc and final identifiers.
export const desktopVersion = z.string().regex(desktopVersionPattern)
export const release = z.strictObject({
  platform: z.enum(['windows-x64', 'mac-arm64', 'mac-x64']),
  version: desktopVersion,
  publishedAt: z.iso.datetime(),
  notes: z.array(z.string().min(1).max(300)).min(1).max(20),
  size: z
    .int()
    .positive()
    .max(512 * 1024 * 1024),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  sha512: z.string().regex(/^[A-Za-z0-9+/]{86}==$/),
})
export type Release = z.infer<typeof release>

export type UpdateState = {
  version: string
  active: boolean
  auto: boolean
  checked?: number
  checking: boolean
  release?: Release
  received: number
  error: string
  phase: 'idle' | 'downloading' | 'ready' | 'installing'
  blocked: string
}
