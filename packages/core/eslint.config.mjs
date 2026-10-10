// @ts-check
import { createConfigForNuxt } from '@nuxt/eslint-config/flat'
import betterTailwindcss from 'eslint-plugin-better-tailwindcss'
import { getDefaultAttributes } from 'eslint-plugin-better-tailwindcss/api/defaults'

// The layer does not register @nuxt/eslint (that is a dev tool the consuming app
// chooses), so the shared Nuxt config is created directly, with the same style
// options as apps/quickstart.
export default createConfigForNuxt({
  features: {
    standalone: true,
    stylistic: {
      commaDangle: 'never',
      braceStyle: '1tbs'
    }
  },
  dirs: {
    src: ['./app']
  }
}).append(
  betterTailwindcss.configs['correctness-error'],
  {
    settings: {
      'better-tailwindcss': {
        entryPoint: 'app/assets/css/main.css',
        attributes: [
          ...getDefaultAttributes(),
          ['^v-bind:ui$', [{ match: 'objectValues' }]]
        ]
      }
    }
  }
)
