// Runs the API server (restarting on change) and the Vite dev server together.
import { spawn } from 'node:child_process'

const procs = [
  spawn(process.execPath, ['--watch-path=server', '--watch-path=shared', 'server/main.ts'], {
    stdio: 'inherit',
    env: { ...process.env, SONATELLE_PORT: process.env.SONATELLE_PORT ?? '8787', SONATELLE_DATA_DIR: process.env.SONATELLE_DATA_DIR ?? 'data', LOG_LEVEL: process.env.LOG_LEVEL ?? 'info' },
  }),
  spawn('npx', ['vite', ...process.argv.slice(2)], { stdio: 'inherit' }),
]
const stop = () => procs.forEach((p) => p.kill('SIGTERM'))
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
procs.forEach((p) => p.on('exit', (code) => code && stop()))
