// DHCP scope form -> /dhcp/scopes/set parameters.
import { changedParams, ParamMap } from './diff'

export type StaticRoute = { destination: string; subnetMask: string; router: string }
export type Exclusion = { startingAddress: string; endingAddress: string }
export type Reserved = { hostName: string; hardwareAddress: string; address: string; comments: string }
export type VendorInfo = { identifier: string; information: string }
export type GenericOption = { code: string; value: string }
export interface ScopeTables {
  staticRoutes: StaticRoute[]; exclusions: Exclusion[]; reservedLeases: Reserved[]
  vendorInfo: VendorInfo[]; genericOptions: GenericOption[]
}

/** input string -> comma list of trimmed non-empty values */
export const commaList = (v: string): string => (v || '').split(',').map(s => s.trim()).filter(Boolean).join(',')
/** table rows -> all cell values in column order joined with "|" ('' for no rows) */
export const pipeTable = <T extends Record<string, string>>(rows: T[], cols: (keyof T)[]): string =>
  rows.flatMap(r => cols.map(c => (r[c] ?? '').trim())).join('|')

/** Every parameter the scope editor manages (without the scope name). */
export function scopeParams(f: Record<string, any>, t: ScopeTables): ParamMap {
  return {
    startingAddress: f.startingAddress, endingAddress: f.endingAddress, subnetMask: f.subnetMask,
    leaseTimeDays: f.leaseTimeDays, leaseTimeHours: f.leaseTimeHours, leaseTimeMinutes: f.leaseTimeMinutes,
    offerDelayTime: f.offerDelayTime,
    pingCheckEnabled: f.pingCheckEnabled, pingCheckTimeout: f.pingCheckTimeout, pingCheckRetries: f.pingCheckRetries,
    domainName: f.domainName, domainSearchList: commaList(f.domainSearchList),
    dnsUpdates: f.dnsUpdates, dnsOverwriteForDynamicLease: f.dnsOverwriteForDynamicLease, dnsTtl: f.dnsTtl,
    useThisDnsServer: f.useThisDnsServer,
    dnsServers: f.useThisDnsServer ? '' : commaList(f.dnsServers),
    routerAddress: f.routerAddress, winsServers: commaList(f.winsServers),
    ntpServers: commaList(f.ntpServers), ntpServerDomainNames: commaList(f.ntpServerDomainNames),
    serverAddress: f.serverAddress, serverHostName: f.serverHostName, bootFileName: f.bootFileName,
    capwapAcIpAddresses: commaList(f.capwapAcIpAddresses), tftpServerAddresses: commaList(f.tftpServerAddresses),
    allowOnlyReservedLeases: f.allowOnlyReservedLeases,
    blockLocallyAdministeredMacAddresses: f.blockLocallyAdministeredMacAddresses,
    ignoreClientIdentifierOption: f.ignoreClientIdentifierOption,
    staticRoutes: pipeTable(t.staticRoutes.filter(r => r.destination || r.subnetMask || r.router), ['destination', 'subnetMask', 'router']),
    exclusions: pipeTable(t.exclusions.filter(r => r.startingAddress || r.endingAddress), ['startingAddress', 'endingAddress']),
    reservedLeases: pipeTable(t.reservedLeases.filter(r => r.hardwareAddress || r.address), ['hostName', 'hardwareAddress', 'address', 'comments']),
    vendorInfo: pipeTable(t.vendorInfo.filter(r => r.identifier || r.information), ['identifier', 'information']),
    genericOptions: pipeTable(t.genericOptions.filter(r => r.code || r.value), ['code', 'value']),
  }
}

// Text, list and table options: the server clears each of these when it is sent empty.
// (Numbers and switches always have a value, so they are never sent empty.)
export const SCOPE_CLEARABLE: ReadonlySet<string> = new Set([
  'domainName', 'domainSearchList', 'serverAddress', 'serverHostName', 'bootFileName', 'routerAddress',
  'dnsServers', 'winsServers', 'ntpServers', 'ntpServerDomainNames', 'capwapAcIpAddresses', 'tftpServerAddresses',
  'staticRoutes', 'vendorInfo', 'genericOptions', 'exclusions', 'reservedLeases',
])

/** What to send when saving an existing scope: only the options that were edited. */
export const changedScopeParams = (loaded: ParamMap, now: ParamMap) => changedParams(loaded, now, SCOPE_CLEARABLE)

/** What to send when creating a scope: everything that has a value. */
export function newScopeParams(now: ParamMap): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(now)) if (v !== undefined && v !== null && String(v) !== '') out[k] = String(v)
  return out
}
