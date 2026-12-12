// Zone options form -> /zones/options/set parameters.
import { changedParams, ParamMap } from './diff'

export interface UpdatePolicy { tsigKeyName: string; domain: string; allowedTypes: string[] }
export interface ZoneOptionsForm {
  queryAccess: string; queryAcl: string
  zoneTransfer: string; transferAcl: string; transferKeys: string[]
  notify: string; notifyNs: string
  update: string; updateAcl: string; policies: UpdatePolicy[]
  catalog: string
}

export const usesAcl = (v: string) => v === 'UseSpecifiedNetworkACL' || v === 'AllowZoneNameServersAndUseSpecifiedNetworkACL'
const lines = (s: string) => s.split('\n').map(x => x.trim()).filter(Boolean)
// comma-join for the API; an empty list sends 'false', which the server reads as "none"
const aclParam = (s: string) => lines(s).join(',') || 'false'

/** The parameters this zone type has, for the given form state. */
export function zoneOptionParams(type: string, s: ZoneOptionsForm): ParamMap {
  const has = (...types: string[]) => types.includes(type)
  const p: ParamMap = { queryAccess: s.queryAccess }
  if (usesAcl(s.queryAccess)) p.queryAccessNetworkACL = aclParam(s.queryAcl)
  if (has('Primary', 'Secondary', 'Forwarder', 'Catalog')) {
    p.zoneTransfer = s.zoneTransfer
    if (usesAcl(s.zoneTransfer)) p.zoneTransferNetworkACL = aclParam(s.transferAcl)
    p.zoneTransferTsigKeyNames = s.transferKeys.join(',') || 'false'
    p.notify = s.notify
    if (s.notify === 'SpecifiedNameServers' || s.notify === 'BothZoneAndSpecifiedNameServers') p.notifyNameServers = lines(s.notifyNs).join(',')
  }
  if (has('Primary', 'Secondary', 'Forwarder')) {
    p.update = s.update
    if (usesAcl(s.update)) p.updateNetworkACL = aclParam(s.updateAcl)
  }
  if (has('Primary', 'Forwarder')) {
    const valid = s.policies.filter(x => x.tsigKeyName && x.domain && x.allowedTypes.length)
    p.updateSecurityPolicies = valid.map(x => `${x.tsigKeyName}|${x.domain}|${x.allowedTypes.join(',')}`).join('|') || 'false'
  }
  if (has('Primary', 'Secondary', 'Stub', 'Forwarder')) p.catalog = s.catalog
  return p
}

// An empty catalog means "take this zone out of its catalog".
const CLEARABLE: ReadonlySet<string> = new Set(['catalog'])

/** What to send: only the options that were edited. */
export const changedZoneOptions = (type: string, loaded: ZoneOptionsForm, now: ZoneOptionsForm) =>
  changedParams(zoneOptionParams(type, loaded), zoneOptionParams(type, now), CLEARABLE)
