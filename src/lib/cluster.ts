// What can be done to each cluster node, and where each request has to go.
//
// Cluster actions belong to a particular node: a resync is carried out by the secondary
// itself, removing a secondary is a request to the primary. So every action names its
// target node explicitly and ignores the node selected in the header.

export interface NodeLike { id?: number; name: string; type: string; state: string }

export type ClusterActionKind = 'resync' | 'promote' | 'leave' | 'remove' | 'options'

export interface ClusterAction {
  kind: ClusterActionKind
  /** Node the request is sent to: '' is the node the console is connected to. */
  target: string
  /** Only the forced form is possible, because a node that would have to cooperate is unreachable. */
  forcedOnly?: boolean
  /** Why the action is not offered right now. */
  blocked?: string
}

export const isUp = (n: NodeLike) => n.state === 'Connected' || n.state === 'Self'
/** The `node` value that reaches a node: the connected node is addressed with ''. */
export const targetOf = (n: NodeLike) => (n.state === 'Self' ? '' : n.name)

/** The actions offered for one row of the node table. */
export function nodeActions(node: NodeLike, all: NodeLike[]): ClusterAction[] {
  const primary = all.find(n => n.type === 'Primary')
  if (node.type === 'Primary') {
    return [{ kind: 'options', target: targetOf(node), blocked: isUp(node) ? undefined : 'The primary node is unreachable.' }]
  }
  const down = isUp(node) ? undefined : 'This node is unreachable.'
  const primaryUp = !!primary && isUp(primary)
  const remove: ClusterAction = { kind: 'remove', target: primary ? targetOf(primary) : '' }
  if (!primaryUp) remove.blocked = 'The primary node is unreachable.'
  else if (node.id === undefined) remove.blocked = 'The server did not report an id for this node.'
  else if (down) remove.forcedOnly = true
  return [
    { kind: 'resync', target: targetOf(node), blocked: down || (primaryUp ? undefined : 'The primary node is unreachable.') },
    { kind: 'promote', target: targetOf(node), blocked: down, forcedOnly: !down && !primaryUp },
    { kind: 'leave', target: targetOf(node), blocked: down, forcedOnly: !down && !primaryUp },
    remove,
  ]
}

export interface ClusterTimers {
  heartbeatRefreshIntervalSeconds: number; heartbeatRetryIntervalSeconds: number
  configRefreshIntervalSeconds: number; configRetryIntervalSeconds: number
}
// The ranges the server accepts (API documentation, "Set Cluster Options").
export const TIMER_RANGES: Record<keyof ClusterTimers, { label: string; min: number; max: number }> = {
  heartbeatRefreshIntervalSeconds: { label: 'Heartbeat interval', min: 10, max: 300 },
  heartbeatRetryIntervalSeconds: { label: 'Heartbeat retry', min: 10, max: 300 },
  configRefreshIntervalSeconds: { label: 'Config refresh interval', min: 30, max: 3600 },
  configRetryIntervalSeconds: { label: 'Config refresh retry', min: 30, max: 3600 },
}
/** The first problem with the timers, or '' when they can be sent. */
export function timerError(t: ClusterTimers): string {
  for (const k of Object.keys(TIMER_RANGES) as (keyof ClusterTimers)[]) {
    const { label, min, max } = TIMER_RANGES[k]
    const v = t[k]
    if (!Number.isInteger(v) || v < min || v > max) return `${label} must be a whole number from ${min} to ${max} seconds.`
  }
  return ''
}
/** Only the timers that differ from what the server reported. */
export function changedTimers(before: Partial<ClusterTimers>, after: ClusterTimers): Partial<ClusterTimers> {
  const out: Partial<ClusterTimers> = {}
  for (const k of Object.keys(TIMER_RANGES) as (keyof ClusterTimers)[]) if (before[k] !== after[k]) out[k] = after[k]
  return out
}
