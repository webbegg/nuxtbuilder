import { existsSync, mkdtempSync } from 'node:fs'
import * as fs from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import {
  defineAction,
  type DesktopMainContext,
  type DesktopMainRegister
} from '@nuxtbuilder/kit/main'
import { registerPluginContributions } from './plugin-contributions'
import { createPluginStorage } from './plugin-storage'
import { createPluginDataDirectories } from './plugin-data-directory'

// The app's own main code (`desktop.main`, kit ADR 0013) is the contribution "app": the host treats
// it as a plugin, so its actions reach the assistant and its storage and data are its own.
const anyInput = {
  shape: {},
  safeParse: (value: unknown) => ({ success: true as const, data: value })
}

it('runs the app\'s own main code as the plugin "app": its actions, channels, storage and data', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'app-contribution-'))
  const storage = createPluginStorage({ directory: join(dir, 'plugin-storage'), fs })
  const data = createPluginDataDirectories({ directory: join(dir, 'plugin-data') })
  const handled: string[] = []
  const contexts = new Map<string, DesktopMainContext>()
  const module =
    (id: string, register: DesktopMainRegister = () => {}) =>
    async () => ({
      default: async (ctx: DesktopMainContext) => {
        contexts.set(id, ctx)
        await register(ctx)
      }
    })
  const app: DesktopMainRegister = ({ handle, storage: own, addAction }) => {
    handle('plugin:app:ping', () => 'pong')
    addAction(
      defineAction({
        name: 'read-note',
        description: 'The note.',
        input: anyInput,
        readOnly: true,
        run: async () => ({ text: (await own.get('note')) ?? '' })
      })
    )
    addAction(
      defineAction({
        name: 'write-note',
        description: 'Writes the note.',
        input: anyInput,
        run: async (input) => {
          await own.set('note', (input as { text: string }).text)
          return { saved: true }
        }
      })
    )
  }

  await registerPluginContributions({
    contributions: [
      { id: 'ai-chat', channels: [], load: module('ai-chat') },
      {
        id: 'tasks',
        channels: [],
        load: module('tasks', (ctx) => ctx.storage.set('note', "the tasks plugin's"))
      },
      { id: 'app', channels: ['plugin:app:ping'], load: module('app', app) }
    ],
    ipcMain: { handle: (channel: string) => void handled.push(channel) },
    guard: () => {},
    servicesFor: (id) => ({
      storage: storage.forPlugin(id),
      dataDirectory: () => data.forPlugin(id)
    }),
    assistant: {
      pluginId: 'ai-chat',
      pages: [],
      settingsSections: [],
      open: vi.fn(() => true),
      commands: () => [],
      runCommand: vi.fn(async () => {})
    }
  })

  expect(contexts.get('app')!.assistant).toBeUndefined()
  const assistant = contexts.get('ai-chat')!.assistant!
  expect(
    assistant.actions().map(({ id, pluginId, readOnly }) => ({ id, pluginId, readOnly }))
  ).toEqual([
    { id: 'app__read-note', pluginId: 'app', readOnly: true },
    { id: 'app__write-note', pluginId: 'app', readOnly: false }
  ])
  expect(await assistant.runAction('app__write-note', { text: 'Call Ana on Monday' })).toEqual({
    saved: true
  })
  expect(await assistant.runAction('app__read-note', {})).toEqual({ text: 'Call Ana on Monday' })
  expect(await contexts.get('tasks')!.storage.get('note')).toBe("the tasks plugin's")
  expect(handled).toContain('plugin:app:ping')
  expect(contexts.get('app')!.dataDirectory).toBe(join(dir, 'plugin-data', 'app'))
  expect(existsSync(join(dir, 'plugin-data', 'app'))).toBe(true)
})
