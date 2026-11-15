/**
 * A tiny Prometheus-style registry: counters and gauges with labels,
 * rendered as text at /metrics. No dependency needed for this little.
 */

type Labels = Record<string, string | number>

const counters = new Map<string, Map<string, number>>()
const gauges = new Map<string, Map<string, number>>()
const help = new Map<string, string>()

const key = (labels: Labels = {}) =>
  Object.entries(labels)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}="${String(v).replace(/"/g, '\\"')}"`)
    .join(',')

export function inc(name: string, labels?: Labels, by = 1) {
  if (!counters.has(name)) counters.set(name, new Map())
  const m = counters.get(name)!
  const k = key(labels)
  m.set(k, (m.get(k) ?? 0) + by)
}

export function gauge(name: string, value: number, labels?: Labels) {
  if (!gauges.has(name)) gauges.set(name, new Map())
  gauges.get(name)!.set(key(labels), value)
}

export function describe(name: string, text: string) {
  help.set(name, text)
}

export function render(): string {
  const lines: string[] = []
  const emit = (kind: string, store: Map<string, Map<string, number>>) => {
    for (const [name, series] of store) {
      if (help.has(name)) lines.push(`# HELP ${name} ${help.get(name)}`)
      lines.push(`# TYPE ${name} ${kind}`)
      for (const [k, v] of series) lines.push(`${name}${k ? `{${k}}` : ''} ${v}`)
    }
  }
  emit('counter', counters)
  emit('gauge', gauges)
  return lines.join('\n') + '\n'
}

describe('sonatelle_http_requests_total', 'HTTP requests by route and status')
describe('sonatelle_cache_requests_total', 'Cache lookups by tier and result')
describe('sonatelle_db_reads_total', 'Database reads by source (primary, replica)')
describe('sonatelle_events_published_total', 'Change events published, by sink')
describe('sonatelle_backup_last_success_seconds', 'Unix time of the last successful backup, by kind')
