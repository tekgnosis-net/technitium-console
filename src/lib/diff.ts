// "Send only what changed" for the save endpoints.
//
// The Technitium API reads a missing parameter as "leave this alone" and an empty one as
// "clear this". Forms therefore compare what was loaded with what is on screen and send
// the difference; sending everything back, or dropping every empty value, gets both wrong.

export type ParamMap = Record<string, string | number | boolean | undefined | null>

const norm = (v: unknown) => v === undefined || v === null ? '' : String(v)

/**
 * The parameters of `after` whose value differs from `before`.
 * A value changed to empty is sent as '' only for the names in `clearable` (the ones the
 * server is known to accept empty for); any other emptied value is left out.
 */
export function changedParams(before: ParamMap, after: ParamMap, clearable: ReadonlySet<string> = new Set()): Record<string, string> {
  const out: Record<string, string> = {}
  for (const k of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const b = norm(before[k]), a = norm(after[k])
    if (a === b) continue
    if (a !== '' || clearable.has(k)) out[k] = a
  }
  return out
}
