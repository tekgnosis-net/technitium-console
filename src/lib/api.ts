// Thin typed client for the Technitium DNS REST API.
// Same-origin in prod (nginx proxies /api -> Technitium); dev proxy via vite.
//
// Every call is a POST with the parameters in the form body and the session token in
// the Authorization header, so credentials never appear in URLs or proxy access logs.

const BASE = '/api'
const TOKEN_KEY = 'tdns_token'

// ---- cluster node targeting ----
// '' = the node the proxy is connected to, ALL_NODES = every node, otherwise a node's domain name.
export const ALL_NODES = 'cluster'
let activeNode = ''
export const setActiveNode = (n: string) => { activeNode = n }
export const getActiveNode = () => activeNode
// The only endpoints that understand node=cluster (an aggregate over all nodes).
const AGGREGATE_PATHS = new Set(['/dashboard/stats/get', '/dashboard/stats/getTop'])
/** The `node` value to send for a path: an explicit override wins over the active node. */
export function nodeParam(path: string, active: string, override?: string): string | undefined {
  const n = override !== undefined ? override : active
  if (!n) return undefined
  if (n === ALL_NODES && !AGGREGATE_PATHS.has(path)) return undefined
  return n
}

export const getToken = () => localStorage.getItem(TOKEN_KEY) || ''
export const setToken = (t: string) => localStorage.setItem(TOKEN_KEY, t)
export const clearToken = () => localStorage.removeItem(TOKEN_KEY)

export class ApiError extends Error {
  /** The account has two-factor authentication on and the request carried no (valid) code. */
  twoFactorRequired = false
  constructor(message: string, public sessionExpired = false) { super(message) }
}

type Params = Record<string, string | number | boolean | undefined>
interface CallOpts { withToken?: boolean; node?: string; /** Send empty-string parameters instead of dropping them. */ keepEmpty?: boolean }

function send(path: string, params: Params, opts: CallOpts): Promise<Response> {
  const body = new URLSearchParams()
  const headers: Record<string, string> = {}
  if (opts.withToken !== false) {
    headers.Authorization = `Bearer ${getToken()}`
    body.set('token', getToken()) // form field kept for servers older than 15.0, which ignore the header
  }
  for (const [k, v] of Object.entries(params)) if (v !== undefined && (v !== '' || opts.keepEmpty)) body.set(k, String(v))
  const node = nodeParam(path, activeNode, opts.node)
  if (node) body.set('node', node)
  return fetch(`${BASE}${path}`, { method: 'POST', headers, body })
}

// Turns a non-ok API body into an ApiError; an expired session also notifies the auth layer.
function fail(json: any, fallback: string): never {
  const expired = json?.status === 'invalid-token'
  if (expired) window.dispatchEvent(new CustomEvent('tdns-auth-error', { detail: { sessionExpired: true } }))
  const err = new ApiError(json?.errorMessage || json?.status || fallback, expired)
  err.twoFactorRequired = json?.status === '2fa-required'
  throw err
}

async function call<T = any>(path: string, params: Params = {}, opts: CallOpts = {}): Promise<T> {
  const res = await send(path, params, opts)
  let json: any
  try { json = await res.json() } catch { throw new ApiError(`Bad response (${res.status})`) }
  if (json.status !== 'ok') fail(json, 'Request failed')
  return json as T
}

// File endpoints return the file on success but a JSON error body (still HTTP 200) on failure.
async function fetchFile(path: string, params: Params): Promise<Response> {
  const res = await send(path, params, {})
  if ((res.headers.get('content-type') || '').includes('application/json')) {
    let json: any = null
    try { json = await res.json() } catch { /* fall through to the generic error */ }
    fail(json, `Download failed (${res.status})`)
  }
  if (!res.ok) throw new ApiError(`Download failed (${res.status})`)
  return res
}

async function saveFile(path: string, params: Params, fallbackName: string) {
  const res = await fetchFile(path, params)
  const named = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(res.headers.get('content-disposition') || '')
  const url = URL.createObjectURL(await res.blob())
  const a = document.createElement('a')
  a.href = url
  a.download = named ? decodeURIComponent(named[1]) : fallbackName
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

// ---- auth ----
export interface ServerInfo { version: string; dnsServerDomain: string; clusterInitialized: boolean; clusterDomain?: string; clusterNodes?: ClusterNode[]; permissions?: any }
export interface Session0 { username: string; info: ServerInfo }
/** `totp` is the 6-digit code, needed when the account has two-factor authentication on. */
export async function login(user: string, pass: string, totp?: string): Promise<Session0> {
  const r = await call<{ token: string; username: string; info: ServerInfo }>('/user/login', { user, pass, totp, includeInfo: true }, { withToken: false })
  setToken(r.token); return { username: r.username || user, info: r.info }
}
/**
 * The stored session, or null when the server says it is no longer valid.
 * Any other failure (server unreachable, bad gateway) is thrown: it says nothing about
 * the session, so the caller must not sign the user out over it.
 */
export async function sessionInfo(): Promise<Session0 | null> {
  try {
    const r = await call<{ username: string; info: ServerInfo }>('/user/session/get', {})
    return { username: r.username, info: r.info }
  } catch (e) {
    if (e instanceof ApiError && e.sessionExpired) return null
    throw e
  }
}
export async function logout() { try { await call('/user/logout', {}) } finally { clearToken() } }

// ---- dashboard ----
export type StatRange = 'LastHour' | 'LastDay' | 'LastWeek' | 'LastMonth' | 'LastYear'
export interface Stats {
  totalQueries: number; totalNoError: number; totalServerFailure: number; totalNxDomain: number
  totalRefused: number; totalAuthoritative: number; totalRecursive: number; totalCached: number
  totalBlocked: number; totalDropped: number; totalClients: number
  zones: number; cachedEntries: number; allowListZones: number; blockListZones: number
}
export interface ChartData { /** How the server wants labels shown, e.g. "HH:mm" or "DD/MM HH:00". */ labelFormat?: string; labels: string[]; datasets: { label: string; data: number[]; backgroundColor?: string | string[]; borderColor?: string }[] }
export interface TopItem { name: string; domain?: string; hits: number; rateLimited?: boolean }
export interface DashboardResponse {
  stats: Stats; mainChartData: ChartData; queryResponseChartData: ChartData; queryTypeChartData: ChartData
  topClients: TopItem[]; topDomains: TopItem[]; topBlockedDomains: TopItem[]
}
// The active node is added by call(); with "all nodes" selected this is the cluster aggregate.
export async function getDashboard(type: StatRange) {
  // utc: chart labels come back as UTC timestamps, to be shown in the viewer's own time zone.
  return call<{ response: DashboardResponse }>('/dashboard/stats/get', { type, utc: true }).then(r => r.response)
}
// full top-N lists for the dashboard "More" modal
export type TopStatsType = 'TopClients' | 'TopDomains' | 'TopBlockedDomains'
export async function getTopStats(type: StatRange, statsType: TopStatsType, limit = 1000) {
  const key = statsType === 'TopClients' ? 'topClients' : statsType === 'TopDomains' ? 'topDomains' : 'topBlockedDomains'
  return call<{ response: Record<string, TopItem[]> }>('/dashboard/stats/getTop', { type, statsType, limit }).then(r => r.response[key] || [])
}
// blocking quick controls (dashboard Top Blocked card)
export const temporarilyDisableBlocking = (minutes: number) => call('/settings/temporaryDisableBlocking', { minutes })
export const forceUpdateBlockLists = () => call('/settings/forceUpdateBlockLists', {})
export const setBlockingEnabled = (enableBlocking: boolean) => call('/settings/set', { enableBlocking })

// ---- query log (any installed query-log app: Sqlite, PostgreSQL, MySQL, SQL Server) ----
export interface QueryLogApp { name: string; classPath: string }
/** The first installed app that can be queried for logs, or null when there is none. */
export function pickQueryLogApp(apps: DnsApp[]): QueryLogApp | null {
  for (const a of apps) for (const d of a.dnsApps || []) if (d.isQueryLogs) return { name: a.name, classPath: d.classPath }
  return null
}
export const findQueryLogApp = () => getApps().then(pickQueryLogApp)
export interface QueryLogEntry {
  rowNumber: number; timestamp: string; clientIpAddress: string; protocol: string
  responseType: string; rcode: string; qname: string; qtype: string; qclass: string; answer: string | null
}
export interface QueryLogPage { pageNumber: number; totalPages: number; totalEntries: number; entries: QueryLogEntry[] }
export interface QueryLogFilter {
  pageNumber?: number; entriesPerPage?: number; descendingOrder?: boolean
  clientIpAddress?: string; qname?: string; qtype?: string; responseType?: string; rcode?: string; protocol?: string
  start?: string; end?: string
}
// `node` targets one specific node ('' = the connected node), independent of the active node.
export async function getQueryLogs(app: QueryLogApp, f: QueryLogFilter, node = '') {
  return call<{ response: QueryLogPage }>('/logs/query', {
    name: app.name, classPath: app.classPath, descendingOrder: true, entriesPerPage: 25, pageNumber: 1, ...f,
  }, { node }).then(r => r.response)
}

// ---- zones ----
export interface Zone { name: string; type: string; disabled: boolean; internal: boolean; dnssecStatus: string; catalog: string | null; soaSerial: number; lastModified: string }
export async function getZones() { return call<{ response: { zones: Zone[] } }>('/zones/list', {}).then(r => r.response.zones) }

// ---- dhcp ----
export interface DhcpLease { scope: string; type: string; hardwareAddress: string; address: string; hostName: string | null; leaseObtained: string; leaseExpires: string }
export async function getLeases() { return call<{ response: { leases: DhcpLease[] } }>('/dhcp/leases/list', {}).then(r => r.response.leases) }

// ---- dns lookup ----
export interface ResolveRecord { Name: string; Type: string; Class: string; TTL: string; RDATA: any; DnssecStatus: string }
export interface ResolveResult { Question: { Name: string; Type: string; Class: string }; Answer?: ResolveRecord[]; Authority?: ResolveRecord[] }
export async function resolve(domain: string, type: string, opts: { server?: string; protocol?: string; dnssec?: boolean } = {}) {
  return call<{ response: { result: ResolveResult } }>('/dnsclient/resolve', {
    server: opts.server || 'this-server', domain, type, protocol: opts.protocol || 'Udp', dnssec: !!opts.dnssec,
  }).then(r => r.response.result)
}

// ---- settings (read) ----
export interface SettingsSummary {
  forwarders: string[] | null; forwarderProtocol: string; dnssecValidation: boolean
  enableBlocking: boolean; blockListUrls: string[]; recursion: string
  blockListUpdateIntervalHours: number; blockListNextUpdatedOn?: string
}
export async function getSettings() { return call<{ response: any }>('/settings/get', {}).then(r => r.response) }
/** Saves exactly the given parameters; pass only what changed (see lib/settings.ts). An empty value is sent as empty. */
export const saveSettings = (patch: Record<string, string>) => call('/settings/set', patch, { keepEmpty: true })

// ---- cluster ----
export interface ClusterNode {
  id?: number; name: string; url?: string; ipAddresses?: string[]; ipAddress?: string
  type: string; state: string; version?: string; upSince?: string; lastSeen?: string | null
}
export interface ClusterState {
  clusterInitialized: boolean; clusterDomain?: string; dnsServerDomain?: string; version?: string
  heartbeatRefreshIntervalSeconds?: number; heartbeatRetryIntervalSeconds?: number
  configRefreshIntervalSeconds?: number; configRetryIntervalSeconds?: number; configLastSynced?: string
  clusterNodes?: ClusterNode[]
}
// Always answered by the connected node: "Self" in the result is the node behind the proxy.
export async function getCluster() { return call<{ response: ClusterState }>('/admin/cluster/state', {}, { node: '' }).then(r => r.response) }
// Cluster actions. Each is sent to the node that has to carry it out (`target`: a node's
// domain name, or '' for the connected node), never to the node picked in the header.
/** A secondary pulls its whole configuration from the primary again. */
export const resyncNode = (target: string) => call('/admin/cluster/secondary/resync', {}, { node: target })
/** A secondary takes over as primary; the former primary is deleted from the cluster. */
export const promoteNode = (target: string, forceDeletePrimary: boolean) =>
  call('/admin/cluster/secondary/promote', { forceDeletePrimary }, { node: target })
/** A secondary drops its cluster configuration; forced, it does not tell the primary. */
export const leaveCluster = (target: string, forceLeave: boolean) =>
  call('/admin/cluster/secondary/leave', { forceLeave }, { node: target })
/** The primary asks a secondary to leave, or (forced) deletes its entry without asking. */
export const removeSecondary = (primaryTarget: string, secondaryNodeId: number, force: boolean) =>
  call(force ? '/admin/cluster/primary/deleteSecondary' : '/admin/cluster/primary/removeSecondary', { secondaryNodeId }, { node: primaryTarget })
/** Heartbeat and config-refresh timers, set on the primary for the whole cluster. */
export const setClusterOptions = (primaryTarget: string, timers: Record<string, number>) =>
  call('/admin/cluster/primary/setOptions', timers, { node: primaryTarget })

// ---- cache browser ----
export interface CacheRecord { name: string; type: string; ttl: string; rData: any; dnssecStatus?: string; lastUsedOn?: string }
export async function getCache(domain: string) {
  return call<{ response: { domain: string; zones: string[]; records: CacheRecord[] } }>('/cache/list', { domain, direction: 'ChildZones' }).then(r => r.response)
}
export const deleteCache = (domain: string) => call('/cache/delete', { domain })
export const flushCache = () => call('/cache/flush', {})

// ---- administration ----
export interface Session { username: string; isCurrentSession: boolean; partialToken: string; type: string; tokenName: string | null; lastSeen: string; lastSeenRemoteAddress: string; lastSeenUserAgent: string }
export async function getSessions() { return call<{ response: { sessions: Session[] } }>('/admin/sessions/list', {}).then(r => r.response.sessions) }
export const deleteSession = (partialToken: string) => call('/admin/sessions/delete', { partialToken })

export interface User { username: string; displayName: string; disabled: boolean; isSsoUser: boolean; totpEnabled: boolean; recentSessionLoggedOn?: string; recentSessionRemoteAddress?: string }
export async function getUsers() { return call<{ response: { users: User[] } }>('/admin/users/list', {}).then(r => r.response.users) }

export interface Group { name: string; description: string }
export async function getGroups() { return call<{ response: { groups: Group[] } }>('/admin/groups/list', {}).then(r => r.response.groups) }

export interface GroupPerm { name: string; canView: boolean; canModify: boolean; canDelete: boolean }
export interface Permission { section: string; groupPermissions: GroupPerm[]; userPermissions: any[] }
export async function getPermissions() { return call<{ response: { permissions: Permission[] } }>('/admin/permissions/list', {}).then(r => r.response.permissions) }
// groupPermissions string = "Name|view|modify|delete|Name2|..." flattened with |
export const setPermissions = (section: string, groupPermissions: string, userPermissions = '') => call('/admin/permissions/set', { section, groupPermissions, userPermissions })

// ---- logs (diagnostic) ----
export interface LogFile { fileName: string; size: string }
export async function getLogFiles() { return call<{ response: { logFiles: LogFile[] } }>('/logs/list', {}).then(r => r.response.logFiles) }
/** Text of a log file; `limitMb` > 0 asks the server for only the first that many megabytes. */
export const getLogText = (fileName: string, limitMb = 0) =>
  fetchFile('/logs/download', limitMb > 0 ? { fileName, limit: limitMb } : { fileName }).then(r => r.text())
export const downloadLog = (fileName: string) => saveFile('/logs/download', { fileName }, `${fileName}.log`)
export const deleteLog = (log: string) => call('/logs/delete', { log })

// ---- app store / manage ----
export interface StoreApp { name: string; version: string; description: string; url: string; installed?: boolean; installedVersion?: string; updateAvailable?: boolean }
export async function getStoreApps() { return call<{ response: { storeApps: StoreApp[] } }>('/apps/listStoreApps', {}).then(r => r.response.storeApps) }
export const installApp = (name: string, url: string) => call('/apps/downloadAndInstall', { name, url })
export const updateApp = (name: string, url: string) => call('/apps/downloadAndUpdate', { name, url })
export const uninstallApp = (name: string) => call('/apps/uninstall', { name })
export async function getAppConfig(name: string) { return call<{ response: { config: string } }>('/apps/config/get', { name }).then(r => r.response.config) }
export const setAppConfig = (name: string, config: string) => call('/apps/config/set', { name, config }, { keepEmpty: true })

// ---- dnssec lifecycle ----
// Sign accepts an options object so the UI can offer algorithm/curve/nxProof/TTL/rollover.
export const signZone = (zone: string, o: Record<string, any> = {}) =>
  call('/zones/dnssec/sign', { zone, algorithm: 'ECDSA', curve: 'P256', dnsKeyTtl: 86400, zskRolloverDays: 30, nxProof: 'NSEC', ...o })
export const unsignZone = (zone: string) => call('/zones/dnssec/unsign', { zone })

export interface DnssecKey {
  keyTag: number; keyType: string; algorithm: string; state: string
  stateChangedOn?: string; stateReadyBy?: string; isRetiring: boolean; rolloverDays: number
}
export interface DnssecProperties {
  name: string; type: string; disabled: boolean; dnssecStatus: string; dnsKeyTtl: number; dnssecPrivateKeys: DnssecKey[]
  nsec3Iterations?: number; nsec3SaltLength?: number
}
export async function getDnssecProperties(zone: string) {
  return call<{ response: DnssecProperties }>('/zones/dnssec/properties/get', { zone }).then(r => r.response)
}
export interface DsRecordInfo { keyTag: number; dnsKeyState: string; algorithm: string; publicKey: string; digests: { digestType: string; digest: string }[] }
export async function getDS(zone: string) {
  return call<{ response: { name: string; dnssecStatus: string; dsRecords: DsRecordInfo[] } }>('/zones/dnssec/viewDS', { zone }).then(r => r.response)
}
// keyType: KeySigningKey|ZoneSigningKey ; algorithm: RSA|ECDSA|EDDSA (+ curve or hashAlgorithm/keySize)
export const addDnssecPrivateKey = (zone: string, p: Record<string, any>) => call('/zones/dnssec/properties/addPrivateKey', { zone, ...p })
export const updateDnssecPrivateKey = (zone: string, keyTag: number, rolloverDays: number) => call('/zones/dnssec/properties/updatePrivateKey', { zone, keyTag, rolloverDays })
export const deleteDnssecPrivateKey = (zone: string, keyTag: number) => call('/zones/dnssec/properties/deletePrivateKey', { zone, keyTag })
export const publishAllDnssecKeys = (zone: string) => call('/zones/dnssec/properties/publishAllPrivateKeys', { zone })
export const rolloverDnssecKey = (zone: string, keyTag: number) => call('/zones/dnssec/properties/rolloverDnsKey', { zone, keyTag })
/** Marks a key-signing key active once its DS record is at the parent, when the server cannot check that itself. */
export const activateDnssecKsk = (zone: string, keyTag: number) => call('/zones/dnssec/properties/activateKskDnsKey', { zone, keyTag })
export const retireDnssecKey = (zone: string, keyTag: number) => call('/zones/dnssec/properties/retireDnsKey', { zone, keyTag })
export const convertToNSEC = (zone: string) => call('/zones/dnssec/properties/convertToNSEC', { zone })
export const convertToNSEC3 = (zone: string) => call('/zones/dnssec/properties/convertToNSEC3', { zone })
export const updateNSEC3Params = (zone: string, iterations: number, saltLength: number) => call('/zones/dnssec/properties/updateNSEC3Params', { zone, iterations, saltLength })
export const updateDnsKeyTtl = (zone: string, ttl: number) => call('/zones/dnssec/properties/updateDnsKeyTtl', { zone, ttl })

// ---- zone options ----
export interface UpdateSecurityPolicy { tsigKeyName: string; domain: string; allowedTypes: string[] }
export interface ZoneOptions {
  name: string; type: string; internal: boolean; disabled: boolean; dnssecStatus: string
  catalog: string | null; overrideCatalogQueryAccess: boolean; overrideCatalogZoneTransfer: boolean; overrideCatalogNotify: boolean
  queryAccess: string; queryAccessNetworkACL: string[]
  zoneTransfer: string; zoneTransferNetworkACL: string[]; zoneTransferTsigKeyNames: string[]
  notify: string; notifyNameServers: string[]; notifyFailed?: boolean; notifyFailedFor?: string[]
  update: string; updateNetworkACL: string[]; updateSecurityPolicies: UpdateSecurityPolicy[]
  primaryNameServerAddresses?: string[]; primaryZoneTransferProtocol?: string; primaryZoneTransferTsigKeyName?: string; validateZone?: boolean
  availableCatalogZoneNames?: string[]; availableTsigKeyNames?: string[]
}
export async function getZoneOptions(zone: string) {
  return call<{ response: ZoneOptions }>('/zones/options/get', { zone, includeAvailableTsigKeyNames: true, includeAvailableCatalogZoneNames: true }).then(r => r.response)
}
/** Saves exactly the given options (see lib/zoneOptions.ts); an empty catalog removes the zone from its catalog. */
export const setZoneOptions = (zone: string, patch: Record<string, any>) => call('/zones/options/set', { zone, ...patch }, { keepEmpty: true })

// ---- API tokens (user-scoped, non-expiring) ----
export interface CreatedToken { username: string; tokenName: string; token: string }
// Creates a token for `user` under the current (administrator) session; the returned token
// is shown once and cannot be retrieved again. (/user/createToken is a different call: it
// signs in with a username and password.)
export async function createApiToken(user: string, tokenName: string) {
  return call<{ response: CreatedToken }>('/admin/sessions/createToken', { user, tokenName }).then(r => r.response)
}

// ---- settings backup / restore ----
export interface BackupFlags {
  authConfig?: boolean; clusterConfig?: boolean; webServiceSettings?: boolean; dnsSettings?: boolean; logSettings?: boolean
  zones?: boolean; allowedZones?: boolean; blockedZones?: boolean; blockLists?: boolean; apps?: boolean; scopes?: boolean; stats?: boolean; logs?: boolean
}
export function downloadBackup(flags: BackupFlags) {
  const params: Params = {}
  for (const [k, v] of Object.entries(flags)) params[k] = !!v
  return saveFile('/settings/backup', params, 'technitium-backup.zip')
}
export async function restoreSettings(file: File, flags: BackupFlags & { deleteExistingFiles?: boolean }) {
  // Options and node go in the query string and the token in the header: the body must hold
  // nothing but the file, because a node-to-node proxied upload drops the file when the
  // multipart body carries any other field.
  const u = new URLSearchParams()
  for (const [k, v] of Object.entries(flags)) u.set(k, String(!!v))
  const node = nodeParam('/settings/restore', activeNode)
  if (node) u.set('node', node)
  const fd = new FormData(); fd.append('fileBackupZip', file, file.name)
  const res = await fetch(`${BASE}/settings/restore?${u.toString()}`, { method: 'POST', headers: { Authorization: `Bearer ${getToken()}` }, body: fd })
  let json: any; try { json = await res.json() } catch { throw new ApiError(`Bad response (${res.status})`) }
  if (json.status !== 'ok') fail(json, 'Restore failed')
  return json.response
}

// ---- dhcp scope create/edit (core fields) ----
/** Saves exactly the given scope options (see lib/dhcp.ts); an empty value clears that option. */
export const saveScope = (p: Record<string, any>) => call('/dhcp/scopes/set', p, { keepEmpty: true })
export async function getScope(name: string) { return call<{ response: any }>('/dhcp/scopes/get', { name }).then(r => r.response) }

// ---- apps ----
export interface DnsApp { name: string; version: string; dnsApps: { classPath: string; description: string; isQueryLogs?: boolean }[] }
export async function getApps() { return call<{ response: { apps: DnsApp[] } }>('/apps/list', {}).then(r => r.response.apps) }

// ---- dhcp scopes ----
export interface DhcpScope { name: string; enabled: boolean; startingAddress: string; endingAddress: string; subnetMask: string; networkAddress: string; interfaceAddress: string }
export async function getScopes() { return call<{ response: { scopes: DhcpScope[] } }>('/dhcp/scopes/list', {}).then(r => r.response.scopes) }

// ---- allow / block lists ----
export async function listAllowed(domain = '') { return call<{ response: { domain: string; zones: string[]; records: any[] } }>('/allowed/list', { domain }).then(r => r.response) }
export async function listBlocked(domain = '') { return call<{ response: { domain: string; zones: string[]; records: any[] } }>('/blocked/list', { domain }).then(r => r.response) }
export const addAllowed = (domain: string) => call('/allowed/add', { domain })
export const addBlocked = (domain: string) => call('/blocked/add', { domain })
export const deleteAllowed = (domain: string) => call('/allowed/delete', { domain })
export const deleteBlocked = (domain: string) => call('/blocked/delete', { domain })

// ---- zones CRUD ----
export const createZone = (zone: string, type = 'Primary') => call('/zones/create', { zone, type })
export const deleteZone = (zone: string) => call('/zones/delete', { zone })
export const setZoneEnabled = (zone: string, on: boolean) => call(on ? '/zones/enable' : '/zones/disable', { zone })
export interface ZoneRecord { name: string; type: string; ttl: number; disabled: boolean; comments?: string | null; expiryTtl?: number; rData: any }
export async function getRecords(zone: string) {
  return call<{ response: { records: ZoneRecord[] } }>('/zones/records/get', { domain: zone, zone, listZone: true }).then(r => r.response.records)
}
// record field map per type (rData keys = add/delete params)
export const RTYPES: Record<string, { k: string; label: string; type?: string }[]> = {
  A: [{ k: 'ipAddress', label: 'IPv4 address' }],
  AAAA: [{ k: 'ipAddress', label: 'IPv6 address' }],
  CNAME: [{ k: 'cname', label: 'Canonical name (FQDN)' }],
  NS: [{ k: 'nameServer', label: 'Name server (FQDN)' }],
  PTR: [{ k: 'ptrName', label: 'Pointer (FQDN)' }],
  TXT: [{ k: 'text', label: 'Text value' }],
  MX: [{ k: 'preference', label: 'Preference', type: 'number' }, { k: 'exchange', label: 'Mail server (FQDN)' }],
  SRV: [{ k: 'priority', label: 'Priority', type: 'number' }, { k: 'weight', label: 'Weight', type: 'number' }, { k: 'port', label: 'Port', type: 'number' }, { k: 'target', label: 'Target (FQDN)' }],
  CAA: [{ k: 'flags', label: 'Flags', type: 'number' }, { k: 'tag', label: 'Tag (issue/iodef)' }, { k: 'value', label: 'Value' }],
}
export const addRecord = (zone: string, domain: string, type: string, ttl: number, fields: Record<string, string>) =>
  call('/zones/records/add', { zone, domain, type, ttl, ...fields })
export const deleteRecord = (zone: string, domain: string, type: string, fields: Record<string, string>) =>
  call('/zones/records/delete', { zone, domain, type, ...fields })
/** One atomic change of an existing record; build `params` with updateParams() in lib/records.ts. */
export const updateRecord = (zone: string, params: Record<string, string | number | boolean>) =>
  call('/zones/records/update', { zone, ...params })

// ---- dhcp scope ops ----
export const setScopeEnabled = (name: string, on: boolean) => call(on ? '/dhcp/scopes/enable' : '/dhcp/scopes/disable', { name })
export const deleteScope = (name: string) => call('/dhcp/scopes/delete', { name })
export const addReservedLease = (scope: string, hardwareAddress: string, ipAddress: string, hostName = '', comments = '') =>
  call('/dhcp/scopes/addReservedLease', { name: scope, hardwareAddress, ipAddress, hostName, comments })
export const removeReservedLease = (scope: string, hardwareAddress: string) => call('/dhcp/scopes/removeReservedLease', { name: scope, hardwareAddress })

// ---- users / groups CRUD ----
export const createUser = (user: string, displayName: string, pass: string) => call('/admin/users/create', { user, displayName, pass })
export const setUserDisabled = (user: string, disabled: boolean) => call('/admin/users/set', { user, disabled })
// The parameter is `newPass`; the server ignores names it does not know and still answers ok.
export const setUserPassword = (user: string, newPassword: string) => call('/admin/users/set', { user, newPass: newPassword })
export const deleteUser = (user: string) => call('/admin/users/delete', { user })
export const createGroup = (group: string, description = '') => call('/admin/groups/create', { group, description })
export const deleteGroup = (group: string) => call('/admin/groups/delete', { group })
export async function getSso() { return call<{ response: any }>('/admin/sso/get', {}).then(r => r.response) }
export const setSso = (p: Record<string, any>) => call('/admin/sso/set', p)
