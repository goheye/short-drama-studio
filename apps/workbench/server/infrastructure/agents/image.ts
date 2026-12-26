import { z } from 'zod'

export const screenshot = z
  .strictObject({
    mimeType: z.enum(['image/png', 'image/jpeg']),
    data: z.base64().max(4_194_304),
  })
  .refine(({ mimeType, data }) => data.startsWith(mimeType === 'image/png' ? 'iVBORw0KGgo' : '/9j/'))
export type Screenshot = z.infer<typeof screenshot>
export class ImageUnsupported extends Error {}
export function claudeInput(prompt: string, image: Screenshot) {
  return (
    JSON.stringify({
      type: 'user',
      message: {
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: image.mimeType, data: image.data } },
          { type: 'text', text: prompt },
        ],
      },
    }) + '\n'
  )
}
export function codexInput(text: string, image?: Screenshot) {
  return [
    ...(image ? [{ type: 'image', url: 'data:' + image.mimeType + ';base64,' + image.data }] : []),
    { type: 'text', text },
  ]
}
