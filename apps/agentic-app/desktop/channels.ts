// The channels of the app's own main code (`desktop.main`, kit ADR 0013), shared by
// `desktop/main.ts` and the Home page. Each is `plugin:app:<name>`.
export const NOTE_CHANNELS = {
  /** Invoke: the note's text. */
  read: 'plugin:app:read-note',
  /** Push: the note's new text, after the assistant writes it. */
  changed: 'plugin:app:note-changed'
} as const
