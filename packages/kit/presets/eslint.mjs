// @ts-check
import eslint from '@eslint/js'
import tseslint from 'typescript-eslint'

// Lint preset for plugins: ESLint's and typescript-eslint's recommended rules.
export default tseslint.config(
  { ignores: ['node_modules'] },
  eslint.configs.recommended,
  tseslint.configs.recommended
)
