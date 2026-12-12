import { describe, it, expect } from 'vitest'
import { changedParams } from '../diff'
import { scopeParams, changedScopeParams, newScopeParams, ScopeTables } from '../dhcp'
import { changedZoneOptions, ZoneOptionsForm } from '../zoneOptions'
import { changedSso, scopeParam } from '../sso'

describe('changedParams', () => {
  it('returns only what differs, comparing as text', () => {
    expect(changedParams({ a: 1, b: 'x', c: true }, { a: '1', b: 'y', c: true })).toEqual({ b: 'y' })
  })
  it('sends an emptied value only when the name is clearable', () => {
    expect(changedParams({ a: 'x', b: 'y' }, { a: '', b: '' }, new Set(['a']))).toEqual({ a: '' })
  })
  it('ignores a parameter that disappeared', () => {
    expect(changedParams({ a: 'x', gone: 'y' }, { a: 'x' })).toEqual({})
  })
})

describe('DHCP scope', () => {
  const form = {
    startingAddress: '10.0.0.10', endingAddress: '10.0.0.200', subnetMask: '255.255.255.0',
    leaseTimeDays: '1', leaseTimeHours: '0', leaseTimeMinutes: '0', offerDelayTime: '0',
    pingCheckEnabled: false, pingCheckTimeout: '1000', pingCheckRetries: '2',
    domainName: 'lan.example', domainSearchList: 'lan.example, example', dnsUpdates: true, dnsOverwriteForDynamicLease: false,
    dnsTtl: '900', useThisDnsServer: false, dnsServers: '10.0.0.2, 10.0.0.3', routerAddress: '10.0.0.1',
    winsServers: '', ntpServers: '', ntpServerDomainNames: '', serverAddress: '', serverHostName: '', bootFileName: '',
    capwapAcIpAddresses: '', tftpServerAddresses: '',
    allowOnlyReservedLeases: false, blockLocallyAdministeredMacAddresses: false, ignoreClientIdentifierOption: false,
  }
  const tables: ScopeTables = {
    staticRoutes: [], exclusions: [], vendorInfo: [], genericOptions: [],
    reservedLeases: [{ hostName: 'printer', hardwareAddress: 'AA-BB-CC-DD-EE-FF', address: '10.0.0.50', comments: 'hall' }],
  }
  const loaded = scopeParams(form, tables)

  it('sends nothing for an untouched scope', () => {
    expect(changedScopeParams(loaded, scopeParams({ ...form }, tables))).toEqual({})
  })
  it('sends only the option that changed', () => {
    expect(changedScopeParams(loaded, scopeParams({ ...form, leaseTimeDays: '7' }, tables))).toEqual({ leaseTimeDays: '7' })
  })
  it('sends a cleared option as empty, which is how the server clears it', () => {
    expect(changedScopeParams(loaded, scopeParams({ ...form, routerAddress: '' }, tables))).toEqual({ routerAddress: '' })
  })
  it('sends an empty table when the last reservation is removed', () => {
    expect(changedScopeParams(loaded, scopeParams(form, { ...tables, reservedLeases: [] }))).toEqual({ reservedLeases: '' })
  })
  it('keeps an empty host name cell so the columns stay aligned', () => {
    const t = { ...tables, reservedLeases: [{ hostName: '', hardwareAddress: 'AA-BB-CC-DD-EE-FF', address: '10.0.0.50', comments: '' }] }
    expect(scopeParams(form, t).reservedLeases).toBe('|AA-BB-CC-DD-EE-FF|10.0.0.50|')
  })
  it('clears the DNS servers when "use this DNS server" is switched on', () => {
    expect(changedScopeParams(loaded, scopeParams({ ...form, useThisDnsServer: true }, tables))).toEqual({ useThisDnsServer: 'true', dnsServers: '' })
  })
  it('sends every option that has a value for a new scope, and no empty ones', () => {
    const p = newScopeParams(loaded)
    expect(p.startingAddress).toBe('10.0.0.10')
    expect(p.pingCheckEnabled).toBe('false')
    expect('winsServers' in p).toBe(false)
  })
})

describe('zone options', () => {
  const loaded: ZoneOptionsForm = {
    queryAccess: 'Allow', queryAcl: '', zoneTransfer: 'Deny', transferAcl: '', transferKeys: [],
    notify: 'None', notifyNs: '', update: 'Deny', updateAcl: '', policies: [], catalog: 'cluster-catalog.example',
  }
  it('sends nothing when nothing was edited', () => {
    expect(changedZoneOptions('Primary', loaded, { ...loaded })).toEqual({})
  })
  it('sends only the edited option', () => {
    expect(changedZoneOptions('Primary', loaded, { ...loaded, zoneTransfer: 'Allow' })).toEqual({ zoneTransfer: 'Allow' })
  })
  it('sends an empty catalog to take the zone out of its catalog', () => {
    expect(changedZoneOptions('Primary', loaded, { ...loaded, catalog: '' })).toEqual({ catalog: '' })
  })
  it('sends the ACL with the mode that uses it', () => {
    expect(changedZoneOptions('Primary', loaded, { ...loaded, queryAccess: 'UseSpecifiedNetworkACL', queryAcl: '10.0.0.0/8\n!10.1.0.0/16' }))
      .toEqual({ queryAccess: 'UseSpecifiedNetworkACL', queryAccessNetworkACL: '10.0.0.0/8,!10.1.0.0/16' })
  })
  it('leaves out options the zone type does not have', () => {
    expect(changedZoneOptions('Stub', loaded, { ...loaded, zoneTransfer: 'Allow', update: 'Allow' })).toEqual({})
  })
})

describe('SSO', () => {
  const loaded = { ssoEnabled: true, ssoAuthority: 'https://idp.example', ssoClientId: 'dns', ssoClientSecret: '************', ssoScopes: ['openid', 'profile', 'email'], ssoAllowSignup: false }
  it('joins scopes with "|", whatever the user typed between them', () => {
    expect(scopeParam(['openid', ' profile', ''])).toBe('openid|profile')
    expect(scopeParam('openid, profile email')).toBe('openid|profile|email')
  })
  it('sends nothing when nothing was edited, so the web service is not restarted', () => {
    expect(changedSso(loaded, { ...loaded })).toEqual({})
  })
  it('sends only the edited field, and never the masked secret', () => {
    expect(changedSso(loaded, { ...loaded, ssoAllowSignup: true })).toEqual({ ssoAllowSignup: 'true' })
    expect(changedSso(loaded, { ...loaded, ssoScopes: ['openid', 'groups'] })).toEqual({ ssoScopes: 'openid|groups' })
  })
})
