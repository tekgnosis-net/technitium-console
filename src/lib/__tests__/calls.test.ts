// What actually goes over the wire for the calls whose parameter names the server is
// strict about: it ignores a name it does not know and still answers "ok".
import { describe, it, expect, beforeEach, vi } from 'vitest'

const store = new Map<string, string>()
vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v) }, removeItem: (k: string) => { store.delete(k) } })
vi.stubGlobal('window', { dispatchEvent: vi.fn() })
vi.stubGlobal('CustomEvent', class { constructor(public type: string, public init?: any) {} })

let answer: any = { status: 'ok', response: {} }
const fetchMock = vi.fn(async (_url: string, _init: any) => ({ ok: true, status: 200, headers: new Map(), json: async () => answer }))
vi.stubGlobal('fetch', fetchMock)

const api = await import('../api')
const last = () => {
  const [url, init] = fetchMock.mock.calls[fetchMock.mock.calls.length - 1]
  return { url, method: init.method, auth: init.headers.Authorization, body: Object.fromEntries(init.body as URLSearchParams) }
}

beforeEach(() => { fetchMock.mockClear(); answer = { status: 'ok', response: {} }; store.set('tdns_token', 'T'); api.setActiveNode('') })

describe('wire format', () => {
  it('resets a password under the name the server reads', async () => {
    await api.setUserPassword('alice', 's3cret')
    expect(last().url).toBe('/api/admin/users/set')
    expect(last().body).toMatchObject({ user: 'alice', newPass: 's3cret' })
    expect('newPassword' in last().body).toBe(false)
  })
  it('creates an API token through the admin endpoint, for a named user', async () => {
    answer = { status: 'ok', response: { username: 'alice', tokenName: 'ci', token: 'abc' } }
    const r = await api.createApiToken('alice', 'ci')
    expect(last().url).toBe('/api/admin/sessions/createToken')
    expect(last().body).toMatchObject({ user: 'alice', tokenName: 'ci' })
    expect(r.token).toBe('abc')
  })
  it('sends a reservation host name and comment under their own names', async () => {
    await api.addReservedLease('LAN', 'AA-BB', '10.0.0.5', 'printer', 'hall')
    expect(last().body).toMatchObject({ name: 'LAN', hardwareAddress: 'AA-BB', ipAddress: '10.0.0.5', hostName: 'printer', comments: 'hall' })
    expect('comment' in last().body).toBe(false)
  })
  it('sends an emptied scope option as empty, and drops empties elsewhere', async () => {
    await api.saveScope({ name: 'LAN', routerAddress: '' })
    expect(last().body.routerAddress).toBe('')
    await api.addReservedLease('LAN', 'AA-BB', '10.0.0.5')
    expect('hostName' in last().body).toBe(false)
  })
  it('keeps credentials out of the URL', async () => {
    await api.getZones()
    expect(last().url).toBe('/api/zones/list')
    expect(last().method).toBe('POST')
    expect(last().auth).toBe('Bearer T')
  })
})

describe('cluster actions', () => {
  it('sends each action to its own node, whatever node is selected in the header', async () => {
    api.setActiveNode('ns1.example')
    await api.resyncNode('ns2.example')
    expect(last().url).toBe('/api/admin/cluster/secondary/resync')
    expect(last().body.node).toBe('ns2.example')
    await api.resyncNode('')
    expect('node' in last().body).toBe(false)
  })
  it('promotes and leaves with the force flag under the server\'s names', async () => {
    await api.promoteNode('ns2.example', true)
    expect(last().url).toBe('/api/admin/cluster/secondary/promote')
    expect(last().body).toMatchObject({ node: 'ns2.example', forceDeletePrimary: 'true' })
    await api.leaveCluster('ns2.example', false)
    expect(last().url).toBe('/api/admin/cluster/secondary/leave')
    expect(last().body).toMatchObject({ node: 'ns2.example', forceLeave: 'false' })
  })
  it('asks a secondary to leave, or deletes its entry when forced, on the primary', async () => {
    await api.removeSecondary('', 811905692, false)
    expect(last().url).toBe('/api/admin/cluster/primary/removeSecondary')
    expect(last().body.secondaryNodeId).toBe('811905692')
    await api.removeSecondary('ns1.example', 811905692, true)
    expect(last().url).toBe('/api/admin/cluster/primary/deleteSecondary')
    expect(last().body).toMatchObject({ node: 'ns1.example', secondaryNodeId: '811905692' })
  })
  it('sets cluster timers on the primary', async () => {
    await api.setClusterOptions('ns1.example', { configRefreshIntervalSeconds: 300 })
    expect(last().url).toBe('/api/admin/cluster/primary/setOptions')
    expect(last().body).toMatchObject({ node: 'ns1.example', configRefreshIntervalSeconds: '300' })
  })
})

describe('other calls', () => {
  it('asks for dashboard chart labels in UTC', async () => {
    answer = { status: 'ok', response: { stats: {} } }
    await api.getDashboard('LastHour')
    expect(last().body).toMatchObject({ type: 'LastHour', utc: 'true' })
  })
  it('activates a key-signing key by tag', async () => {
    await api.activateDnssecKsk('example.com', 12345)
    expect(last().url).toBe('/api/zones/dnssec/properties/activateKskDnsKey')
    expect(last().body).toMatchObject({ zone: 'example.com', keyTag: '12345' })
  })
})

describe('sign-in', () => {
  it('sends the authenticator code when given', async () => {
    answer = { status: 'ok', token: 'N', username: 'alice', info: { version: '15' } }
    const s = await api.login('alice', 'pw', '123456')
    expect(last().body).toMatchObject({ user: 'alice', pass: 'pw', totp: '123456' })
    expect(s.username).toBe('alice')
  })
  it('reports that a code is needed', async () => {
    answer = { status: '2fa-required', errorMessage: 'Two-factor authentication is required.' }
    await expect(api.login('alice', 'pw')).rejects.toMatchObject({ twoFactorRequired: true })
  })
  it('treats an invalid session as signed out', async () => {
    answer = { status: 'invalid-token', errorMessage: 'Invalid token or session expired.' }
    expect(await api.sessionInfo()).toBeNull()
  })
  it('does not treat an unreachable server as signed out', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    await expect(api.sessionInfo()).rejects.toThrow('Failed to fetch')
    fetchMock.mockResolvedValueOnce({ ok: false, status: 502, headers: new Map(), json: async () => { throw new Error('not json') } } as any)
    await expect(api.sessionInfo()).rejects.toThrow('Bad response (502)')
  })
})
