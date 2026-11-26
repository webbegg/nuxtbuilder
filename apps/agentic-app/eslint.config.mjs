// @ts-check
import withNuxt from './.nuxt/eslint.config.mjs'
import { appLintConfig } from '@nuxtbuilder/core/eslint'

// Core's lint configuration: Tailwind class checks against its stylesheet, and the build output
// left out. The stylistic options come from the core layer's nuxt.config.
export default withNuxt(...appLintConfig)
