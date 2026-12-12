import { describe, it, expect } from 'vitest'
import { qualifyName, recordFields, updateParams } from '../records'

describe('qualifyName', () => {
  it('maps @ and empty to the zone apex', () => {
    expect(qualifyName('@', 'example.com')).toBe('example.com')
    expect(qualifyName('  ', 'example.com')).toBe('example.com')
  })
  it('appends the zone to a relative name', () => {
    expect(qualifyName('www', 'example.com')).toBe('www.example.com')
    expect(qualifyName('a.b', 'example.com')).toBe('a.b.example.com')
  })
  it('leaves a name that is already inside the zone alone', () => {
    expect(qualifyName('www.example.com', 'example.com')).toBe('www.example.com')
    expect(qualifyName('WWW.Example.COM.', 'example.com')).toBe('WWW.Example.COM')
    expect(qualifyName('example.com', 'example.com')).toBe('example.com')
  })
  it('does not mistake a name that merely ends with the zone text', () => {
    expect(qualifyName('notexample.com', 'example.com')).toBe('notexample.com.example.com')
  })
})

describe('recordFields', () => {
  it('reads the editable fields as strings, keeping zeros', () => {
    expect(recordFields('MX', ['preference', 'exchange'], { preference: 0, exchange: 'mx.example.com' })).toEqual({ preference: '0', exchange: 'mx.example.com' })
  })
  it('marks a TXT record stored as several character strings', () => {
    expect(recordFields('TXT', ['text'], { text: 'v=DKIM1; p=abc', splitText: true })).toEqual({ text: 'v=DKIM1; p=abc', splitText: 'true' })
    expect(recordFields('TXT', ['text'], { text: 'hello', splitText: false })).toEqual({ text: 'hello' })
  })
})

describe('updateParams', () => {
  const base = { type: 'A', domain: 'www.example.com', newDomain: 'www.example.com', ttl: 300, current: { ipAddress: '10.0.0.1' }, next: { ipAddress: '10.0.0.2' } }
  it('sends the current value and the new one under its own name', () => {
    expect(updateParams(base)).toEqual({ domain: 'www.example.com', type: 'A', ttl: 300, disable: false, ipAddress: '10.0.0.1', newIpAddress: '10.0.0.2' })
  })
  it('renames only when the name changed', () => {
    expect(updateParams({ ...base, newDomain: 'web.example.com' }).newDomain).toBe('web.example.com')
    expect('newDomain' in updateParams(base)).toBe(false)
  })
  it('keeps a disabled record disabled, with its comment and expiry', () => {
    const p = updateParams({ ...base, disabled: true, comments: 'printer', expiryTtl: 86400 })
    expect([p.disable, p.comments, p.expiryTtl]).toEqual([true, 'printer', 86400])
  })
  it('maps multi-field records', () => {
    const p = updateParams({ type: 'MX', domain: 'example.com', newDomain: 'example.com', ttl: 3600, current: { preference: '10', exchange: 'a.example.com' }, next: { preference: '20', exchange: 'b.example.com' } })
    expect(p).toMatchObject({ preference: '10', exchange: 'a.example.com', newPreference: '20', newExchange: 'b.example.com' })
  })
  it('carries the split flag of a long TXT record', () => {
    const p = updateParams({ type: 'TXT', domain: 'k._domainkey.example.com', newDomain: 'k._domainkey.example.com', ttl: 3600, current: { text: 'old', splitText: 'true' }, next: { text: 'new', splitText: 'true' } })
    expect(p).toMatchObject({ text: 'old', splitText: 'true', newText: 'new', newSplitText: 'true' })
  })
  it('sends a CNAME as its single new value', () => {
    const p = updateParams({ type: 'CNAME', domain: 'www.example.com', newDomain: 'www.example.com', ttl: 300, current: { cname: 'a.example.net' }, next: { cname: 'b.example.net' } })
    expect(p.cname).toBe('b.example.net')
    expect('newCname' in p).toBe(false)
  })
})
