import pluginTestConfig from '@nuxtbuilder/kit/vitest'
import { defineConfig, mergeConfig } from 'vitest/config'

export default mergeConfig(
  pluginTestConfig,
  defineConfig({
    test: {
      // The checkpoint, changed-files, branch and worktree tests run real git in temporary
      // repositories: about 1.5 s each alone, past the 5 s default while `pnpm -r test` runs
      // every package's tests at once.
      testTimeout: 30_000
    }
  })
)
