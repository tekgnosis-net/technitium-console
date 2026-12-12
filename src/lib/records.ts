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

export interface RecordOps {
  add: () => Promise<unknown>
  remove: () => Promise<unknown>
  restore: () => Promise<unknown>
}

/**
 * Replace a record: remove the old one, add the new one, and put the old one back if
 * the add is refused, so a rejected edit does not lose the record.
 * Throws the add error; its message says whether the original was restored.
 */
export async function replaceRecord(ops: RecordOps): Promise<void> {
  await ops.remove()
  try {
    await ops.add()
  } catch (e: any) {
    const why = e?.message || 'the server refused the new record'
    try { await ops.restore() } catch (r: any) {
      throw new Error(`Update failed (${why}) and the original record could not be restored (${r?.message || 'unknown error'}). Re-create it by hand.`)
    }
    throw new Error(`Update failed (${why}). The original record was restored.`)
  }
}
