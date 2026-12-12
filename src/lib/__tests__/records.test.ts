import { describe, it, expect, vi } from 'vitest'
import { qualifyName, replaceRecord } from '../records'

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

describe('replaceRecord', () => {
  const ok = () => vi.fn().mockResolvedValue(undefined)
  const bad = (m: string) => vi.fn().mockRejectedValue(new Error(m))

  it('removes then adds, and does not restore on success', async () => {
    const ops = { remove: ok(), add: ok(), restore: ok() }
    await replaceRecord(ops)
    expect(ops.remove).toHaveBeenCalledOnce()
    expect(ops.add).toHaveBeenCalledOnce()
    expect(ops.restore).not.toHaveBeenCalled()
  })
  it('does not add when the remove fails', async () => {
    const ops = { remove: bad('no such record'), add: ok(), restore: ok() }
    await expect(replaceRecord(ops)).rejects.toThrow('no such record')
    expect(ops.add).not.toHaveBeenCalled()
  })
  it('restores the original when the add is refused', async () => {
    const ops = { remove: ok(), add: bad('invalid IP'), restore: ok() }
    await expect(replaceRecord(ops)).rejects.toThrow(/invalid IP.*original record was restored/)
    expect(ops.restore).toHaveBeenCalledOnce()
  })
  it('says so when the restore fails too', async () => {
    const ops = { remove: ok(), add: bad('invalid IP'), restore: bad('timeout') }
    await expect(replaceRecord(ops)).rejects.toThrow(/could not be restored \(timeout\)/)
  })
})
