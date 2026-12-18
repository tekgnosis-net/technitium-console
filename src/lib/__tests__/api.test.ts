import { describe, it, expect } from 'vitest'
import { ALL_NODES, nodeParam, pickQueryLogApp } from '../api'
import { DEFAULTS, parseConfig } from '../config'

describe('nodeParam', () => {
  it('sends nothing when no node is active', () => {
    expect(nodeParam('/zones/list', '')).toBeUndefined()
  })
  it('sends the selected node name on any path', () => {
    expect(nodeParam('/zones/list', 'ns2.example')).toBe('ns2.example')
    expect(nodeParam('/dashboard/stats/get', 'ns2.example')).toBe('ns2.example')
  })
  it('sends node=cluster only to the endpoints that aggregate', () => {
    expect(nodeParam('/dashboard/stats/get', ALL_NODES)).toBe('cluster')
    expect(nodeParam('/dashboard/stats/getTop', ALL_NODES)).toBe('cluster')
    expect(nodeParam('/cache/flush', ALL_NODES)).toBeUndefined()
    expect(nodeParam('/logs/query', ALL_NODES)).toBeUndefined()
  })
  it('lets an explicit override win, including "" for the connected node', () => {
    expect(nodeParam('/logs/query', ALL_NODES, 'ns1.example')).toBe('ns1.example')
    expect(nodeParam('/admin/cluster/state', 'ns2.example', '')).toBeUndefined()
  })
})

describe('pickQueryLogApp', () => {
  const app = (name: string, classPath: string, isQueryLogs: boolean) => ({ name, version: '1', dnsApps: [{ classPath, description: '', isQueryLogs }] })
  it('finds the app flagged as queryable, whatever its backend', () => {
    const apps = [app('Advanced Blocking', 'AdvancedBlocking.App', false), app('Query Logs (PostgreSQL)', 'QueryLogsPostgreSql.App', true)]
    expect(pickQueryLogApp(apps)).toEqual({ name: 'Query Logs (PostgreSQL)', classPath: 'QueryLogsPostgreSql.App' })
  })
  it('returns null when no installed app can be queried', () => {
    expect(pickQueryLogApp([app('Log Exporter', 'LogExporter.App', false)])).toBeNull()
    expect(pickQueryLogApp([])).toBeNull()
  })
})

describe('parseConfig', () => {
  it('falls back to defaults for missing or malformed input', () => {
    expect(parseConfig(null)).toEqual(DEFAULTS)
    expect(parseConfig('<!doctype html>')).toEqual(DEFAULTS)
    expect(parseConfig({ logPageSize: 'abc', logRefreshSeconds: null })).toEqual(DEFAULTS)
  })
  it('clamps out-of-range values', () => {
    const c = parseConfig({ logPageSize: 5000, logRefreshSeconds: -4, clusterRefreshSeconds: 1 })
    expect(c.logPageSize).toBe(200)
    expect(c.logRefreshSeconds).toBe(0)
    expect(c.clusterRefreshSeconds).toBe(5)
  })
  it('accepts numeric strings and the "self" default node', () => {
    const c = parseConfig({ logPageSize: '50', defaultNode: 'self' })
    expect(c.logPageSize).toBe(50)
    expect(c.defaultNode).toBe('self')
    expect(parseConfig({ defaultNode: 'bogus' }).defaultNode).toBe('cluster')
  })
  it('reads the page refresh dials, with 0 meaning off', () => {
    const c = parseConfig({ dashboardRefreshSeconds: 0, listRefreshSeconds: 99999 })
    expect(c.dashboardRefreshSeconds).toBe(0)
    expect(c.listRefreshSeconds).toBe(3600)
  })
})
