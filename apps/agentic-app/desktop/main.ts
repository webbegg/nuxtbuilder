import { z } from 'zod'
import { defineAction, defineDesktopMain } from '@nuxtbuilder/kit/main'

const NOTE_KEY = 'note'
const MAX_NOTE_LENGTH = 2000

// The app's own main-process code (kit ADR 0013), set as `desktop.main` in nuxt.config: no plugin
// needed. It gets the same context a plugin's main module does, as the contribution "app", so these
// actions reach the assistant as `app__read-note` and `app__write-note`.
export default defineDesktopMain(({ storage, addAction }) => {
  addAction(
    defineAction({
      name: 'read-note',
      title: 'Read the note',
      description: 'The user\'s one short note for this app, as { text }; text is empty when there is none.',
      input: z.object({}),
      readOnly: true,
      run: async () => {
        const text = await storage.get(NOTE_KEY)
        return { text: typeof text === 'string' ? text : '' }
      }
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
        return { saved: true }
      }
    })
  )
})
