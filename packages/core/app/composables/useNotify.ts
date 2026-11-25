import { errorToast, infoToast, successToast } from '../utils/notify'

/**
 * Toasts that look the same everywhere:
 *
 * - `error(title, cause?)`: what failed, why (without Electron's IPC wrapper), and a Copy error
 *   action;
 * - `success(title, description?)` and `info(title, description?)`.
 */
export function useNotify() {
  const toast = useToast()
  // Says whether it worked: the user pastes the error elsewhere and must know if it is there.
  const copy = async (text: string): Promise<void> => {
    try {
      await navigator.clipboard.writeText(text)
      toast.add(successToast('Error copied'))
    } catch {
      toast.add(errorToast('Could not copy the error', undefined, copy))
    }
  }

  return {
    error: (title: string, cause?: unknown) => void toast.add(errorToast(title, cause, copy)),
    success: (title: string, description?: string) => void toast.add(successToast(title, description)),
    info: (title: string, description?: string) => void toast.add(infoToast(title, description))
  }
}
