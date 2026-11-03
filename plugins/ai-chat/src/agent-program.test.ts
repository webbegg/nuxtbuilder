import { accessSync, constants, mkdirSync, mkdtempSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import Module from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk'
import { agentProgramPath, withAgentProgram } from './agent-program'
import type { AgentQuery } from './engine'

const pluginRoot = resolve(fileURLToPath(new URL('..', import.meta.url)))
const installedProgram = `@anthropic-ai/claude-agent-sdk-${process.platform}-${process.arch}/claude${
  process.platform === 'win32' ? '.exe' : ''
}`

// pnpm's bin shims (vitest's included) set NODE_PATH to the store's hoisted packages, where
// every package resolves from anywhere. Resolve as the app does, without it.
const initPaths = (Module as unknown as { _initPaths: () => void })._initPaths
const nodePath = process.env.NODE_PATH
beforeAll(() => {
  delete process.env.NODE_PATH
  initPaths()
})
afterAll(() => {
  if (nodePath !== undefined) process.env.NODE_PATH = nodePath
  initPaths()
})

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function scratch(): string {
  const dir = mkdtempSync(join(tmpdir(), 'ai-chat-program-'))
  dirs.push(dir)
  return dir
}

/** A packaged app's resources folder holding the program the packaging hook shipped. */
function resourcesWithProgram(name: string): string {
  const resources = scratch()
  const folder = join(resources, 'plugins', '@nuxtbuilder', 'plugin-ai-chat')
  mkdirSync(folder, { recursive: true })
  writeFileSync(join(folder, name), '')
  return resources
}

/**
 * An app the way electron-vite leaves it in development: the plugin is linked in the app's
 * node_modules, and the plugin's main code runs from the bundle in `out/main`.
 */
function devBundle(): string {
  const app = scratch()
  mkdirSync(join(app, 'node_modules', '@nuxtbuilder'), { recursive: true })
  symlinkSync(pluginRoot, join(app, 'node_modules', '@nuxtbuilder', 'plugin-ai-chat'), 'dir')
  mkdirSync(join(app, 'out', 'main'), { recursive: true })
  return pathToFileURL(join(app, 'out', 'main', 'index.cjs')).href
}

function expectExecutable(path: string | undefined): void {
  expect(path).toBeDefined()
  expect(statSync(path!).isFile()).toBe(true)
  if (process.platform !== 'win32') accessSync(path!, constants.X_OK)
}

describe('the agent program the plugin starts', () => {
  it('is the copy the packaged app ships unpacked in its resources', () => {
    const resources = resourcesWithProgram('claude')
    expect(agentProgramPath({ resourcesPath: resources, platform: 'darwin' })).toBe(
      join(resources, 'plugins', '@nuxtbuilder', 'plugin-ai-chat', 'claude')
    )
  })

  it('is claude.exe in the resources of a packaged Windows app', () => {
    const resources = resourcesWithProgram('claude.exe')
    expect(agentProgramPath({ resourcesPath: resources, platform: 'win32', arch: 'x64' })).toBe(
      join(resources, 'plugins', '@nuxtbuilder', 'plugin-ai-chat', 'claude.exe')
    )
  })

  it("is the SDK's installed program for this platform outside a packaged app", () => {
    const path = agentProgramPath({ resourcesPath: scratch() })
    expect(path?.split('\\').join('/')).toMatch(new RegExp(`${installedProgram}$`))
    expectExecutable(path)
  })

  it('is found from the bundled main code of an app in development', () => {
    // The SDK, bundled into out/main, looks for its program next to the bundle and fails.
    const path = agentProgramPath({ from: devBundle() })
    expect(path?.split('\\').join('/')).toMatch(new RegExp(`${installedProgram}$`))
    expectExecutable(path)
  })

  it("is left to the SDK's default when no program can be found", () => {
    const nowhere = pathToFileURL(join(scratch(), 'index.cjs')).href
    expect(agentProgramPath({ from: nowhere, resourcesPath: scratch() })).toBeUndefined()
    expect(agentProgramPath({ arch: 'no-such-arch' })).toBeUndefined()
  })
})

describe('withAgentProgram', () => {
  const recorded = () => {
    const calls: Array<Parameters<AgentQuery>[0]> = []
    const query: AgentQuery = (params) => {
      calls.push(params)
      return Object.assign((async function* (): AsyncGenerator<SDKMessage> {})(), {
        supportedModels: async () => []
      })
    }
    return { calls, query }
  }

  it("starts every turn's agent with the program it finds", () => {
    const { calls, query } = recorded()
    const program = vi.fn(() => '/resources/claude')
    withAgentProgram(query, program)({ prompt: 'hi', options: { cwd: '/chat' } })
    expect(calls).toEqual([
      { prompt: 'hi', options: { cwd: '/chat', pathToClaudeCodeExecutable: '/resources/claude' } }
    ])
  })

  it("keeps the SDK's default when no program is found", () => {
    const { calls, query } = recorded()
    withAgentProgram(query, () => undefined)({ prompt: 'hi', options: { cwd: '/chat' } })
    expect(calls).toEqual([{ prompt: 'hi', options: { cwd: '/chat' } }])
  })

  it('keeps a program the options already name', () => {
    const { calls, query } = recorded()
    withAgentProgram(query, () => '/resources/claude')({
      prompt: 'hi',
      options: { pathToClaudeCodeExecutable: '/own/claude' }
    })
    expect(calls[0]!.options.pathToClaudeCodeExecutable).toBe('/own/claude')
  })
})
