// The models the agent offers, read from the Claude Agent SDK once and kept until the key
// changes. The SDK answers them without signing in, so a missing or refused login only shows
// on a turn (`turn-errors.ts`). Ported from cclient's `listModels` in `src/main/claude.js`.
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import type { SDKUserMessage } from '@anthropic-ai/claude-agent-sdk'
import { errorMessage } from '@nuxtbuilder/kit/shared'
import { agentEnvironment, redact, type AgentQuery } from './engine'
import { toModelList, type ModelEntry } from './models'

/** How long a listing may wait for the SDK before it fails, so a hung session is retried. */
export const LISTING_TIMEOUT_MS = 30_000

export interface ModelCatalogDependencies {
  query: AgentQuery
  /** The plugin's data directory: the listing session runs in an empty folder there. */
  dataDirectory: string
  /** Reads the user's Anthropic API key; `undefined` when none is set. */
  readApiKey: () => Promise<string | undefined>
}

export interface ModelCatalog {
  /**
   * The models the SDK offers; listed once, and again after a failure (a listing the SDK leaves
   * unanswered for `LISTING_TIMEOUT_MS` fails) or `forget`.
   */
  list(): Promise<ModelEntry[]>
  /** Drops the list, so the next `list` reads it again (as when the API key changes). */
  forget(): void
}

export function createModelCatalog({
  query,
  dataDirectory,
  readApiKey
}: ModelCatalogDependencies): ModelCatalog {
  let listing: Promise<ModelEntry[]> | undefined

  async function load(): Promise<ModelEntry[]> {
    const apiKey = await readApiKey()
    const cwd = join(dataDirectory, 'models')
    const configDirectory = join(dataDirectory, 'claude')
    await mkdir(cwd, { recursive: true })
    await mkdir(configDirectory, { recursive: true })

    const controller = new AbortController()
    // A prompt that never sends a message keeps the session open for `supportedModels`.
    // eslint-disable-next-line require-yield
    async function* noPrompt(): AsyncGenerator<SDKUserMessage> {
      await new Promise((resolve) =>
        controller.signal.addEventListener('abort', resolve, { once: true })
      )
    }
    try {
      const session = query({
        prompt: noPrompt(),
        options: {
          cwd,
          tools: [],
          env: agentEnvironment(apiKey, configDirectory),
          settingSources: [],
          abortController: controller
        }
      })
      return toModelList(await withinListingTimeout(session.supportedModels()))
    } catch (error) {
      // The key never reaches the page, even when an error repeats it: the cause, which may
      // hold it, is left out on purpose.
      // eslint-disable-next-line preserve-caught-error
      throw new Error(apiKey === undefined ? errorMessage(error) : redact(errorMessage(error), apiKey))
    } finally {
      controller.abort()
    }
  }

  /** `answer`, or a failure once the SDK took `LISTING_TIMEOUT_MS` without answering. */
  async function withinListingTimeout<T>(answer: Promise<T>): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error('Claude did not answer with its models in time. Try again.')),
        LISTING_TIMEOUT_MS
      )
    })
    try {
      return await Promise.race([answer, timeout])
    } finally {
      clearTimeout(timer)
    }
  }

  return {
    list() {
      listing ??= load().catch((error: unknown) => {
        listing = undefined
        throw error
      })
      return listing
    },
    forget() {
      listing = undefined
    }
  }
}
