// Says why a turn failed. The agent tags a refused API request with its kind (a bad key, a
// rate limit...) on a synthetic assistant message, and reports each retry it makes; the
// error the chat shows starts with the reason those give, followed by the agent's own text.
// Pure: no Node, Nuxt or Electron imports.
import type { SDKAssistantMessageError } from '@anthropic-ai/claude-agent-sdk'

/** The parts of an SDK message the explainer reads. */
interface ObservedMessage {
  type: string
  subtype?: string
  parent_tool_use_id?: string | null
  error?: unknown
  error_status?: unknown
}

type FailureKind = SDKAssistantMessageError | 'network'

const REASONS: Partial<Record<FailureKind, string>> = {
  authentication_failed: 'Anthropic refused the API key. Check it in Settings → General.',
  billing_error:
    'The Anthropic account of this API key has no credit left. Check its billing in the Anthropic Console.',
  rate_limit: "Anthropic's rate limit was reached. Wait a moment, then try again.",
  overloaded: "Anthropic's API is overloaded. Try again in a moment.",
  model_not_found: 'The picked model is not available to this API key. Pick another one.',
  server_error: "Anthropic's API failed. Try again in a moment.",
  network: "Could not reach Anthropic's API. Check the internet connection, then try again."
}

/** How a turn signs in: the user's API key, or their Claude Code login when no key is set. */
export type SignIn = 'api-key' | 'claude-code'

/** The reasons that differ for a turn on the Claude Code login. */
const CLAUDE_CODE_REASONS: Partial<Record<FailureKind, string>> = {
  authentication_failed:
    "Claude Code's login was refused. Sign in with `claude` in a terminal, or add an API key in Settings → General.",
  billing_error:
    'Your Claude account has no usage left. Check it on claude.ai, or add an API key in Settings → General.',
  model_not_found: 'The picked model is not available to your Claude account. Pick another one.'
}

/** Error texts of a request that never reached the API. */
const NETWORK_FAILURE =
  /connection error|fetch failed|network|ECONNREFUSED|ECONNRESET|ENOTFOUND|ETIMEDOUT|EAI_AGAIN/i

export interface TurnErrorExplainer {
  /** Notes what an SDK message of the turn tells about a failure. */
  observe(message: ObservedMessage): void
  /** The error to show for the agent's error `text`: the reason first, when one is known. */
  explain(text: string): string
}

/** An explainer for one turn signed in with `signIn`: `observe` each of its SDK messages, in order. */
export function createTurnErrorExplainer(signIn: SignIn = 'api-key'): TurnErrorExplainer {
  const reasons = signIn === 'claude-code' ? { ...REASONS, ...CLAUDE_CODE_REASONS } : REASONS
  /** The kind the agent gave the failed request. */
  let tagged: FailureKind | undefined
  /** The kind of the last request the agent retried; `network` when it got no answer. */
  let retried: FailureKind | undefined

  return {
    observe(message) {
      if (message.parent_tool_use_id) return
      if (message.type === 'assistant' && typeof message.error === 'string') {
        tagged = message.error as FailureKind
      } else if (message.type === 'system' && message.subtype === 'api_retry') {
        retried =
          message.error_status === null ? 'network' : (message.error as FailureKind | undefined)
      }
    },
    explain(text) {
      const reason =
        [tagged, retried].map((kind) => kind && reasons[kind]).find(Boolean) ??
        (NETWORK_FAILURE.test(text) ? reasons.network : undefined)
      return reason ? `${reason} (${text})` : text
    }
  }
}
