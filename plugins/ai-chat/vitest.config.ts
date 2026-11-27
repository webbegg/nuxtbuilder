import { tmpdir } from 'node:os'
import { join } from 'node:path'
import vue from '@vitejs/plugin-vue'
import pluginTestConfig from '@nuxtbuilder/kit/vitest'
import { defineConfig, mergeConfig } from 'vitest/config'

export default mergeConfig(
  pluginTestConfig,
  defineConfig({
    // The component tests mount the runtime's `.vue` files.
    plugins: [vue()],
    test: {
      // The checkpoint, changed-files, branch and worktree tests run real git in temporary
      // repositories: about 1.5 s each alone, past the 5 s default while `pnpm -r test` runs
      // every package's tests at once.
      testTimeout: 30_000,
      // Their `beforeEach` builds the template repository the first time: past the 10 s hook
      // default on a loaded machine.
      hookTimeout: 30_000,
      // A chat on the Claude Code login deletes its local copy from Claude Code's config
      // folder: keep the tests away from the user's real one.
      env: { CLAUDE_CONFIG_DIR: join(tmpdir(), 'ai-chat-tests-no-claude-config') }
    }
  })
)
