// @ts-check
// Entry point `@nuxtbuilder/core/eslint`: the lint configuration of an app built on core.
//
//   import withNuxt from './.nuxt/eslint.config.mjs'
//   import { appLintConfig } from '@nuxtbuilder/core/eslint'
//
//   export default withNuxt(...appLintConfig)
import { fileURLToPath } from 'node:url'
import betterTailwindcss from 'eslint-plugin-better-tailwindcss'
import { getDefaultAttributes } from 'eslint-plugin-better-tailwindcss/api/defaults'

export { stylistic } from './stylistic.mjs'

/** Core's Tailwind stylesheet: the theme and the sources every app's classes resolve against. */
const entryPoint = fileURLToPath(new URL('../app/assets/css/main.css', import.meta.url))

/**
 * Tailwind class checks against core's stylesheet. Nuxt UI's `:ui` prop objects are checked too.
 * @type {import('eslint').Linter.Config[]}
 */
export const tailwindLintConfig = [
  betterTailwindcss.configs['correctness-error'],
  {
    settings: {
      'better-tailwindcss': {
        entryPoint,
        attributes: [
          ...getDefaultAttributes(),
          ['^v-bind:ui$', [{ match: 'objectValues' }]]
        ]
      }
    }
  }
]

/**
 * The flat configs an app passes to `withNuxt(...)`: the Tailwind class checks, and the
 * electron-vite (`out`) and electron-builder (`dist`) output left out.
 * @type {import('eslint').Linter.Config[]}
 */
export const appLintConfig = [
  { ignores: ['out', 'dist'] },
  ...tailwindLintConfig
]
