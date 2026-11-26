// What the chat page shows around a reply: the text its copy button copies and the
// working indicator's elapsed time. Pure: no Vue, Nuxt or Electron imports.
import type { UIMessage } from 'ai'

/** The reply's final text, the last text it wrote, trimmed; `undefined` when it has none. */
export function finalReplyText(message: UIMessage): string | undefined {
  const last = [...message.parts].reverse().find((part) => part.type === 'text')
  const text = last?.type === 'text' ? last.text.trim() : ''
  return text === '' ? undefined : text
}

/** What the user wrote in `message`, for its Copy action: its text without the images. */
export function sentText(message: UIMessage): string | undefined {
  const text = message.parts
    .map(part => (part.type === 'text' ? part.text : ''))
    .join('')
    .trim()
  return text === '' ? undefined : text
}

/** `m:ss`, or `h:mm:ss` from an hour on. */
export function formatElapsed(milliseconds: number): string {
  const total = Math.max(0, Math.floor(milliseconds / 1000))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = String(total % 60).padStart(2, '0')
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${seconds}` : `${minutes}:${seconds}`
}
