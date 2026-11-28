import { describe, expect, it, vi } from 'vitest'
import type { CanUseTool } from '@anthropic-ai/claude-agent-sdk'
import type { RemoteServer } from './remote-servers'
import { remoteMcpServers, remoteToolOf, withRemoteTools } from './remote-tools'

const server = (name: string, extra: Partial<RemoteServer> = {}): RemoteServer => ({
  name,
  origin: `https://${name}.example.com`,
  readOnlyTools: [],
  headerNames: [],
  ...extra
})

const options = { signal: new AbortController().signal, toolUseID: 'tool-1' } as Parameters<CanUseTool>[2]

describe('the SDK config of the remote servers', () => {
  it('is one HTTP server per saved server, with its headers', () => {
    expect(
      remoteMcpServers([
        { server: server('linear'), url: 'https://linear.example.com/mcp', headers: { 'x-key': 'k1' } },
        { server: server('notion'), url: 'https://notion.example.com/mcp', headers: {} }
      ])
    ).toEqual({
      linear: { type: 'http', url: 'https://linear.example.com/mcp', headers: { 'x-key': 'k1' } },
      notion: { type: 'http', url: 'https://notion.example.com/mcp' }
    })
  })
})

describe('a remote tool\'s name', () => {
  it('names its server and its tool', () => {
    expect(remoteToolOf('mcp__linear__list_issues')).toEqual({ server: 'linear', tool: 'list_issues' })
    expect(remoteToolOf('mcp__my-tools__a__b')).toEqual({ server: 'my-tools', tool: 'a__b' })
  })

  it('is no remote tool with a server name in upper case, which no saved server can have', () => {
    expect(remoteToolOf('mcp__Linear__list_issues')).toBeUndefined()
  })

  it('is not the app server\'s, nor a built-in tool', () => {
    expect(remoteToolOf('mcp__app__tasks__add')).toBeUndefined()
    expect(remoteToolOf('Bash')).toBeUndefined()
    expect(remoteToolOf('mcp__linear__')).toBeUndefined()
  })
})

describe('the permission of a turn with remote servers', () => {
  const setup = (servers: RemoteServer[]) => {
    const ask = vi.fn<CanUseTool>(async () => ({ behavior: 'deny', message: 'asked' }))
    const fallback = vi.fn<CanUseTool>(async () => ({ behavior: 'deny', message: 'fallback' }))
    return { ask, fallback, canUseTool: withRemoteTools(servers, ask, fallback) }
  }

  it('allows a tool the user put on its server\'s read-only list', async () => {
    const { ask, canUseTool } = setup([server('linear', { readOnlyTools: ['list_issues'] })])
    expect(await canUseTool('mcp__linear__list_issues', { q: 1 }, options)).toEqual({
      behavior: 'allow',
      updatedInput: { q: 1 }
    })
    expect(ask).not.toHaveBeenCalled()
  })

  it('asks the user about any other tool of a saved server, naming the tool and the server', async () => {
    const { ask, canUseTool } = setup([server('linear', { readOnlyTools: ['list_issues'] })])
    await canUseTool('mcp__linear__create_issue', { title: 'x' }, options)
    expect(ask).toHaveBeenCalledWith('mcp__linear__create_issue', { title: 'x' }, {
      ...options,
      title: 'Claude wants to use create_issue (linear)'
    })
  })

  it('asks about a tool whose name only looks like a listed one', async () => {
    const { ask, canUseTool } = setup([server('linear', { readOnlyTools: ['list_issues'] })])
    await canUseTool('mcp__linear__list_issues__x', {}, options)
    await canUseTool('mcp__linear-x__list_issues', {}, options)
    expect(ask).toHaveBeenCalledTimes(1)
  })

  it('does not let one server\'s list allow another server\'s tool', async () => {
    const { ask, canUseTool } = setup([
      server('linear', { readOnlyTools: ['list_issues'] }),
      server('other')
    ])
    await canUseTool('mcp__other__list_issues', {}, options)
    expect(ask).toHaveBeenCalledOnce()
  })

  it('denies a tool of a server that is not saved', async () => {
    const { ask, fallback, canUseTool } = setup([server('linear')])
    expect(await canUseTool('mcp__gone__x', {}, options)).toMatchObject({ behavior: 'deny' })
    expect(ask).not.toHaveBeenCalled()
    expect(fallback).not.toHaveBeenCalled()
  })

  it('leaves the app\'s tools and every other tool to the fallback', async () => {
    const { ask, fallback, canUseTool } = setup([server('linear')])
    await canUseTool('mcp__app__tasks__add', {}, options)
    await canUseTool('Bash', {}, options)
    expect(fallback).toHaveBeenCalledTimes(2)
    expect(ask).not.toHaveBeenCalled()
  })
})
