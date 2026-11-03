#!/usr/bin/env node
// The script CLI of a NuxtBuilder app: one command per package script (`nuxtbuilder build:mac`).
// Node >= 22.18 loads the TypeScript source directly (native type stripping).
// Usage: nuxtbuilder <command> [args] (run `nuxtbuilder help` for the command list)
import { runScript } from '../src/cli/scripts.mts'

process.exit(await runScript(process.argv.slice(2)))
