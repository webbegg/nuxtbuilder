import { defineConfig } from 'vitest/config'

// Plain node tests: the plugin's build-time setup and main-process code run without Nuxt or Electron.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts']
  }
})
