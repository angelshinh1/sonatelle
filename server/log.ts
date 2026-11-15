import pino from 'pino'
import { config } from './config.ts'

/** Structured JSON logs. Pipe through `pino-pretty` when reading them by eye. */
export const log = pino({
  level: config.logLevel,
  base: { app: 'sonatelle' },
  redact: ['req.headers.authorization', 'req.headers.cookie', 'token'],
})
