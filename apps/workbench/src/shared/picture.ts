// Decode and re-encode locally. Do not send filenames, metadata or original image files.
export async function picture(file: File) {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 12 * 1024 * 1024)
    throw Error('请选择 12 MB 以内的 PNG、JPEG 或 WebP 图片。')
  const bitmap = await createImageBitmap(file).catch(() => {
    throw Error('无法读取图片，请重新选择。')
  })
  try {
    const canvas = document.createElement('canvas')
    const scale = Math.min(1, 2048 / Math.max(bitmap.width, bitmap.height))
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    const data = canvas.toDataURL('image/jpeg', 0.9).split(',')[1]
    if (!data || data.length > 4194304) throw Error('图片过大，请截取重点区域后再发送。')
    return { mimeType: 'image/jpeg' as const, data }
  } finally {
    bitmap.close()
  }
}
