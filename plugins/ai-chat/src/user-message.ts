// The user's message as the SDK takes it: the text, with the attached images before it.
// Ported from cclient's `src/main/userMessage.js`. Pure: the chat page shares its limits.
import type { SDKUserMessage } from '@anthropic-ai/claude-agent-sdk'

/** The image types Claude accepts. */
export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'] as const

/** The most images one message carries. */
export const MAX_IMAGES = 20

/**
 * The Messages API's per-image limit, counted on the base64 payload to stay under it either
 * way.
 */
export const MAX_IMAGE_BASE64 = 5 * 1024 * 1024

const DATA_URL = /^data:(image\/(?:png|jpeg|gif|webp));base64,/
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/

const TOO_MANY = `You can attach up to ${MAX_IMAGES} images per message.`

/** One image of a message, as the Messages API takes it. */
export interface ParsedImage {
  mediaType: (typeof IMAGE_TYPES)[number]
  data: string
}

/**
 * The media type and base64 data of `dataUrl`, a base64 data URL of a PNG, JPEG, GIF or WebP
 * image of at most `MAX_IMAGE_BASE64` characters of data; throws otherwise.
 */
export function parseImage(dataUrl: unknown): ParsedImage {
  const match = typeof dataUrl === 'string' ? DATA_URL.exec(dataUrl) : null
  if (!match || typeof dataUrl !== 'string') throw new Error('Unsupported image.')
  const data = dataUrl.slice(match[0].length)
  if (data.length > MAX_IMAGE_BASE64) throw new Error('Image is too large.')
  if (!BASE64.test(data)) throw new Error('Unsupported image.')
  return { mediaType: match[1] as ParsedImage['mediaType'], data }
}

/**
 * Why `images` can't be sent with a message, or `undefined` when they can (none at all
 * included): a list of at most `MAX_IMAGES` images `parseImage` accepts.
 */
export function imagesProblem(images: unknown): string | undefined {
  if (images === undefined) return undefined
  if (!Array.isArray(images)) return 'The images must be a list.'
  if (images.length > MAX_IMAGES) return TOO_MANY
  for (const [index, image] of images.entries()) {
    try {
      parseImage(image)
    } catch (error) {
      return `Image ${index + 1}: ${(error as Error).message}`
    }
  }
  return undefined
}

/**
 * The SDK prompt: `text` as is, or, with `images`, a one-message stream whose content
 * carries the images before the text (as t3code sends them). The stream stays open until
 * `until` settles, so the session can still ask for approvals after the message is sent.
 */
export function toPrompt(
  text: string,
  images: readonly string[] = [],
  until: Promise<unknown> = Promise.resolve()
): string | AsyncIterable<SDKUserMessage> {
  if (images.length === 0) return text
  if (images.length > MAX_IMAGES) throw new Error(TOO_MANY)
  const content: Exclude<SDKUserMessage['message']['content'], string> = images.map((image) => {
    const { mediaType, data } = parseImage(image)
    return { type: 'image', source: { type: 'base64', media_type: mediaType, data } }
  })
  if (text.trim()) content.push({ type: 'text', text })
  const message: SDKUserMessage = {
    type: 'user',
    parent_tool_use_id: null,
    message: { role: 'user', content }
  }
  return (async function* () {
    yield message
    await until
  })()
}
