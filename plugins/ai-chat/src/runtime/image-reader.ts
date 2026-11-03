// How the chat page reads attached images: the browser's FileReader, and a canvas to redraw
// an oversized image smaller (from cclient's `useAttachments.js`).
import type { ImageReader } from '../attachments'

/** WebP quality of a shrunk image. */
const QUALITY = 0.85

export const browserImageReader: ImageReader = {
  readDataUrl: (file) =>
    new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result as string)
      reader.onerror = () => reject(reader.error ?? new Error('The file could not be read.'))
      reader.readAsDataURL(file)
    }),

  async shrink(file, maxEdge) {
    const bitmap = await createImageBitmap(file)
    try {
      const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height))
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(bitmap.width * scale)
      canvas.height = Math.round(bitmap.height * scale)
      const context = canvas.getContext('2d')
      if (!context) throw new Error('The image could not be redrawn.')
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      return canvas.toDataURL('image/webp', QUALITY)
    } finally {
      bitmap.close()
    }
  }
}
