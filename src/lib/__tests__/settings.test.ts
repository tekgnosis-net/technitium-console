import { describe, it, expect } from 'vitest'
import { settingsError } from '../settings'
import { toForm, settingsParams, changedSettings, changedKeys } from '../settings'

const loaded = {
  dnsServerDomain: 'ns2.cluster.example', defaultRecordTtl: 3600, preferIPv6: false, enableBlocking: true,
  forwarders: ['1.1.1.1', '9.9.9.9'], forwarderProtocol: 'Udp',
  blockListUrls: ['https://a.example/list.txt', 'https://b.example/list.txt'],
  tsigKeys: [{ keyName: 'k1', sharedSecret: 'c2VjcmV0', algorithmName: 'hmac-sha256' }],
  webServiceTlsCertificatePath: '/etc/dns/cert.pfx', webServiceTlsCertificatePassword: '************',
  proxy: { type: 'Socks5', address: '10.0.0.9', port: 1080, username: 'u', password: 'p', bypass: ['127.0.0.0/8', 'localhost'] },
}
const diff = (edit: (f: any) => void) => {
  const f = toForm(loaded)
  edit(f)
  return changedSettings(settingsParams(toForm(loaded)), settingsParams(f))
}

describe('toForm', () => {
  it('flattens the nested proxy so the form shows the configured one', () => {
    const f = toForm(loaded)
    expect([f.proxyType, f.proxyAddress, f.proxyPort, f.proxyUsername]).toEqual(['Socks5', '10.0.0.9', 1080, 'u'])
  })
  it('shows no proxy when none is configured', () => {
    expect(toForm({}).proxyType).toBe('None')
  })
  it('copies TSIG keys so edits do not touch the loaded data', () => {
    const f = toForm(loaded)
    f.tsigKeys[0].keyName = 'changed'
    expect(loaded.tsigKeys[0].keyName).toBe('k1')
  })
})

describe('changedSettings', () => {
  it('sends nothing when nothing was edited', () => {
    expect(diff(() => {})).toEqual({})
  })
  it('sends only the field that changed', () => {
    expect(diff(f => { f.defaultRecordTtl = 300 })).toEqual({ defaultRecordTtl: '300' })
    expect(diff(f => { f.enableBlocking = false })).toEqual({ enableBlocking: 'false' })
  })
  it('does not treat a number typed back as text as a change', () => {
    expect(diff(f => { f.defaultRecordTtl = '3600' })).toEqual({})
  })
  it('sends a list the user edited, and "false" for one they emptied', () => {
    expect(diff(f => { f.blockListUrls = 'https://a.example/list.txt' })).toEqual({ blockListUrls: 'https://a.example/list.txt' })
    expect(diff(f => { f.blockListUrls = '' })).toEqual({ blockListUrls: 'false' })
  })
  it('sends the forwarders with their protocol when either changes', () => {
    expect(diff(f => { f.forwarderProtocol = 'Tls' })).toEqual({ forwarderProtocol: 'Tls', forwarders: '1.1.1.1,9.9.9.9' })
    expect(diff(f => { f.forwarders = '' })).toEqual({ forwarders: 'false', forwarderProtocol: 'Udp' })
  })
  it('sends the whole proxy, bypass list included, when one proxy field changes', () => {
    expect(diff(f => { f.proxyPort = 1081 })).toEqual({
      proxyType: 'Socks5', proxyAddress: '10.0.0.9', proxyPort: '1081', proxyUsername: 'u', proxyPassword: 'p', proxyBypass: '127.0.0.0/8,localhost',
    })
  })
  it('never sends an empty proxy username, which would create blank credentials', () => {
    const out = diff(f => { f.proxyUsername = ''; f.proxyPassword = '' })
    expect(out.proxyType).toBe('Socks5')
    expect('proxyUsername' in out).toBe(false)
    expect('proxyPassword' in out).toBe(false)
  })
  it('leaves an untouched proxy alone when something else changes', () => {
    expect(Object.keys(diff(f => { f.preferIPv6 = true }))).toEqual(['preferIPv6'])
  })
  it('sends a certificate path with its (masked) password, and empty to remove it', () => {
    expect(diff(f => { f.webServiceTlsCertificatePath = '/etc/dns/new.pfx' })).toEqual({
      webServiceTlsCertificatePath: '/etc/dns/new.pfx', webServiceTlsCertificatePassword: '************',
    })
    expect(diff(f => { f.webServiceTlsCertificatePath = '' })).toEqual({
      webServiceTlsCertificatePath: '', webServiceTlsCertificatePassword: '************',
    })
  })
  it('sends TSIG keys only when they change', () => {
    expect(diff(f => { f.tsigKeys[0].algorithmName = 'hmac-sha512' })).toEqual({ tsigKeys: 'k1|c2VjcmV0|hmac-sha512' })
    expect(diff(f => { f.tsigKeys = [] })).toEqual({ tsigKeys: 'false' })
  })
  it('ignores a blanked plain text field, for which the server has no unset', () => {
    expect(diff(f => { f.dnsServerDomain = '' })).toEqual({})
  })
})

describe('changedKeys', () => {
  it('lists what the user changed, without group companions', () => {
    const f = toForm(loaded); f.proxyPort = 1081; f.preferIPv6 = true
    expect(changedKeys(settingsParams(toForm(loaded)), settingsParams(f)).sort()).toEqual(['preferIPv6', 'proxyPort'])
  })
})

describe('blanked text', () => {
  const before = { dnsServerDomain: 'ns1.example', webServiceRealIpHeader: 'X-Forwarded-For', dnsOverHttpRealIpHeader: 'X-Real-IP', defaultRecordTtl: '3600' }
  it('sends a blank real-IP header, which the server takes as "default" or "none"', () => {
    expect(changedSettings(before, { ...before, webServiceRealIpHeader: '' })).toEqual({ webServiceRealIpHeader: '' })
    expect(changedSettings(before, { ...before, dnsOverHttpRealIpHeader: '' })).toEqual({ dnsOverHttpRealIpHeader: '' })
  })
  it('refuses a blank server domain, which the server would silently ignore', () => {
    expect(settingsError(before, { ...before, dnsServerDomain: '  ' })).toMatch(/Server domain/)
    expect(settingsError(before, { ...before, dnsServerDomain: 'ns9.example' })).toBe('')
    expect(settingsError(before, { ...before })).toBe('')
  })
})
