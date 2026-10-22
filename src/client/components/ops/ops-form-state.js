/**
 * Remember ops-center choices (dropdowns, paths, switches) across restarts.
 * Result text, loading flags, and passwords stay out of this store.
 */

import { useCallback, useState } from 'react'

function readBag () {
  const bag = window.store?.opsUiState
  return bag && typeof bag === 'object' ? bag : {}
}

export function readOpsField (key, fallback) {
  const saved = readBag()[key]
  return saved === undefined ? fallback : saved
}

export function writeOpsField (key, value) {
  const bag = {
    ...readBag(),
    [key]: value
  }
  window.store.opsUiState = bag
  if (key === 'opsCenterTab') {
    window.store.opsCenterTab = value
  }
  return value
}

export function useOpsState (key, initial) {
  const [value, setValue] = useState(() => {
    const fallback = typeof initial === 'function' ? initial() : initial
    return readOpsField(key, fallback)
  })
  const set = useCallback((next) => {
    setValue(prev => {
      const resolved = typeof next === 'function' ? next(prev) : next
      writeOpsField(key, resolved)
      return resolved
    })
  }, [key])
  return [value, set]
}
