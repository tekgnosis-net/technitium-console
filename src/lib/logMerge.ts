// Merges per-node query-log pages into one newest-first stream.
//
// A query-log app only ever returns the rows of the node that answers the call, so a
// cluster-wide view asks every node and merges here. Each node is read page by page
// (newest first) up to a fixed snapshot time `end`; pinning `end` keeps a node's page
// boundaries stable while new queries keep arriving.

import type { QueryLogEntry, QueryLogPage } from './api'

export interface TaggedEntry extends QueryLogEntry { node: string }

export interface NodeCursor {
  node: string
  nextPage: number
  /** Rows fetched from this node but not shown yet, newest first. */
  buffer: TaggedEntry[]
  exhausted: boolean
  total: number | null
  error: string | null
}
export interface MergeCursor { end: string; nodes: NodeCursor[] }

export interface MergedPage {
  rows: TaggedEntry[]
  /** Cursor for the next (older) step, or null when every node is drained. */
  next: MergeCursor | null
  totals: Record<string, number | null>
  errors: Record<string, string>
}

export type FetchPage = (node: string, pageNumber: number, end: string) => Promise<QueryLogPage>

export const startCursor = (nodes: string[], now: Date): MergeCursor => ({
  end: now.toISOString(),
  nodes: nodes.map(node => ({ node, nextPage: 1, buffer: [], exhausted: false, total: null, error: null })),
})

const time = (e: QueryLogEntry) => { const t = Date.parse(e.timestamp); return Number.isNaN(t) ? 0 : t }

export async function nextMergedPage(cursor: MergeCursor, pageSize: number, fetchPage: FetchPage): Promise<MergedPage> {
  // Work on a copy: the caller may replay the same cursor (a refetch).
  const nodes = cursor.nodes.map(n => ({ ...n, buffer: n.buffer.slice() }))
  const firstStep = cursor.nodes.every(n => n.nextPage === 1 && n.buffer.length === 0)
  const rows: TaggedEntry[] = []

  while (rows.length < pageSize) {
    // A node's next row is only known once its buffer is filled, so refill before comparing heads.
    const empty = nodes.filter(n => n.buffer.length === 0 && !n.exhausted)
    await Promise.all(empty.map(async n => {
      try {
        const page = await fetchPage(n.node, n.nextPage, cursor.end)
        n.buffer = page.entries.map(e => ({ ...e, node: n.node }))
        n.total = page.totalEntries
        if (page.entries.length === 0 || n.nextPage >= page.totalPages) n.exhausted = true
        n.nextPage += 1
      } catch (e: any) {
        // One unreachable node must not blank the view: it drops out and is reported.
        n.error = e?.message || 'Request failed'
        n.exhausted = true
      }
    }))

    let newest: (typeof nodes)[number] | null = null
    for (const n of nodes) {
      if (n.buffer.length > 0 && (newest === null || time(n.buffer[0]) > time(newest.buffer[0]))) newest = n
    }
    if (newest === null) break
    rows.push(newest.buffer.shift()!)
  }

  const errors: Record<string, string> = {}
  const totals: Record<string, number | null> = {}
  for (const n of nodes) { totals[n.node] = n.total; if (n.error) errors[n.node] = n.error }

  if (firstStep && nodes.length > 0 && nodes.every(n => n.error)) {
    throw new Error(nodes.map(n => (n.node ? `${n.node}: ${n.error}` : n.error)).join(' · '))
  }
  const more = nodes.some(n => n.buffer.length > 0 || !n.exhausted)
  return { rows, next: more ? { end: cursor.end, nodes } : null, totals, errors }
}
