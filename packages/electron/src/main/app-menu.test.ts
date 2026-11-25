import { describe, expect, it, vi } from 'vitest'
import type { MenuItemConstructorOptions } from 'electron'
import { buildApplicationMenu, type ApplicationMenuInput } from './app-menu'

const input = (overrides: Partial<ApplicationMenuInput> = {}): ApplicationMenuInput => ({
  platform: 'darwin',
  appName: 'Notes',
  isDev: false,
  openSettings: vi.fn(),
  ...overrides
})

type Item = MenuItemConstructorOptions

const submenu = (item: Item | undefined): Item[] => (item?.submenu as Item[] | undefined) ?? []
const find = (items: Item[], label: string): Item | undefined =>
  items.find((item) => item.label === label)
const flat = (items: Item[]): Item[] => items.flatMap((item) => [item, ...flat(submenu(item))])

describe('buildApplicationMenu on macOS', () => {
  it('starts with the app menu: About, Settings…, Services, hide items and Quit', () => {
    const [appMenu] = buildApplicationMenu(input())
    expect(appMenu.label).toBe('Notes')
    expect(submenu(appMenu).map((item) => item.role ?? item.label ?? item.type)).toEqual([
      'about',
      'separator',
      'Settings…',
      'separator',
      'services',
      'separator',
      'hide',
      'hideOthers',
      'unhide',
      'separator',
      'quit'
    ])
  })

  it('opens Settings with Cmd+,', () => {
    const openSettings = vi.fn()
    const settings = find(submenu(buildApplicationMenu(input({ openSettings }))[0]), 'Settings…')
    expect(settings?.accelerator).toBe('CmdOrCtrl+,')
    ;(settings?.click as () => void)()
    expect(openSettings).toHaveBeenCalledOnce()
  })

  it('has the standard Edit and Window menus, so copy, paste and minimize keep working', () => {
    const roles = buildApplicationMenu(input()).map((item) => item.role ?? item.label)
    expect(roles).toEqual(['Notes', 'fileMenu', 'editMenu', 'View', 'windowMenu'])
  })
})

describe('buildApplicationMenu on Windows and Linux', () => {
  it('puts Settings and Quit in the File menu, with no app menu', () => {
    const menu = buildApplicationMenu(input({ platform: 'win32' }))
    expect(menu.map((item) => item.role ?? item.label)).toEqual([
      'File',
      'editMenu',
      'View',
      'windowMenu'
    ])
    const file = submenu(menu[0])
    expect(find(file, 'Settings…')?.accelerator).toBe('CmdOrCtrl+,')
    expect(file.at(-1)?.role).toBe('quit')
  })
})

describe('buildApplicationMenu View menu', () => {
  it('offers full screen, and the reload and developer tools only in dev', () => {
    const roles = (isDev: boolean): unknown[] =>
      submenu(find(buildApplicationMenu(input({ isDev })), 'View')).map(
        (item) => item.role ?? item.type
      )
    expect(roles(false)).toEqual(['togglefullscreen'])
    expect(roles(true)).toEqual([
      'reload',
      'forceReload',
      'toggleDevTools',
      'separator',
      'togglefullscreen'
    ])
  })

  it('never offers zoom: the native window buttons do not follow the page zoom', () => {
    const roles = flat(buildApplicationMenu(input({ isDev: true }))).map((item) => item.role)
    expect(roles).not.toContain('zoomIn')
    expect(roles).not.toContain('zoomOut')
    expect(roles).not.toContain('resetZoom')
  })
})
