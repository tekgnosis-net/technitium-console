import { describe, it, expect } from 'vitest'
import { nodeActions, targetOf, timerError, changedTimers, NodeLike } from '../cluster'
import { chartLabel } from '../format'
import { every } from '../config'

const ns1: NodeLike = { id: 1, name: 'ns1.example', type: 'Primary', state: 'Self' }
const ns2: NodeLike = { id: 2, name: 'ns2.example', type: 'Secondary', state: 'Connected' }
const kinds = (n: NodeLike, all: NodeLike[]) => Object.fromEntries(nodeActions(n, all).map(a => [a.kind, a]))

describe('nodeActions', () => {
  it('addresses the connected node with an empty target and others by name', () => {
    expect(targetOf(ns1)).toBe('')
    expect(targetOf(ns2)).toBe('ns2.example')
  })
  it('offers only the timers on the primary', () => {
    expect(nodeActions(ns1, [ns1, ns2])).toEqual([{ kind: 'options', target: '', blocked: undefined }])
  })
  it('sends secondary actions to the secondary and removal to the primary', () => {
    const a = kinds(ns2, [ns1, ns2])
    expect(a.resync).toMatchObject({ target: 'ns2.example', blocked: undefined })
    expect(a.promote).toMatchObject({ target: 'ns2.example', blocked: undefined, forcedOnly: false })
    expect(a.leave).toMatchObject({ target: 'ns2.example', blocked: undefined, forcedOnly: false })
    expect(a.remove).toEqual({ kind: 'remove', target: '' })
  })
  it('targets by name when the console is connected to the secondary', () => {
    const p = { ...ns1, state: 'Connected' }, s = { ...ns2, state: 'Self' }
    const a = kinds(s, [p, s])
    expect(a.promote.target).toBe('')
    expect(a.remove.target).toBe('ns1.example')
    expect(nodeActions(p, [p, s])[0].target).toBe('ns1.example')
  })
  it('allows only forced removal of an unreachable secondary', () => {
    const dead = { ...ns2, state: 'Unreachable' }
    const a = kinds(dead, [ns1, dead])
    expect(a.resync.blocked).toBeTruthy()
    expect(a.promote.blocked).toBeTruthy()
    expect(a.leave.blocked).toBeTruthy()
    expect(a.remove).toMatchObject({ target: '', forcedOnly: true })
    expect(a.remove.blocked).toBeUndefined()
  })
  it('allows only forced promote and leave when the primary is unreachable', () => {
    const p = { ...ns1, state: 'Unreachable' }, s = { ...ns2, state: 'Self' }
    const a = kinds(s, [p, s])
    expect(a.promote).toMatchObject({ blocked: undefined, forcedOnly: true })
    expect(a.leave).toMatchObject({ blocked: undefined, forcedOnly: true })
    expect(a.resync.blocked).toBeTruthy()
    expect(a.remove.blocked).toBeTruthy()
    expect(nodeActions(p, [p, s])[0].blocked).toBeTruthy()
  })
  it('does not offer removal without a node id', () => {
    const s = { ...ns2, id: undefined }
    expect(kinds(s, [ns1, s]).remove.blocked).toBeTruthy()
  })
})

describe('cluster timers', () => {
  const ok = { heartbeatRefreshIntervalSeconds: 30, heartbeatRetryIntervalSeconds: 10, configRefreshIntervalSeconds: 900, configRetryIntervalSeconds: 60 }
  it('accepts the server defaults and the range ends', () => {
    expect(timerError(ok)).toBe('')
    expect(timerError({ ...ok, heartbeatRefreshIntervalSeconds: 300, configRetryIntervalSeconds: 30 })).toBe('')
  })
  it('rejects values outside the ranges the server accepts', () => {
    expect(timerError({ ...ok, heartbeatRetryIntervalSeconds: 9 })).toMatch(/Heartbeat retry.*10 to 300/)
    expect(timerError({ ...ok, configRefreshIntervalSeconds: 3601 })).toMatch(/Config refresh interval/)
    expect(timerError({ ...ok, configRetryIntervalSeconds: 45.5 })).toMatch(/whole number/)
    expect(timerError({ ...ok, heartbeatRefreshIntervalSeconds: NaN })).toMatch(/Heartbeat interval/)
  })
  it('sends only the timers that changed', () => {
    expect(changedTimers(ok, { ...ok })).toEqual({})
    expect(changedTimers(ok, { ...ok, configRefreshIntervalSeconds: 300 })).toEqual({ configRefreshIntervalSeconds: 300 })
  })
})

describe('chartLabel', () => {
  // Local-time expectations are built from the same instant, so the test holds in any zone.
  const iso = '2024-02-04T10:38:00.0000000Z'
  const d = new Date(iso), p2 = (n: number) => String(n).padStart(2, '0')
  it('fills the server pattern in from the local time of a UTC label', () => {
    expect(chartLabel(iso, 'HH:mm')).toBe(`${p2(d.getHours())}:${p2(d.getMinutes())}`)
    expect(chartLabel(iso, 'DD/MM HH:00')).toBe(`${p2(d.getDate())}/${p2(d.getMonth() + 1)} ${p2(d.getHours())}:00`)
    expect(chartLabel(iso, 'MM/DD')).toBe(`${p2(d.getMonth() + 1)}/${p2(d.getDate())}`)
    expect(chartLabel(iso, 'MM/YYYY')).toBe(`${p2(d.getMonth() + 1)}/${d.getFullYear()}`)
  })
  it('shows anything that is not a timestamp as it came', () => {
    expect(chartLabel('10:38', 'HH:mm')).toBe('10:38')
    expect(chartLabel(iso)).toBe(iso)
    expect(chartLabel('', 'HH:mm')).toBe('')
  })
})

describe('every', () => {
  it('turns a refresh dial into milliseconds, and 0 into off', () => {
    expect(every(10)).toBe(10_000)
    expect(every(0)).toBe(false)
  })
})
