#!/usr/bin/env node
// Builds the Nuxt app in the current directory with the `electron` Nitro preset.
// Node >= 22.18 loads the TypeScript source directly (native type stripping).
import { runBuildNuxt } from '../src/cli/build-nuxt.mts'

process.exit(runBuildNuxt())
