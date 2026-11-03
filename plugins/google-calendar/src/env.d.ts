// `import.meta.env.DEV` is set by Vite (electron-vite bundles the main module, vitest runs
// the tests): `true` in development and tests, replaced with `false` in a build.
interface ImportMetaEnv {
  readonly DEV: boolean
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
