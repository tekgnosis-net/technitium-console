// Server settings: turning the loaded settings into a form, the form into API
// parameters, and working out which parameters actually changed.
//
// Only changed parameters are saved. Sending everything back is not harmless: on a
// cluster secondary the server forwards every cluster-wide parameter it receives to the
// primary, so a full save would push that node's copy of all of them to the whole cluster.

const toList = (v: any): string => Array.isArray(v) ? v.join('\n') : (v || '')
const fromList = (s: string): string => s.split('\n').map(x => x.trim()).filter(Boolean).join(',')
const list = (v: any) => fromList(toList(v))

export type SettingsParams = Record<string, string | number | boolean | undefined>

/** The editable copy of what /settings/get returned. The API nests the proxy; the form is flat. */
export function toForm(data: any): any {
  const p = data?.proxy
  return {
    ...data,
    tsigKeys: (data?.tsigKeys || []).map((k: any) => ({ ...k })),
    proxyType: p?.type || 'None', proxyAddress: p?.address || '', proxyPort: p?.port || 0,
    proxyUsername: p?.username || '', proxyPassword: p?.password || '', proxyBypass: p?.bypass || [],
  }
}

/** Every parameter the Settings page manages, as /settings/set expects it. */
export function settingsParams(f: any): SettingsParams {
  const tsigKeys = (f.tsigKeys || []).filter((k: any) => k.keyName && k.sharedSecret)
    .map((k: any) => `${k.keyName}|${k.sharedSecret}|${k.algorithmName}`).join('|')
  return {
    dnsServerDomain: f.dnsServerDomain, defaultRecordTtl: f.defaultRecordTtl, udpPayloadSize: f.udpPayloadSize,
    preferIPv6: f.preferIPv6, dnssecValidation: f.dnssecValidation, serveStale: f.serveStale, serveStaleTtl: f.serveStaleTtl,
    dnsAppsEnableAutomaticUpdate: f.dnsAppsEnableAutomaticUpdate,
    enableLogging: f.enableLogging, logQueries: f.logQueries, useLocalTime: f.useLocalTime, maxLogFileDays: f.maxLogFileDays, maxStatFileDays: f.maxStatFileDays,
    proxyType: f.proxyType || 'None', proxyAddress: f.proxyAddress || '', proxyPort: f.proxyPort || 0,
    proxyUsername: f.proxyUsername || '', proxyPassword: f.proxyPassword || '', proxyBypass: list(f.proxyBypass),
    forwarderProtocol: f.forwarderProtocol, forwarders: list(f.forwarders), concurrentForwarding: f.concurrentForwarding, forwarderRetries: f.forwarderRetries, forwarderTimeout: f.forwarderTimeout,
    recursion: f.recursion, randomizeName: f.randomizeName, qnameMinimization: f.qnameMinimization, resolverRetries: f.resolverRetries, resolverTimeout: f.resolverTimeout, resolverConcurrency: f.resolverConcurrency, resolverMaxStackCount: f.resolverMaxStackCount,
    enableBlocking: f.enableBlocking, blockingType: f.blockingType, blockingAnswerTtl: f.blockingAnswerTtl, allowTxtBlockingReport: f.allowTxtBlockingReport,
    blockListUpdateIntervalHours: f.blockListUpdateIntervalHours, blockingBypassList: list(f.blockingBypassList), blockListUrls: list(f.blockListUrls),
    tsigKeys,
    // ---- Web service & HTTPS (lockout-risk) ----
    webServiceLocalAddresses: list(f.webServiceLocalAddresses),
    webServiceHttpPort: f.webServiceHttpPort, webServiceTlsPort: f.webServiceTlsPort,
    webServiceEnableTls: f.webServiceEnableTls, webServiceEnableHttp3: f.webServiceEnableHttp3,
    webServiceHttpToTlsRedirect: f.webServiceHttpToTlsRedirect, webServiceUseSelfSignedTlsCertificate: f.webServiceUseSelfSignedTlsCertificate,
    webServiceTlsCertificatePath: f.webServiceTlsCertificatePath || '', webServiceTlsCertificatePassword: f.webServiceTlsCertificatePassword || '',
    webServiceReverseProxyAddresses: list(f.webServiceReverseProxyAddresses), webServiceRealIpHeader: f.webServiceRealIpHeader || '',
    // ---- DNS listen endpoints (lockout-risk) ----
    dnsServerLocalEndPoints: list(f.dnsServerLocalEndPoints),
    dnsServerIPv4SourceAddresses: list(f.dnsServerIPv4SourceAddresses),
    dnsServerIPv6SourceAddresses: list(f.dnsServerIPv6SourceAddresses),
    // ---- Optional protocols (DoT / DoH / DoQ) ----
    enableDnsOverTls: f.enableDnsOverTls, enableDnsOverHttps: f.enableDnsOverHttps, enableDnsOverHttp3: f.enableDnsOverHttp3,
    enableDnsOverQuic: f.enableDnsOverQuic, enableDnsOverHttp: f.enableDnsOverHttp,
    enableDnsOverUdpProxy: f.enableDnsOverUdpProxy, enableDnsOverTcpProxy: f.enableDnsOverTcpProxy,
    dnsOverTlsPort: f.dnsOverTlsPort, dnsOverHttpsPort: f.dnsOverHttpsPort, dnsOverQuicPort: f.dnsOverQuicPort,
    dnsOverHttpPort: f.dnsOverHttpPort, dnsOverUdpProxyPort: f.dnsOverUdpProxyPort, dnsOverTcpProxyPort: f.dnsOverTcpProxyPort,
    dnsTlsCertificatePath: f.dnsTlsCertificatePath || '', dnsTlsCertificatePassword: f.dnsTlsCertificatePassword || '',
    dnsReverseProxyNetworkACL: list(f.dnsReverseProxyNetworkACL), dnsOverHttpRealIpHeader: f.dnsOverHttpRealIpHeader || '',
  }
}

// Parameters the server only reads together: when one of a group changes, all are sent.
// (It reads the proxy fields only when proxyType is present, forwarderProtocol only with
// forwarders, and a certificate password only with its path.)
const GROUPS: string[][] = [
  ['proxyType', 'proxyAddress', 'proxyPort', 'proxyUsername', 'proxyPassword', 'proxyBypass'],
  ['forwarders', 'forwarderProtocol'],
  ['webServiceTlsCertificatePath', 'webServiceTlsCertificatePassword'],
  ['dnsTlsCertificatePath', 'dnsTlsCertificatePassword'],
]

// Lists: the server takes "false" as "empty this list".
const LISTS = new Set([
  'forwarders', 'tsigKeys', 'blockListUrls', 'blockingBypassList', 'webServiceLocalAddresses', 'webServiceReverseProxyAddresses',
  'dnsServerLocalEndPoints', 'dnsServerIPv4SourceAddresses', 'dnsServerIPv6SourceAddresses', 'dnsReverseProxyNetworkACL',
])
// Text the server accepts as empty: a blank certificate path removes the certificate, a blank
// web service real-IP header goes back to the default (X-Real-IP), a blank DNS-over-HTTP
// real-IP header is stored as blank.
const CLEARABLE = new Set(['webServiceTlsCertificatePath', 'dnsTlsCertificatePath', 'webServiceRealIpHeader', 'dnsOverHttpRealIpHeader'])
// Text the server silently ignores when blank; the form refuses it instead of pretending to save.
const REQUIRED: Record<string, string> = { dnsServerDomain: 'Server domain cannot be blank.' }

/** Why the form cannot be saved as it stands, or '' when it can. */
export function settingsError(before: SettingsParams, after: SettingsParams): string {
  for (const k of changedKeys(before, after)) if (REQUIRED[k] && norm(after[k]).trim() === '') return REQUIRED[k]
  return ''
}

const norm = (v: unknown) => v === undefined || v === null ? '' : String(v)

/** Names of the parameters whose value differs between the loaded settings and the form. */
export function changedKeys(before: SettingsParams, after: SettingsParams): string[] {
  return Object.keys(after).filter(k => norm(before[k]) !== norm(after[k]))
}

/**
 * The parameters to send to /settings/set: the changed ones, plus the unchanged members
 * of any group one of them belongs to. Returns {} when nothing changed.
 */
export function changedSettings(before: SettingsParams, after: SettingsParams): Record<string, string> {
  const changed = new Set(changedKeys(before, after))
  const keys = new Set(changed)
  for (const g of GROUPS) if (g.some(k => changed.has(k))) g.forEach(k => keys.add(k))

  const out: Record<string, string> = {}
  for (const k of keys) {
    const v = norm(after[k])
    if (v !== '') out[k] = v
    else if (!changed.has(k)) continue           // an empty companion: leave it out
    else if (LISTS.has(k)) out[k] = 'false'      // a list the user emptied
    else if (CLEARABLE.has(k)) out[k] = ''       // text the server accepts as blank
    // any other blanked text is left out: the server has no "unset" for it (see REQUIRED)
  }
  return out
}
