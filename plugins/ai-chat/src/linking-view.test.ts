// What the chat page shows of a linked chat: the folder in the header, the access modes.
import { describe, expect, it } from 'vitest'
import { accessItems, folderName } from './linking'

describe('folderName', () => {
  it.each([
    ['/Users/ada/projects/site', 'site'],
    ['/Users/ada/projects/site/', 'site'],
    ['C:\\Users\\ada\\site', 'site'],
    ['/', '/'],
    ['C:\\', 'C:\\']
  ])('names %s as %s', (folder, name) => {
    expect(folderName(folder)).toBe(name)
  })
})

describe('accessItems', () => {
  it('lists the access modes safest first, saying what each lets Claude do', () => {
    expect(accessItems()).toEqual([
      { value: 'supervised', label: 'Ask before each action', icon: 'i-lucide-shield-check' },
      { value: 'auto-accept-edits', label: 'Accept file edits', icon: 'i-lucide-file-pen' },
      { value: 'full-access', label: 'Full access', icon: 'i-lucide-shield-alert' }
    ])
  })
})
