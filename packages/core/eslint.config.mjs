// @ts-check
import { createConfigForNuxt } from '@nuxt/eslint-config/flat'
import { stylistic, tailwindLintConfig } from './config/eslint.mjs'

// The layer does not register @nuxt/eslint (that is a dev tool the consuming app
// chooses), so the shared Nuxt config is created directly, with the same style
// options and Tailwind checks the layer gives apps.
export default createConfigForNuxt({
  features: {
    standalone: true,
    stylistic: { ...stylistic }
  },
  dirs: {
    src: ['./app']
  }
}).append(...tailwindLintConfig)
