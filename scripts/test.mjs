// Bundles tests/*.test.ts(x) with esbuild (ships with Vite) and runs them with Node's test runner.
import { build } from 'esbuild'
import { readdirSync, mkdirSync } from 'fs'
import { spawnSync } from 'child_process'
import { resolve } from 'path'

const out = resolve('node_modules/.cache/tests')
mkdirSync(out, { recursive: true })
const names = readdirSync('tests').filter((f) => /\.test\.tsx?$/.test(f))
await build({
  entryPoints: names.map((f) => `tests/${f}`),
  outdir: out,
  outExtension: { '.js': '.cjs' },
  bundle: true,
  platform: 'node',
  format: 'cjs',
  jsx: 'automatic',
  alias: { '@shared': resolve('src/shared') },
  logLevel: 'warning'
})
const files = names.map((f) => resolve(out, f.replace(/\.tsx?$/, '.cjs')))
process.exit(spawnSync(process.execPath, ['--test', ...files], { stdio: 'inherit' }).status ?? 1)
