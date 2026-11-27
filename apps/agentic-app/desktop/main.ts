import { z } from 'zod'
import { defineAction, defineDesktopMain } from '@nuxtbuilder/kit/main'
import { NOTE_CHANNELS } from './channels'

const NOTE_KEY = 'note'
const MAX_NOTE_LENGTH = 2000

// The app's own main-process code (kit ADR 0013), set as `desktop.main` in nuxt.config: no plugin
// needed. It gets the same context a plugin's main module does, as the contribution "app", so these
// actions reach the assistant as `app__read-note` and `app__write-note`. The Home page reads the
// note through a channel, and every write pushes it there, so a note Claude writes shows at once.
export default defineDesktopMain(({ storage, handle, push, addAction }) => {
  const read = async (): Promise<string> => {
    const text = await storage.get(NOTE_KEY)
    return typeof text === 'string' ? text : ''
  }

  handle(NOTE_CHANNELS.read, read)

  addAction(
    defineAction({
      name: 'read-note',
      title: 'Read the note',
      description: 'The user\'s one short note for this app, as { text }; text is empty when there is none.',
      input: z.object({}),
      readOnly: true,
      run: async () => ({ text: await read() })
    })
  )

  addAction(
    defineAction({
      name: 'write-note',
      title: 'Write the note',
      description: 'Replaces the user\'s note with text (an empty text clears it). Returns { saved: true }.',
      input: z.object({
        text: z.string().max(MAX_NOTE_LENGTH).describe('The whole new note, plain text.')
      }),
      run: async ({ text }) => {
        await storage.set(NOTE_KEY, text)
        // Saved by now: a push that fails (no window, say) must not report the write as failed.
        try {
          push(NOTE_CHANNELS.changed, text)
        } catch (error) {
          console.warn('[app] could not push the note:', error)
        }
        return { saved: true }
      }
    })
  )
})
