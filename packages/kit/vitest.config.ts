import { defineConfig } from 'vitest/config'

// Plain node tests: the kit is exercised without a running Nuxt.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts']
  }
})
