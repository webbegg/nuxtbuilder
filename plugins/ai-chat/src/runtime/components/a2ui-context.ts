// What an A2UI surface shares with its nodes (ADR 0012): its components, its data model, which
// the inputs write to, and how a button sends its action.
import type { InjectionKey, Ref } from 'vue'
import type { DataModel, Surface } from '../../a2ui'

export interface A2uiContext {
  surface: Surface
  /** The surface's data model: the inputs write to it, a button's action reads from it. */
  model: Ref<DataModel>
  /** The fields the user changed, by `id@scope`: their checks show from then on. */
  touched: Set<string>
  /** Sends a button's action as the user's message; unset while it may not. */
  send: () => ((prompt: string) => Promise<void>) | undefined
}

export const A2UI_CONTEXT: InjectionKey<A2uiContext> = Symbol('a2ui')
