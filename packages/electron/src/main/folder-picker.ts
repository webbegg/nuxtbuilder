import type { DesktopFolderPickerOptions } from '@nuxtbuilder/kit/main'

/** The dialog options the picker sets: one folder, which the user may create. */
export interface FolderDialogOptions {
  properties: ['openDirectory', 'createDirectory']
  title?: string
  defaultPath?: string
}

/** The part of Electron's `dialog.showOpenDialog` the picker needs, injected so it can be faked. */
export type OpenDialog = (
  options: FolderDialogOptions
) => Promise<{ canceled: boolean; filePaths: string[] }>

export interface FolderPickerOptions {
  showOpenDialog: OpenDialog
}

/**
 * Creates the host's folder picker: the system's folder dialog, resolving with the chosen
 * folder or `undefined` when the user cancels. Only the plugin's `title` and `defaultPath`
 * reach the dialog, so a plugin can only ask for a folder.
 */
export function createFolderPicker({
  showOpenDialog
}: FolderPickerOptions): (options?: DesktopFolderPickerOptions) => Promise<string | undefined> {
  return async (options = {}) => {
    const dialogOptions: FolderDialogOptions = { properties: ['openDirectory', 'createDirectory'] }
    for (const key of ['title', 'defaultPath'] as const) {
      const value: unknown = options[key]
      if (value === undefined) continue
      if (typeof value !== 'string') throw new TypeError(`pickFolder: \`${key}\` must be a string.`)
      dialogOptions[key] = value
    }
    const { canceled, filePaths } = await showOpenDialog(dialogOptions)
    return canceled ? undefined : filePaths[0]
  }
}
