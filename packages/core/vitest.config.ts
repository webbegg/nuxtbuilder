import { defineConfig } from 'vitest/config'

// Plain node tests only: keep vitest away from the Nuxt/Nitro build pipeline.
export default defineConfig({
  test: {
    environment: 'node',
    include: [
      'config/**/*.test.ts',
      'modules/**/*.test.ts',
      'presets/**/*.test.ts',
      'app/utils/**/*.test.ts'
    ]
  }
})
