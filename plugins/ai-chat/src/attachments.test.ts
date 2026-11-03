// `checkImages` is ported from cclient's `src/renderer/src/chat/attachments.test.js`; the
// rest covers what its `useAttachments.js` did: reading, shrinking and keeping the images.
import { describe, expect, it, vi } from 'vitest'
import {
  checkImages,
  createAttachments,
  MAX_EDGE,
  type AttachedImage,
  type ImageReader
} from './attachments'

interface FakeFile {
  name: string
  type: string
  /** The base64 length of the file's data URL. */
  size: number
}

const file = (name: string, type: string, size = 1000): FakeFile => ({ name, type, size })

const FIVE_MB = 5 * 1024 * 1024

/** `size` characters of base64 as a data URL of `type`. */
const dataUrl = (type: string, size: number) => `data:${type};base64,${'A'.repeat(size)}`

/**
 * A fake reader: a file reads as a data URL of its own size; shrinking gives a WebP of
 * `shrunkSize`, or fails with `shrinkError`.
 */
function fakeReader({ shrunkSize = 1000, shrinkError = undefined as Error | undefined } = {}) {
  const reader: ImageReader<FakeFile> = {
    readDataUrl: vi.fn(async (f: FakeFile) => dataUrl(f.type, f.size)),
    shrink: vi.fn(async () => {
      if (shrinkError) throw shrinkError
      return dataUrl('image/webp', shrunkSize)
    })
  }
  return reader
}

describe('checkImages', () => {
  it('accepts PNG, JPEG, GIF and WebP images', () => {
    const files = ['png', 'jpeg', 'gif', 'webp'].map((ext) => file(`a.${ext}`, `image/${ext}`))
    expect(checkImages(files, 0)).toEqual({ accepted: files, errors: [] })
  })

  it('rejects other file types with a message', () => {
    expect(
      checkImages([file('notes.pdf', 'application/pdf'), file('icon.svg', 'image/svg+xml')], 0)
    ).toEqual({
      accepted: [],
      errors: [
        '"notes.pdf" is not a supported image type. Attach PNG, JPEG, GIF or WebP images.',
        '"icon.svg" is not a supported image type. Attach PNG, JPEG, GIF or WebP images.'
      ]
    })
  })

  it('stops at 20 images per message, counting the ones already attached', () => {
    const files = [file('a.png', 'image/png'), file('b.png', 'image/png')]
    expect(checkImages(files, 19)).toEqual({
      accepted: [files[0]],
      errors: ['You can attach up to 20 images per message.']
    })
  })
})

describe('attachments', () => {
  const urls = (images: AttachedImage[]) => images.map(({ name, url }) => ({ name, url }))

  it('attaches images as data URLs, in order, with their names', async () => {
    const attachments = createAttachments(fakeReader())

    await attachments.add([file('a.png', 'image/png', 8), file('b.jpg', 'image/jpeg', 12)])

    expect(urls(attachments.images)).toEqual([
      { name: 'a.png', url: dataUrl('image/png', 8) },
      { name: 'b.jpg', url: dataUrl('image/jpeg', 12) }
    ])
    expect(attachments.errors).toEqual([])
  })

  it('names a pasted image that has no name', async () => {
    const attachments = createAttachments(fakeReader())

    await attachments.add([file('', 'image/png')])

    expect(attachments.images.map((image) => image.name)).toEqual(['Pasted image'])
  })

  it('keeps an image of exactly 5 MB of base64 as it is', async () => {
    const reader = fakeReader()
    const attachments = createAttachments(reader)

    await attachments.add([file('edge.png', 'image/png', FIVE_MB)])

    expect(urls(attachments.images)).toEqual([{ name: 'edge.png', url: dataUrl('image/png', FIVE_MB) }])
    expect(reader.shrink).not.toHaveBeenCalled()
  })

  it(`shrinks an image over 5 MB of base64 to a WebP at most ${MAX_EDGE} px long`, async () => {
    const reader = fakeReader({ shrunkSize: 4000 })
    const attachments = createAttachments(reader)
    const big = file('photo.jpg', 'image/jpeg', FIVE_MB + 4)

    await attachments.add([big])

    expect(reader.shrink).toHaveBeenCalledWith(big, 2000)
    expect(urls(attachments.images)).toEqual([
      { name: 'photo.jpg', url: dataUrl('image/webp', 4000) }
    ])
    expect(attachments.errors).toEqual([])
  })

  it('refuses an image still over 5 MB once shrunk', async () => {
    const attachments = createAttachments(fakeReader({ shrunkSize: FIVE_MB + 4 }))

    await attachments.add([file('huge.png', 'image/png', FIVE_MB + 4)])

    expect(attachments.images).toEqual([])
    expect(attachments.errors).toEqual([
      '"huge.png" is too large to attach, even after compression.'
    ])
  })

  it('refuses a GIF over 5 MB, which would lose its animation if shrunk', async () => {
    const reader = fakeReader()
    const attachments = createAttachments(reader)

    await attachments.add([file('cat.gif', 'image/gif', FIVE_MB + 4)])

    expect(reader.shrink).not.toHaveBeenCalled()
    expect(attachments.errors).toEqual([
      '"cat.gif" is too large to attach, even after compression.'
    ])
  })

  it('says which file could not be read, keeping the others', async () => {
    const reader = fakeReader()
    vi.mocked(reader.readDataUrl).mockImplementation(async (f) => {
      if (f.name === 'broken.png') throw new Error('NotReadableError')
      return dataUrl(f.type, f.size)
    })
    const attachments = createAttachments(reader)

    await attachments.add([file('broken.png', 'image/png'), file('ok.png', 'image/png', 4)])

    expect(urls(attachments.images)).toEqual([{ name: 'ok.png', url: dataUrl('image/png', 4) }])
    expect(attachments.errors).toEqual(['"broken.png" could not be read as an image.'])
  })

  it('says which oversized image could not be decoded to shrink it', async () => {
    const attachments = createAttachments(fakeReader({ shrinkError: new Error('InvalidStateError') }))

    await attachments.add([file('corrupt.png', 'image/png', FIVE_MB + 4)])

    expect(attachments.images).toEqual([])
    expect(attachments.errors).toEqual(['"corrupt.png" could not be read as an image.'])
  })

  it('lists files that are not images, attaching the rest', async () => {
    const attachments = createAttachments(fakeReader())

    await attachments.add([file('notes.pdf', 'application/pdf'), file('a.png', 'image/png', 4)])

    expect(attachments.images.map((image) => image.name)).toEqual(['a.png'])
    expect(attachments.errors).toEqual([
      '"notes.pdf" is not a supported image type. Attach PNG, JPEG, GIF or WebP images.'
    ])
  })

  it('stops at 20 images, counting those attached before', async () => {
    const attachments = createAttachments(fakeReader())
    await attachments.add(Array.from({ length: 19 }, (_, i) => file(`${i}.png`, 'image/png', 4)))

    await attachments.add([file('20.png', 'image/png', 4), file('21.png', 'image/png', 4)])

    expect(attachments.images).toHaveLength(20)
    expect(attachments.errors).toEqual(['You can attach up to 20 images per message.'])
  })

  it('clears the previous errors on the next attach', async () => {
    const attachments = createAttachments(fakeReader())
    await attachments.add([file('notes.pdf', 'application/pdf')])

    await attachments.add([file('a.png', 'image/png', 4)])

    expect(attachments.errors).toEqual([])
  })

  it('removes one image by its id', async () => {
    const attachments = createAttachments(fakeReader())
    await attachments.add([file('a.png', 'image/png', 4), file('b.png', 'image/png', 4)])
    const [first, second] = attachments.images

    attachments.remove(first!.id)

    expect(attachments.images).toEqual([second])
  })

  it('takes the images to send, leaving none attached and no errors', async () => {
    const attachments = createAttachments(fakeReader())
    await attachments.add([file('a.png', 'image/png', 4), file('notes.pdf', 'application/pdf')])

    expect(attachments.take()).toEqual([dataUrl('image/png', 4)])

    expect(attachments.images).toEqual([])
    expect(attachments.errors).toEqual([])
  })

  it('keeps its images and errors in the state it is given', async () => {
    const state = { images: [] as AttachedImage[], errors: [] as string[] }
    const attachments = createAttachments(fakeReader(), state)

    await attachments.add([file('a.png', 'image/png', 4), file('notes.pdf', 'application/pdf')])

    expect(state.images.map((image) => image.name)).toEqual(['a.png'])
    expect(state.errors).toHaveLength(1)
  })
})
