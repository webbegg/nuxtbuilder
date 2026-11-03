// @ts-check

/**
 * The framework's default ESLint stylistic options. Core's nuxt.config sets them as
 * `eslint.config.stylistic`, so an app using `@nuxt/eslint` gets them without copying them;
 * an app's own `eslint.config.stylistic` still wins.
 */
export const stylistic = Object.freeze({
  commaDangle: /** @type {const} */ ('never'),
  braceStyle: /** @type {const} */ ('1tbs')
})
