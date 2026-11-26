// ai-chat's own actions: showing a page of the app, or Settings, in the main window, so the
// assistant can take the user where it talks about (ADR 0009), and the page's ⌘K commands
// (ADR 0010). Main-process only.
import { z } from 'zod'
import { defineAction, type DesktopAction, type DesktopAssistant } from '@nuxtbuilder/kit/main'
import { CARD_INPUT } from './card'

/** The pages of `assistant` as the model reads them: `/tasks (Tasks), /board (Board)`. */
const pageList = (assistant: DesktopAssistant): string =>
  assistant.pages.map(({ label, path }) => `${path} (${label})`).join(', ')

/**
 * The actions that show a page (`open-page`) or Settings (`open-settings`) through `assistant`.
 * Both are read-only: they change what the user sees, never what the app holds, and a page shows
 * only what the user could open by hand.
 */
export function openActions(assistant: DesktopAssistant): DesktopAction[] {
  const pages = pageList(assistant)
  return [
    defineAction({
      name: 'open-page',
      title: 'Open a page',
      description:
        'Shows a page of the app in the main window, beside this chat. ' +
        (pages === '' ? 'The app lists no pages; use a path you know, such as one the user is on.' : `The app's pages: ${pages}.`),
      input: z.object({
        path: z.string().describe('The page\'s absolute path, such as "/tasks": plain segments, no query.')
      }),
      readOnly: true,
      run: ({ path }) => {
        if (!assistant.open({ kind: 'page', path })) {
          throw new Error(`The app could not show ${JSON.stringify(path)}: use one of its page paths.`)
        }
        return { opened: path }
      }
    }),
    defineAction({
      name: 'open-settings',
      title: 'Open Settings',
      description: `Opens the app's Settings, at a section if given. The sections: ${assistant.settingsSections.join(', ')}.`,
      input: z.object({
        section: z.string().optional().describe('The id of the section to show; the first one when left out.')
      }),
      readOnly: true,
      run: ({ section }) => {
        if (!assistant.open(section === undefined ? { kind: 'settings' } : { kind: 'settings', section })) {
          throw new Error('The app could not show its Settings.')
        }
        return { opened: 'settings' }
      }
    })
  ]
}

/**
 * The action that shows a card in the chat (`show-card`, ADR 0011). The card is its input, which
 * the chat draws; it changes nothing, so it is read-only.
 */
export function cardAction(): DesktopAction {
  return defineAction({
    name: 'show-card',
    title: 'Show a card',
    description:
      'Shows a card in this chat, drawn by the app: a title, then blocks of markdown text, label and value fields, a list of items (each with an optional subtitle, badge and link) and buttons. ' +
      'Use one when structure helps the user more than prose: several items, details of one thing, or a choice to make. Skip it for a short answer. ' +
      'Do not repeat what the card shows in your text; a line around it is enough. ' +
      'A link or a button with "open" goes to an app page (such as "/tasks") or an https page. A button without "open" sends its label as the user\'s next message, so word it as the user would.',
    input: z.object(CARD_INPUT),
    readOnly: true,
    run: () => ({ shown: true })
  })
}

/**
 * The actions that list the commands of the page in the main window (`list-commands`, read-only)
 * and run one as the user would from ⌘K (`run-command`, which the user approves each time: a
 * command can change anything the page can).
 */
export function commandActions(assistant: DesktopAssistant): DesktopAction[] {
  return [
    defineAction({
      name: 'list-commands',
      title: 'List the page\'s commands',
      description:
        'The commands the page in the main window offers now, as in its ⌘K palette: id and label. They change with the page: list them again after opening another one.',
      input: z.object({}),
      readOnly: true,
      run: () => assistant.commands()
    }),
    defineAction({
      name: 'run-command',
      title: 'Run a command of the page',
      description:
        'Runs one of the page\'s commands, as the user would from ⌘K, such as opening a "New task" form. Takes an id from list-commands; returns once it ran. Prefer an app action that does the work when there is one.',
      input: z.object({ id: z.string().describe('The command\'s id, from list-commands.') }),
      run: async ({ id }, { signal }) => {
        await assistant.runCommand(id, { signal })
        return { ran: id }
      }
    })
  ]
}
