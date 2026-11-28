import { describe, expect, it } from 'vitest'
import {
  MAX_REMOTE_SERVERS,
  REMOTE_SERVER_CHANNELS,
  headersFromText,
  readOnlyToolsFromText,
  remoteServerSaveProblem,
  remoteServersFrom,
  savedRemoteServers,
  type RemoteServer
} from './remote-servers'

const save = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  name: 'composio',
  url: 'https://mcp.composio.dev/abc',
  readOnlyTools: [],
  ...extra
})

const server = (name: string, extra: Partial<RemoteServer> = {}): RemoteServer => ({
  name,
  origin: `https://${name}.example.com`,
  readOnlyTools: [],
  headerNames: [],
  ...extra
})

describe('the remote server channels', () => {
  it('are the plugin\'s own', () => {
    for (const channel of Object.values(REMOTE_SERVER_CHANNELS)) {
      expect(channel).toMatch(/^plugin:ai-chat:[a-z][a-zA-Z0-9-]*$/)
    }
  })
})

describe('a remote server to save', () => {
  it('is accepted with a name, an HTTPS URL and a read-only list', () => {
    expect(remoteServerSaveProblem(save())).toBeUndefined()
    expect(remoteServerSaveProblem(save({ readOnlyTools: ['LINEAR_LIST_ISSUES'] }))).toBeUndefined()
    expect(remoteServerSaveProblem(save({ headers: { 'x-api-key': 'ak_123 456' } }))).toBeUndefined()
  })

  it('may leave the URL out, to keep the saved one', () => {
    expect(remoteServerSaveProblem({ name: 'composio', readOnlyTools: [] })).toBeUndefined()
    expect(remoteServerSaveProblem({ name: 'composio', url: 7, readOnlyTools: [] })).toMatch(/URL/)
  })

  it('never repeats the URL, which may hold a secret, in a problem', () => {
    const url = `https://mcp.example.com/session-secret-${'x'.repeat(2048)}`
    expect(remoteServerSaveProblem(save({ url }))).not.toContain('session-secret')
    expect(remoteServerSaveProblem(save({ url: 'ftp://h/session-secret' }))).not.toContain('session-secret')
  })

  it('must be an object', () => {
    expect(remoteServerSaveProblem(null)).toBeDefined()
    expect(remoteServerSaveProblem('composio')).toBeDefined()
  })

  it('needs a name in lower case, which may not be the app server\'s', () => {
    expect(remoteServerSaveProblem(save({ name: '' }))).toMatch(/name/)
    expect(remoteServerSaveProblem(save({ name: 'Composio' }))).toMatch(/name/)
    expect(remoteServerSaveProblem(save({ name: 'my_server' }))).toMatch(/name/)
    expect(remoteServerSaveProblem(save({ name: 'a'.repeat(33) }))).toMatch(/name/)
    expect(remoteServerSaveProblem(save({ name: 'app' }))).toMatch(/app/)
    expect(remoteServerSaveProblem(save({ name: 'my-tools2' }))).toBeUndefined()
  })

  it('needs an HTTPS URL, or plain HTTP on this computer, with no sign-in inside it', () => {
    expect(remoteServerSaveProblem(save({ url: 'http://example.com/mcp' }))).toMatch(/HTTPS/)
    expect(remoteServerSaveProblem(save({ url: 'file:///etc/passwd' }))).toMatch(/HTTPS/)
    expect(remoteServerSaveProblem(save({ url: 'not a url' }))).toMatch(/URL/)
    expect(remoteServerSaveProblem(save({ url: 'https://me:secret@example.com/' }))).toMatch(/header/)
    expect(remoteServerSaveProblem(save({ url: `https://example.com/${'a'.repeat(2048)}` }))).toMatch(/long/)
    expect(remoteServerSaveProblem(save({ url: 'http://localhost:8080/mcp' }))).toBeUndefined()
    expect(remoteServerSaveProblem(save({ url: 'http://127.0.0.1:8080/mcp' }))).toBeUndefined()
  })

  it('takes only well-formed headers, and never repeats their values', () => {
    expect(remoteServerSaveProblem(save({ headers: ['x'] }))).toMatch(/header/)
    expect(remoteServerSaveProblem(save({ headers: { 'bad name': 'v' } }))).toMatch(/header/)
    expect(remoteServerSaveProblem(save({ headers: { 'x-key': 'line\nbreak-secret' } }))).not.toMatch(/secret/)
    expect(remoteServerSaveProblem(save({ headers: { 'x-key': 'line\nbreak-secret' } }))).toMatch(/header/)
    expect(remoteServerSaveProblem(save({ headers: { 'x-key': 7 } }))).toMatch(/header/)
    const many = Object.fromEntries(Array.from({ length: 11 }, (_, i) => [`x-h${i}`, 'v']))
    expect(remoteServerSaveProblem(save({ headers: many }))).toMatch(/header/)
  })

  it('takes a read-only list of tool names', () => {
    expect(remoteServerSaveProblem(save({ readOnlyTools: 'all' }))).toMatch(/read-only/)
    expect(remoteServerSaveProblem(save({ readOnlyTools: ['has space'] }))).toMatch(/read-only/)
    expect(remoteServerSaveProblem(save({ readOnlyTools: [3] }))).toMatch(/read-only/)
    // The SDK writes a dot in a tool's name as `_`: a name with one would never match.
    expect(remoteServerSaveProblem(save({ readOnlyTools: ['notes.list'] }))).toMatch(/read-only/)
    expect(remoteServerSaveProblem(save({ readOnlyTools: Array(201).fill('t') }))).toMatch(/read-only/)
  })
})

describe('the Settings form of a server', () => {
  it('reads the read-only tools from names split by commas, spaces or lines, once each', () => {
    expect(readOnlyToolsFromText('')).toEqual([])
    expect(readOnlyToolsFromText(' list_issues, get_issue\nlist_issues  search ')).toEqual([
      'list_issues',
      'get_issue',
      'search'
    ])
  })

  it('reads the headers from one "Name: value" per line, keeping colons in the value', () => {
    expect(headersFromText('')).toEqual({})
    expect(headersFromText(' Authorization: Bearer ak_1:2 \n\nx-api-key:abc')).toEqual({
      Authorization: 'Bearer ak_1:2',
      'x-api-key': 'abc'
    })
  })

  it('refuses a header line with no name or no value, without repeating it', () => {
    expect(() => headersFromText('just-a-secret-value')).toThrow(/Name: value/)
    expect(() => headersFromText('just-a-secret-value')).not.toThrow(/secret/)
    expect(() => headersFromText('x-key:   ')).toThrow(/Name: value/)
  })
})

describe('the saved remote servers', () => {
  it('are read back from storage, leaving out anything malformed', () => {
    expect(remoteServersFrom(undefined)).toEqual([])
    expect(remoteServersFrom('x')).toEqual([])
    expect(
      remoteServersFrom([
        server('linear', { readOnlyTools: ['list'], headerNames: ['x-key'] }),
        { name: 'app', origin: 'https://x.example.com', readOnlyTools: [], headerNames: [] },
        { name: 'noorigin', readOnlyTools: [], headerNames: [] },
        { name: 'withurl', url: 'https://x.example.com/mcp', readOnlyTools: [], headerNames: [] },
        { ...server('plain'), origin: 'http://example.com' },
        { ...server('path'), origin: 'https://x.example.com/mcp' },
        server('linear')
      ])
    ).toEqual([server('linear', { readOnlyTools: ['list'], headerNames: ['x-key'] })])
  })

  it('add a new server at the end and replace one with the same name in place', () => {
    const list = [server('a'), server('b')]
    expect(savedRemoteServers(list, server('c')).map((s) => s.name)).toEqual(['a', 'b', 'c'])
    const replaced = savedRemoteServers(list, server('a', { readOnlyTools: ['x'] }))
    expect(replaced).toEqual([server('a', { readOnlyTools: ['x'] }), server('b')])
  })

  it(`keep at most ${MAX_REMOTE_SERVERS}`, () => {
    const full = Array.from({ length: MAX_REMOTE_SERVERS }, (_, i) => server(`s${i}`))
    expect(() => savedRemoteServers(full, server('one-more'))).toThrow(/at most/)
    expect(savedRemoteServers(full, server('s0', { readOnlyTools: ['x'] }))).toHaveLength(MAX_REMOTE_SERVERS)
  })
})
