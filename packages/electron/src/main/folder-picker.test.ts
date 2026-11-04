import { describe, expect, it, vi, type Mock } from 'vitest'
import { createFolderPicker, type OpenDialog } from './folder-picker'

const answering = (result: Awaited<ReturnType<OpenDialog>>): Mock<OpenDialog> =>
  vi.fn<OpenDialog>(async () => result)

describe('createFolderPicker', () => {
  it('resolves with the folder the user chose', async () => {
    const pickFolder = createFolderPicker({
      showOpenDialog: answering({ canceled: false, filePaths: ['/Users/me/projects/app'] })
    })

    await expect(pickFolder()).resolves.toBe('/Users/me/projects/app')
  })

  it('resolves with nothing when the user cancels', async () => {
    const pickFolder = createFolderPicker({
      showOpenDialog: answering({ canceled: true, filePaths: [] })
    })

    await expect(pickFolder()).resolves.toBeUndefined()
  })

  it('resolves with nothing when the dialog returns no folder', async () => {
    const pickFolder = createFolderPicker({
      showOpenDialog: answering({ canceled: false, filePaths: [] })
    })

    await expect(pickFolder()).resolves.toBeUndefined()
  })

  it('asks for one folder, which the user may create, with the title and start folder given', async () => {
    const showOpenDialog = answering({ canceled: true, filePaths: [] })

    await createFolderPicker({ showOpenDialog })({
      title: 'Link a folder',
      defaultPath: '/Users/me'
    })

    expect(showOpenDialog).toHaveBeenCalledWith({
      properties: ['openDirectory', 'createDirectory'],
      title: 'Link a folder',
      defaultPath: '/Users/me'
    })
  })

  it('passes on only the title and start folder, so a plugin cannot ask for files', async () => {
    const showOpenDialog = answering({ canceled: true, filePaths: [] })

    await createFolderPicker({ showOpenDialog })({
      properties: ['openFile', 'multiSelections']
    } as never)

    expect(showOpenDialog).toHaveBeenCalledWith({
      properties: ['openDirectory', 'createDirectory']
    })
  })

  it('rejects a title or start folder that is not a string', async () => {
    const showOpenDialog = answering({ canceled: true, filePaths: [] })
    const pickFolder = createFolderPicker({ showOpenDialog })

    await expect(pickFolder({ title: 1 } as never)).rejects.toThrow(
      'pickFolder: `title` must be a string.'
    )
    await expect(pickFolder({ defaultPath: {} } as never)).rejects.toThrow(
      'pickFolder: `defaultPath` must be a string.'
    )
    expect(showOpenDialog).not.toHaveBeenCalled()
  })
})
