import { describe, expect, it } from 'vitest'
import { createTrayParts, defineDesktopMain, type DesktopTray } from './main'
import { fakeDesktopMainContext } from './testing'

/** Registers a plugin that splits its tray group into two parts, and returns them. */
async function twoParts() {
  const ctx = fakeDesktopMainContext()
  let first!: DesktopTray
  let second!: DesktopTray
  await defineDesktopMain(({ tray }) => {
    const parts = createTrayParts(tray)
    first = parts.part()
    second = parts.part()
  })(ctx)
  const labels = (): string[] => ctx.trayItems.map((item) => item.label)
  return { first, second, labels }
}

const item = (label: string) => ({ label, click: () => {} })

describe('createTrayParts', () => {
  it('shows every part in the order the parts were created, whatever order they are set in', async () => {
    const { first, second, labels } = await twoParts()

    second.set([item('Next: Planning')])
    expect(labels()).toEqual(['Next: Planning'])

    first.set([item('Sign in…'), item('Help')])
    expect(labels()).toEqual(['Sign in…', 'Help', 'Next: Planning'])
  })

  it('keeps the order when one part updates', async () => {
    const { first, second, labels } = await twoParts()
    first.set([item('Sign in…')])
    second.set([item('Next: Planning')])

    first.set([item('Restart sign-in…')])

    expect(labels()).toEqual(['Restart sign-in…', 'Next: Planning'])
  })

  it('leaves the other parts in place when one part is cleared', async () => {
    const { first, second, labels } = await twoParts()
    first.set([item('Sign in…')])
    second.set([item('Next: Planning')])

    first.clear()

    expect(labels()).toEqual(['Next: Planning'])
  })

  it('clears the group when no part has items', async () => {
    const cleared: string[] = []
    const ctx = fakeDesktopMainContext()
    const tray: DesktopTray = {
      set: (items) => ctx.tray.set(items),
      setTitle: (title) => ctx.tray.setTitle(title),
      clear: () => {
        cleared.push('clear')
        ctx.tray.clear()
      }
    }
    const parts = createTrayParts(tray)
    const first = parts.part()
    const second = parts.part()
    first.set([item('Sign in…')])
    second.set([])

    first.clear()

    expect(ctx.trayItems).toEqual([])
    expect(cleared).toEqual(['clear'])
  })

  it("sets the plugin's one tray title from any part", async () => {
    const ctx = fakeDesktopMainContext()
    const parts = createTrayParts(ctx.tray)
    parts.part().setTitle('Focus 25m')
    expect(ctx.trayTitle).toBe('Focus 25m')
    parts.part().setTitle('')
    expect(ctx.trayTitle).toBe('')
  })

  it('keeps its own copy of the items a part was given', async () => {
    const { first, labels } = await twoParts()
    const items = [item('Sign in…')]
    first.set(items)

    items.push(item('Later'))

    expect(labels()).toEqual(['Sign in…'])
  })
})
