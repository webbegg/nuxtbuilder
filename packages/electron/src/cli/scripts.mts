import { spawn as nodeSpawn } from 'node:child_process'
import { nuxtBuildCommand } from './build-nuxt.mts'

// Behind the `nuxtbuilder` bin: one command per package script of a NuxtBuilder app, so an
// app's scripts are short calls (`"build:mac": "nuxtbuilder build:mac"`). Each command runs the
// app's own tools (nuxt, electron-vite, electron-builder, eslint) in the working directory,
// found on the PATH a package script provides.

/** One tool invocation of a script. */
interface Step {
  command: string
  args: string[]
  env?: NodeJS.ProcessEnv
  /** Prefixes the step's output lines when steps run side by side. */
  label?: string
}

interface Script {
  name: string
  help: string
  steps: Step[]
  /** Run the steps side by side (`dev`) instead of one after the other. */
  parallel?: boolean
  /** Steps that run to the end, one after the other, before the parallel ones start. */
  before?: Step[]
}

const nuxtDev: Step = { command: 'nuxt', args: ['dev'], label: 'dev:nuxt' }
const electronViteDev: Step = { command: 'electron-vite', args: ['dev'], label: 'dev:electron' }
// The `nuxtbuilder-build-nuxt` build: `nuxt build` with the `electron` Nitro preset enabled.
const desktopBuild = nuxtBuildCommand({ env: {} })
const desktopNuxtBuild: Step = {
  command: desktopBuild.command,
  args: desktopBuild.args,
  env: desktopBuild.options.env
}
const electronViteBuild: Step = { command: 'electron-vite', args: ['build'] }
const pack = (flag: string): Step[] => [
  desktopNuxtBuild,
  electronViteBuild,
  { command: 'electron-builder', args: [flag] }
]

const SCRIPTS: Script[] = [
  {
    name: 'dev',
    help: 'nuxt prepare, then dev:nuxt and dev:electron side by side',
    // electron-vite bundles main once at startup, so the plugin options nuxt prepare writes to
    // .nuxt/desktop must be current before it starts.
    before: [{ command: 'nuxt', args: ['prepare'] }],
    steps: [nuxtDev, electronViteDev],
    parallel: true
  },
  { name: 'dev:nuxt', help: 'nuxt dev (the dev server)', steps: [nuxtDev] },
  {
    name: 'dev:electron',
    help: 'electron-vite dev (main, preload, Electron)',
    steps: [electronViteDev]
  },
  {
    name: 'start',
    help: 'electron-vite preview (needs a running dev:nuxt)',
    steps: [{ command: 'electron-vite', args: ['preview'] }]
  },
  {
    name: 'build',
    help: 'plain nuxt build (not for the desktop app)',
    steps: [{ command: 'nuxt', args: ['build'] }]
  },
  {
    name: 'build:nuxt',
    help: 'nuxt build with the electron preset (NUXT_DESKTOP=1)',
    steps: [desktopNuxtBuild]
  },
  {
    name: 'build:electron',
    help: 'electron-vite build of main and preload (out/)',
    steps: [electronViteBuild]
  },
  {
    name: 'build:unpack',
    help: 'build:nuxt, build:electron, then an unpacked app in dist/',
    steps: pack('--dir')
  },
  {
    name: 'build:win',
    help: 'build:nuxt, build:electron, then the Windows installer',
    steps: pack('--win')
  },
  {
    name: 'build:mac',
    help: 'build:nuxt, build:electron, then the macOS app',
    steps: pack('--mac')
  },
  {
    name: 'build:linux',
    help: 'build:nuxt, build:electron, then the Linux AppImage',
    steps: pack('--linux')
  },
  {
    name: 'preview',
    help: 'plain nuxt preview (not for the desktop app)',
    steps: [{ command: 'nuxt', args: ['preview'] }]
  },
  {
    name: 'postinstall',
    help: 'nuxt prepare, then electron-builder install-app-deps',
    steps: [
      { command: 'nuxt', args: ['prepare'] },
      { command: 'electron-builder', args: ['install-app-deps'] }
    ]
  },
  { name: 'lint', help: 'eslint .', steps: [{ command: 'eslint', args: ['.'] }] },
  { name: 'typecheck', help: 'nuxt typecheck', steps: [{ command: 'nuxt', args: ['typecheck'] }] }
]

/** The command names, in help order. */
export const scriptNames: string[] = SCRIPTS.map((script) => script.name)

/** The part of a child process a script needs. */
export interface ScriptChild {
  stdout?: NodeJS.ReadableStream | null
  stderr?: NodeJS.ReadableStream | null
  on(event: 'close', listener: (code: number | null, signal: NodeJS.Signals | null) => void): this
  on(event: 'error', listener: (error: Error) => void): this
  kill(signal?: NodeJS.Signals): boolean
}

export type ScriptSpawn = (
  command: string,
  args: string[],
  options: {
    stdio: ['inherit', 'inherit' | 'pipe', 'inherit' | 'pipe']
    shell: boolean
    env: NodeJS.ProcessEnv
  }
) => ScriptChild

/** Where text output goes, such as `process.stdout`. */
export interface TextOutput {
  write(text: string): unknown
}

export interface RunScriptOptions {
  spawn?: ScriptSpawn
  platform?: NodeJS.Platform
  env?: NodeJS.ProcessEnv
  /** Where the help and the prefixed output of `dev` go. */
  out?: TextOutput
  log?: { error(message: string): void }
  /** Emits `SIGINT` and `SIGTERM`, which are passed on to the running tools (default: process). */
  signals?: NodeJS.EventEmitter
}

/** The help text: the usage line and every command with what it runs. */
export function scriptsHelp(): string {
  const lines = ['usage: nuxtbuilder <command> [args]', '']
  for (const { name, help } of SCRIPTS) lines.push(`  ${name.padEnd(16)} ${help}`)
  lines.push(
    '',
    'Extra args go to the last tool a command runs (to both for dev).',
    "Run it from a package script of the app, so the app's tools are on the PATH."
  )
  return `${lines.join('\n')}\n`
}

/**
 * Runs the command `argv[0]` with the rest of `argv` as extra arguments and resolves to the exit
 * code: the first failing step's code, 0 when every step succeeded, 1 for an unknown command or
 * a tool that could not start. `help` (or no command) prints the help.
 */
export async function runScript(
  argv: string[],
  {
    spawn = nodeSpawn as unknown as ScriptSpawn,
    platform = process.platform,
    env = process.env,
    out = process.stdout,
    log = console,
    signals = process
  }: RunScriptOptions = {}
): Promise<number> {
  const [name, ...extra] = argv
  if (!name || name === 'help' || name === '--help' || name === '-h') {
    out.write(scriptsHelp())
    return 0
  }
  const script = SCRIPTS.find((candidate) => candidate.name === name)
  if (!script) {
    log.error(`Unknown command: ${name}`)
    out.write(scriptsHelp())
    return 1
  }

  // While a tool runs, a signal to the CLI is passed on to it (when the CLI is stopped on its
  // own, e.g. by its pid), and no further step starts.
  const running = new Set<Running>()
  let stopped = false
  const onSignal = (signal: NodeJS.Signals): void => {
    stopped = true
    for (const step of running) step.stop(signal)
  }
  signals.on('SIGINT', onSignal)
  signals.on('SIGTERM', onSignal)
  const start = (step: Step, prefix?: string): Running => {
    const tool = startStep(step, { spawn, platform, env, log, prefix, out })
    running.add(tool)
    void tool.exited.then(() => running.delete(tool))
    return tool
  }
  /** Runs `steps` one after another: the first failing step's code, 1 once stopped, else 0. */
  const runInOrder = async (steps: readonly Step[]): Promise<number> => {
    for (const step of steps) {
      const code = await start(step).exited
      if (code !== 0) return code
      if (stopped) return 1
    }
    return 0
  }
  try {
    const before = await runInOrder(script.before ?? [])
    if (before !== 0) return before
    if (script.parallel) {
      return await runParallel(
        script.steps.map((step) => withArgs(step, extra)),
        script,
        start
      )
    }
    const last = script.steps.length - 1
    return await runInOrder(
      script.steps.map((step, index) => (index === last ? withArgs(step, extra) : step))
    )
  } finally {
    signals.off('SIGINT', onSignal)
    signals.off('SIGTERM', onSignal)
  }
}

const withArgs = (step: Step, extra: string[]): Step => ({
  ...step,
  args: [...step.args, ...extra]
})

interface Running {
  exited: Promise<number>
  stop(signal?: NodeJS.Signals): void
}

function startStep(
  step: Step,
  {
    spawn,
    platform,
    env,
    log,
    prefix,
    out
  }: Required<Omit<RunScriptOptions, 'out' | 'signals'>> & {
    prefix?: string
    out: TextOutput
  }
): Running {
  const line = [step.command, ...step.args].join(' ')
  const child = spawn(step.command, step.args, {
    stdio: prefix ? ['inherit', 'pipe', 'pipe'] : ['inherit', 'inherit', 'inherit'],
    // The tools are .cmd shims on Windows, which need a shell to be resolved.
    shell: platform === 'win32',
    env: { ...env, ...step.env }
  })
  if (prefix) {
    for (const stream of [child.stdout, child.stderr]) {
      if (stream) prefixLines(stream, prefix, out)
    }
  }
  // Each tool is signalled once: a failing `dev` step and the CLI's own signal both stop it.
  let finished = false
  let signalled = false
  const exited = new Promise<number>((resolve) => {
    child.on('error', (error) => {
      log.error(
        `Could not run \`${line}\`: ${error.message}. ` +
          'Run nuxtbuilder from a package script of an app that depends on the tool.'
      )
      resolve(1)
    })
    child.on('close', (code) => resolve(code ?? 1))
  }).finally(() => {
    finished = true
  })
  return {
    exited,
    stop: (signal = 'SIGTERM') => {
      if (finished || signalled) return
      signalled = true
      child.kill(signal)
    }
  }
}

function prefixLines(
  stream: NodeJS.ReadableStream,
  prefix: string,
  out: TextOutput
): void {
  let pending = ''
  stream.setEncoding('utf8')
  stream.on('data', (chunk: string) => {
    const lines = (pending + chunk).split('\n')
    pending = lines.pop() ?? ''
    for (const text of lines) out.write(`${prefix}${text}\n`)
  })
  stream.on('end', () => {
    if (pending) out.write(`${prefix}${pending}\n`)
  })
}

// Like `pnpm run --parallel`: each step's output is prefixed with the script it stands for; a
// step that exits cleanly leaves the others running, and the first failure stops them all.
async function runParallel(
  steps: Step[],
  script: Script,
  start: (step: Step, prefix?: string) => Running
): Promise<number> {
  const running = steps.map((step) => start(step, `${step.label ?? script.name}: `))
  let failure = 0
  await Promise.all(
    running.map(async ({ exited }) => {
      const code = await exited
      if (code !== 0 && failure === 0) {
        failure = code
        for (const other of running) other.stop()
      }
    })
  )
  return failure
}
