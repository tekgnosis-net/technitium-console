import { describe, it, expect } from 'vitest'
import { nextMergedPage, startCursor, FetchPage } from '../logMerge'
import type { QueryLogEntry, QueryLogPage } from '../api'

const NOW = new Date('2026-12-12T08:00:00Z')

// n entries for one node, newest first, `stepSec` apart, the newest `offsetSec` before NOW.
function entries(n: number, offsetSec: number, stepSec: number): QueryLogEntry[] {
  return Array.from({ length: n }, (_, i) => ({
    rowNumber: n - i, timestamp: new Date(NOW.getTime() - (offsetSec + i * stepSec) * 1000).toISOString(),
    clientIpAddress: '10.0.0.1', protocol: 'Udp', responseType: 'Recursive', rcode: 'NoError',
    qname: `q${i}.example`, qtype: 'A', qclass: 'IN', answer: null,
  }))
}

// A fake server: pages a node's entries the way /logs/query does, and records every call.
function server(data: Record<string, QueryLogEntry[]>, pageSize: number, failing: string[] = []) {
  const calls: { node: string; page: number; end: string }[] = []
  const fetchPage: FetchPage = async (node, page, end) => {
    calls.push({ node, page, end })
    if (failing.includes(node)) throw new Error('node unreachable')
    const all = data[node]
    const result: QueryLogPage = {
      pageNumber: page, totalPages: Math.max(1, Math.ceil(all.length / pageSize)), totalEntries: all.length,
      entries: all.slice((page - 1) * pageSize, page * pageSize),
    }
    return result
  }
  return { fetchPage, calls }
}

async function drain(nodes: string[], pageSize: number, fetchPage: FetchPage) {
  const steps = []
  let cursor = startCursor(nodes, NOW)
  for (;;) {
    const step = await nextMergedPage(cursor, pageSize, fetchPage)
    steps.push(step)
    if (!step.next) return steps
    cursor = step.next
  }
}

describe('nextMergedPage', () => {
  it('interleaves two nodes newest-first, however unevenly they log', async () => {
    // ns1 logs every second, ns2 every 10 seconds: ns1 must supply most of each step.
    const data = { ns1: entries(40, 0, 1), ns2: entries(4, 4.5, 10) }
    const { fetchPage } = server(data, 10)
    const steps = await drain(['ns1', 'ns2'], 10, fetchPage)
    const rows = steps.flatMap(s => s.rows)

    expect(rows).toHaveLength(44)
    const times = rows.map(r => Date.parse(r.timestamp))
    expect(times).toEqual([...times].sort((a, b) => b - a))
    expect(rows.filter(r => r.node === 'ns2')).toHaveLength(4)
    expect(steps[0].rows.filter(r => r.node === 'ns1')).toHaveLength(9)
    expect(steps[0].rows[5].node).toBe('ns2') // ns2's newest row is 4.5s old, after ns1's 0-4s rows
  })

  it('returns every row exactly once across steps', async () => {
    const data = { ns1: entries(23, 0, 3), ns2: entries(17, 1, 4) }
    const { fetchPage } = server(data, 5)
    const rows = (await drain(['ns1', 'ns2'], 5, fetchPage)).flatMap(s => s.rows)
    const ids = rows.map(r => `${r.node}:${r.rowNumber}`)
    expect(new Set(ids).size).toBe(40)
    expect(ids).toHaveLength(40)
  })

  it('pins every request of a session to the same snapshot time', async () => {
    const { fetchPage, calls } = server({ ns1: entries(12, 0, 1), ns2: entries(12, 0, 1) }, 5)
    await drain(['ns1', 'ns2'], 5, fetchPage)
    expect(new Set(calls.map(c => c.end))).toEqual(new Set([NOW.toISOString()]))
  })

  it('does not ask a node for pages past its last one', async () => {
    const { fetchPage, calls } = server({ ns1: entries(30, 0, 1), ns2: entries(3, 0, 1) }, 10)
    await drain(['ns1', 'ns2'], 10, fetchPage)
    expect(calls.filter(c => c.node === 'ns2')).toHaveLength(1)
    expect(calls.filter(c => c.node === 'ns1').map(c => c.page)).toEqual([1, 2, 3])
  })

  it('reports totals per node and ends with a null cursor', async () => {
    const { fetchPage } = server({ ns1: entries(7, 0, 1), ns2: entries(2, 0, 1) }, 10)
    const step = await nextMergedPage(startCursor(['ns1', 'ns2'], NOW), 10, fetchPage)
    expect(step.totals).toEqual({ ns1: 7, ns2: 2 })
    expect(step.rows).toHaveLength(9)
    expect(step.next).toBeNull()
  })

  it('keeps going with the healthy node when the other fails, and names the failure', async () => {
    const { fetchPage } = server({ ns1: entries(8, 0, 1), ns2: [] }, 5, ['ns2'])
    const steps = await drain(['ns1', 'ns2'], 5, fetchPage)
    expect(steps.flatMap(s => s.rows)).toHaveLength(8)
    expect(steps.every(s => s.rows.every(r => r.node === 'ns1'))).toBe(true)
    expect(steps[0].errors).toEqual({ ns2: 'node unreachable' })
    expect(steps[steps.length - 1].errors).toEqual({ ns2: 'node unreachable' }) // still flagged on later steps
  })

  it('throws when every node fails, instead of showing an empty log', async () => {
    const { fetchPage } = server({ ns1: [], ns2: [] }, 5, ['ns1', 'ns2'])
    await expect(nextMergedPage(startCursor(['ns1', 'ns2'], NOW), 5, fetchPage)).rejects.toThrow(/ns1: node unreachable.*ns2: node unreachable/)
  })

  it('leaves the cursor it was given untouched, so a step can be replayed', async () => {
    const { fetchPage } = server({ ns1: entries(12, 0, 1), ns2: entries(12, 0, 2) }, 5)
    const first = await nextMergedPage(startCursor(['ns1', 'ns2'], NOW), 5, fetchPage)
    const snapshot = JSON.stringify(first.next)
    const a = await nextMergedPage(first.next!, 5, fetchPage)
    const b = await nextMergedPage(first.next!, 5, fetchPage)
    expect(JSON.stringify(first.next)).toBe(snapshot)
    expect(b.rows).toEqual(a.rows)
  })

  it('handles a standalone server (single unnamed node) and an empty log', async () => {
    const one = server({ '': entries(3, 0, 1) }, 5)
    const step = await nextMergedPage(startCursor([''], NOW), 5, one.fetchPage)
    expect(step.rows.map(r => r.node)).toEqual(['', '', ''])
    expect(step.next).toBeNull()

    const none = server({ '': [] }, 5)
    const empty = await nextMergedPage(startCursor([''], NOW), 5, none.fetchPage)
    expect(empty.rows).toEqual([])
    expect(empty.next).toBeNull()
  })
})
