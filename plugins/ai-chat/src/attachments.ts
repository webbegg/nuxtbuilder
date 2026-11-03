// The images attached to the message the user is writing: which files can be attached, and
// reading them as data URLs, shrinking the oversized ones first. Ported from cclient's
// `chat/attachments.js` and `components/chat/useAttachments.js`. Pure: the chat page passes
// the browser's way of reading and redrawing images (`ImageReader`) and reactive state.
import { IMAGE_TYPES, MAX_IMAGE_BASE64, MAX_IMAGES } from './user-message'

export { IMAGE_TYPES, MAX_IMAGES } from './user-message'

/** The longest edge, in pixels, of an image shrunk to fit `MAX_IMAGE_BASE64`. */
export const MAX_EDGE = 2000

/** What attaching needs to know of a file. */
export interface ImageFile {
  name: string
  type: string
}

/** How the page reads images; tests pass a fake. */
export interface ImageReader<F extends ImageFile = File> {
  /** `file` as a base64 data URL. */
  readDataUrl(file: F): Promise<string>
  /** The image of `file` redrawn as a WebP data URL whose longest edge is at most `maxEdge`. */
  shrink(file: F, maxEdge: number): Promise<string>
}

/** One attached image: its name and its base64 data URL. */
export interface AttachedImage {
  id: number
  name: string
  url: string
}

/** The attached images and why the last files that couldn't be attached weren't. */
export interface AttachmentsState {
  images: AttachedImage[]
  errors: string[]
}

/**
 * Splits picked, pasted or dropped `files` into the images to attach and the messages for
 * the rest, `attachedCount` images being attached already.
 */
export function checkImages<F extends ImageFile>(
  files: Iterable<F>,
  attachedCount: number
): { accepted: F[]; errors: string[] } {
  const accepted: F[] = []
  const errors: string[] = []
  for (const file of files) {
    if (!(IMAGE_TYPES as readonly string[]).includes(file.type)) {
      errors.push(
        `"${file.name}" is not a supported image type. Attach PNG, JPEG, GIF or WebP images.`
      )
    } else if (attachedCount + accepted.length >= MAX_IMAGES) {
      errors.push(`You can attach up to ${MAX_IMAGES} images per message.`)
      break
    } else accepted.push(file)
  }
  return { accepted, errors }
}

const base64Length = (dataUrl: string) => dataUrl.length - dataUrl.indexOf(',') - 1

/**
 * `file` as a data URL that fits `MAX_IMAGE_BASE64`: as it is when it fits, else shrunk
 * to a WebP of at most `MAX_EDGE` pixels. A GIF is never shrunk: it would lose its
 * animation. Throws a message naming the file when it can't be read or doesn't fit.
 */
async function readImage<F extends ImageFile>(
  file: F,
  name: string,
  reader: ImageReader<F>
): Promise<string> {
  const unreadable = () => new Error(`"${name}" could not be read as an image.`)
  const tooLarge = new Error(`"${name}" is too large to attach, even after compression.`)
  const url = await reader.readDataUrl(file).catch(() => {
    throw unreadable()
  })
  if (base64Length(url) <= MAX_IMAGE_BASE64) return url
  if (file.type === 'image/gif') throw tooLarge
  const smaller = await reader.shrink(file, MAX_EDGE).catch(() => {
    throw unreadable()
  })
  if (base64Length(smaller) > MAX_IMAGE_BASE64) throw tooLarge
  return smaller
}

let nextId = 0

/**
 * The images attached to the next message, read with `reader` and kept in `state`: pass a
 * reactive object to let the page react to them.
 */
export function createAttachments<F extends ImageFile>(
  reader: ImageReader<F>,
  state: AttachmentsState = { images: [], errors: [] }
) {
  return {
    get images(): AttachedImage[] {
      return state.images
    },
    get errors(): string[] {
      return state.errors
    },

    /** Attaches the images of `files`; the errors then say why the others weren't. */
    async add(files: Iterable<F>): Promise<void> {
      const { accepted, errors } = checkImages(files, state.images.length)
      state.errors = errors
      for (const file of accepted) {
        const name = file.name || 'Pasted image'
        try {
          state.images.push({ id: ++nextId, name, url: await readImage(file, name, reader) })
        } catch (error) {
          state.errors.push((error as Error).message)
        }
      }
    },

    /** Removes the image whose id is `id`. */
    remove(id: number): void {
      state.images = state.images.filter((image) => image.id !== id)
    },

    /** The data URLs of the attached images, which are then cleared with the errors. */
    take(): string[] {
      const urls = state.images.map((image) => image.url)
      state.images = []
      state.errors = []
      return urls
    }
  }
}
