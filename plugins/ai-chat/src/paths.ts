// Where the plugin keeps a chat's files in its data directory.
import { homedir } from 'node:os'
import { join } from 'node:path'

/** The empty working folder of an unlinked chat. */
export const chatFolder = (dataDirectory: string, chatId: string): string =>
  join(dataDirectory, 'chats', chatId)

/** Where the plugin creates the chats' own worktrees (`worktrees.ts`). */
export const worktreesFolder = (dataDirectory: string): string => join(dataDirectory, 'worktrees')

/** The SDK's own folder (`CLAUDE_CONFIG_DIR`): its local copy of each transcript goes there. */
export const claudeConfigFolder = (dataDirectory: string): string => join(dataDirectory, 'claude')

/**
 * Claude Code's own config folder (`CLAUDE_CONFIG_DIR`, else `~/.claude`): a chat on the user's
 * Claude Code login keeps its local transcript copy there.
 */
export const userClaudeConfigFolder = (): string =>
  process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude')
