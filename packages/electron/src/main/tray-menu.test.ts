import { describe, expect, it, vi } from 'vitest'
import { buildTrayMenu, type TrayMenuGroup, type TrayMenuItem } from './tray-menu'

const labels = (menu: TrayMenuItem[]): string[] =>
  menu.map((item) => (item.type === 'normal' ? item.label : '---'))

const item = (label: string): TrayMenuGroup['items'][number] => ({
  type: 'normal',
  label,
  click: vi.fn()
})

describe('buildTrayMenu', () => {
  it('starts with the host items, wired to the host actions', () => {
    const open = vi.fn()
    const quit = vi.fn()
    const menu = buildTrayMenu({ open, quit })
    expect(labels(menu)).toEqual(['Open', 'Quit'])
    for (const entry of menu) if (entry.type === 'normal') entry.click()
    expect(open).toHaveBeenCalledOnce()
    expect(quit).toHaveBeenCalledOnce()
  })

  it('adds each group after the host items, behind a separator, in order', () => {
    const menu = buildTrayMenu({ open: vi.fn(), quit: vi.fn() }, [
      { id: 'google-calendar', items: [item('Next: Standup'), item('Sign out')] },
      { id: 'hello', items: [item('Say hi')] }
    ])
    expect(labels(menu)).toEqual([
      'Open',
      'Quit',
      '---',
      'Next: Standup',
      'Sign out',
      '---',
      'Say hi'
    ])
  })

  it('leaves out an empty group, separator included', () => {
    const menu = buildTrayMenu({ open: vi.fn(), quit: vi.fn() }, [
      { id: 'empty', items: [] },
      { id: 'hello', items: [item('Say hi')] }
    ])
    expect(labels(menu)).toEqual(['Open', 'Quit', '---', 'Say hi'])
  })
})
