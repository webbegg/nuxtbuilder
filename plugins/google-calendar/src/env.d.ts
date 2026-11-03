// `import.meta.env.DEV` is set by Vite (electron-vite bundles the main module, vitest runs
// the tests): `true` in development and tests, replaced with `false` in a build.
// `MAIN_VITE_*` variables come from the app's `.env` files (electron-vite's main-process
// prefix) and are replaced with their values at build time.
interface ImportMetaEnv {
  readonly DEV: boolean
  readonly MAIN_VITE_GOOGLE_CLIENT_ID?: string
  readonly MAIN_VITE_GOOGLE_CLIENT_SECRET?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
