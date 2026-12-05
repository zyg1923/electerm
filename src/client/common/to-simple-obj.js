/**
 * Convert manate Proxies / reactive graphs into plain JSON data for
 * Electron contextBridge + IPC. Structured clone rejects Proxies/functions
 * with "An object could not be cloned."
 *
 * Never fall back to lodash cloneDeep — it keeps function references.
 */

function sanitize (src, seen) {
  if (src == null) return src
  const t = typeof src
  if (t === 'string' || t === 'number' || t === 'boolean') return src
  if (t === 'bigint') return String(src)
  if (t === 'function' || t === 'symbol' || t === 'undefined') return undefined
  if (t !== 'object') return undefined

  if (seen.has(src)) return null
  seen.add(src)

  if (Array.isArray(src)) {
    return src.map((v) => {
      const next = sanitize(v, seen)
      return next === undefined ? null : next
    })
  }

  // Date / common scalars
  if (src instanceof Date) {
    return src.toISOString()
  }

  const out = {}
  let keys
  try {
    keys = Reflect.ownKeys(src)
  } catch (_) {
    return null
  }
  for (const key of keys) {
    if (typeof key === 'symbol') continue
    let v
    try {
      v = src[key]
    } catch (_) {
      continue
    }
    if (typeof v === 'function' || typeof v === 'symbol' || typeof v === 'undefined') {
      continue
    }
    const next = sanitize(v, seen)
    if (next !== undefined) {
      out[key] = next
    }
  }
  return out
}

export default function toSimpleObj (obj) {
  if (obj == null || typeof obj !== 'object') {
    return obj
  }
  try {
    return JSON.parse(JSON.stringify(obj))
  } catch (_) {
    return sanitize(obj, new WeakSet())
  }
}
