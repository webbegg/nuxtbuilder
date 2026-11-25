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
  const copy = (text: string): Promise<void> => navigator.clipboard.writeText(text)

  return {
    error: (title: string, cause?: unknown) => void toast.add(errorToast(title, cause, copy)),
    success: (title: string, description?: string) => void toast.add(successToast(title, description)),
    info: (title: string, description?: string) => void toast.add(infoToast(title, description))
  }
}
