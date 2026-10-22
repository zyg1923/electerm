/**
 * Create a TextDecoder that never throws on unsupported labels.
 * Some Encoding Standard labels (e.g. iso-2022-kr) are rejected by Chromium;
 * throwing mid-switch left the terminal encode stuck / Select uncontrolled.
 */
export function normalizeEncodeLabel (label) {
  const raw = String(label || 'utf-8').trim().toLowerCase()
  return raw || 'utf-8'
}

export function createSafeTextDecoder (label = 'utf-8') {
  const name = normalizeEncodeLabel(label)
  try {
    return {
      decoder: new TextDecoder(name, { fatal: false }),
      label: name,
      ok: true
    }
  } catch (e) {
    try {
      return {
        decoder: new TextDecoder('utf-8', { fatal: false }),
        label: 'utf-8',
        ok: false,
        error: e
      }
    } catch (e2) {
      return {
        decoder: new TextDecoder(),
        label: 'utf-8',
        ok: false,
        error: e2
      }
    }
  }
}
