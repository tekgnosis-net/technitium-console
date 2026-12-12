// Helpers for zone records, kept free of React so they can be unit tested.

/** Full domain name for what was typed in a record's Name field, inside `zone`. */
export function qualifyName(name: string, zone: string): string {
  const n = name.trim().replace(/\.$/, '')
  if (n === '' || n === '@') return zone
  const lower = n.toLowerCase(), z = zone.toLowerCase()
  // Already inside the zone only when it is the zone itself or ends at a label
  // boundary: "notexample.com" is not inside "example.com".
  return lower === z || lower.endsWith('.' + z) ? n : `${n}.${zone}`
}

/**
 * The value fields of a record as the API's add/delete/update calls name them.
 * `keys` are the editable fields of the type. A TXT record stored as several character
 * strings must say so (splitText), or the server will not find it.
 */
export function recordFields(type: string, keys: string[], rData: any): Record<string, string> {
  const out: Record<string, string> = {}
  for (const k of keys) out[k] = String(rData?.[k] ?? '')
  if (type === 'TXT' && rData?.splitText) out.splitText = 'true'
  return out
}

// /zones/records/update takes the current value under the usual name and the new one
// under these. A CNAME is the exception: a name has only one, so `cname` is the new value.
const NEW_NAME: Record<string, string> = {
  ipAddress: 'newIpAddress', nameServer: 'newNameServer', ptrName: 'newPtrName',
  preference: 'newPreference', exchange: 'newExchange', text: 'newText', splitText: 'newSplitText',
  priority: 'newPriority', weight: 'newWeight', port: 'newPort', target: 'newTarget',
  flags: 'newFlags', tag: 'newTag', value: 'newValue',
}

export interface RecordEdit {
  type: string
  /** Current and new full domain names. */
  domain: string; newDomain: string
  ttl: number
  current: Record<string, string>; next: Record<string, string>
  /** Carried over unchanged: the editor does not show them, and the API resets what is not sent. */
  disabled?: boolean; comments?: string | null; expiryTtl?: number
}

/** Parameters for one atomic /zones/records/update call (without the zone). */
export function updateParams(e: RecordEdit): Record<string, string | number | boolean> {
  const p: Record<string, string | number | boolean> = { domain: e.domain, type: e.type, ttl: e.ttl, disable: !!e.disabled }
  if (e.newDomain !== e.domain) p.newDomain = e.newDomain
  if (e.comments) p.comments = e.comments
  if (e.expiryTtl) p.expiryTtl = e.expiryTtl
  if (e.type === 'CNAME') { p.cname = e.next.cname ?? e.current.cname; return p }
  for (const [k, v] of Object.entries(e.current)) p[k] = v
  for (const [k, v] of Object.entries(e.next)) if (NEW_NAME[k] && v !== '') p[NEW_NAME[k]] = v
  return p
}
