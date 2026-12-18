// Runtime dials. The container writes /config.json at start from its environment
// (see docker/40-set-upstream.sh); in dev the file is absent and the defaults apply.
// Values are clamped here, so a bad env value can never reach the UI.

export interface RuntimeConfig {
  /** Query Log rows per "load older" step. */
  logPageSize: number
  /** Query Log auto-refresh interval in seconds; 0 turns it off. */
  logRefreshSeconds: number
  /** How often the cluster node list is refreshed, in seconds. */
  clusterRefreshSeconds: number
  /** Most megabytes of a diagnostic log file the Logs viewer loads; 0 means the whole file. */
  logViewMaxMb: number
  /** Dashboard auto-refresh interval in seconds; 0 turns it off. */
  dashboardRefreshSeconds: number
  /** Auto-refresh interval of the live lists (clients, blocking, DHCP leases, sessions); 0 turns it off. */
  listRefreshSeconds: number
  /** Node view selected on first visit to a clustered server. */
  defaultNode: 'cluster' | 'self'
}

export const DEFAULTS: RuntimeConfig = { logPageSize: 25, logRefreshSeconds: 15, clusterRefreshSeconds: 30, logViewMaxMb: 2, dashboardRefreshSeconds: 10, listRefreshSeconds: 15, defaultNode: 'cluster' }

function int(v: unknown, def: number, min: number, max: number): number {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN
  if (!Number.isFinite(n)) return def
  return Math.min(max, Math.max(min, Math.round(n)))
}

export function parseConfig(raw: unknown): RuntimeConfig {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  return {
    logPageSize: int(r.logPageSize, DEFAULTS.logPageSize, 10, 200),
    logRefreshSeconds: int(r.logRefreshSeconds, DEFAULTS.logRefreshSeconds, 0, 3600),
    clusterRefreshSeconds: int(r.clusterRefreshSeconds, DEFAULTS.clusterRefreshSeconds, 5, 3600),
    logViewMaxMb: int(r.logViewMaxMb, DEFAULTS.logViewMaxMb, 0, 100),
    dashboardRefreshSeconds: int(r.dashboardRefreshSeconds, DEFAULTS.dashboardRefreshSeconds, 0, 3600),
    listRefreshSeconds: int(r.listRefreshSeconds, DEFAULTS.listRefreshSeconds, 0, 3600),
    defaultNode: r.defaultNode === 'self' ? 'self' : 'cluster',
  }
}

export let config: RuntimeConfig = DEFAULTS

/** A refresh dial as react-query wants it: milliseconds, or false when the dial is 0 (off). */
export const every = (seconds: number): number | false => (seconds > 0 ? seconds * 1000 : false)

export async function loadConfig(): Promise<void> {
  try {
    const res = await fetch('/config.json', { cache: 'no-store' })
    config = parseConfig(res.ok ? await res.json() : null)
  } catch { config = DEFAULTS }
}
