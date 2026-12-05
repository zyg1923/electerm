export const SPEED_IDLE_MS = 1500

export function nameHitsQuery (item, query) {
  if (!query || !item || item.isParent || item.isEmpty) {
    return false
  }
  return String(item.name || '').toLowerCase().includes(query.toLowerCase())
}

/**
 * F2 → rename the currently selected file/folder.
 * @param {KeyboardEvent} event
 * @param {() => { doRename?: Function, state?: { file?: object } } | null} getFileInst
 * @returns {boolean} whether the key was handled
 */
export function handleRenameKey (event, getFileInst) {
  if (event.key !== 'F2') {
    return false
  }
  if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing) {
    return false
  }
  const tag = event.target?.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || event.target?.isContentEditable) {
    return false
  }
  event.preventDefault()
  event.stopPropagation()
  const inst = typeof getFileInst === 'function' ? getFileInst() : null
  const file = inst?.state?.file || inst?.props?.file
  if (!inst?.doRename || !file || file.isParent || file.isEmpty) {
    return true
  }
  inst.doRename()
  return true
}

export function handleSpeedKey (event, query, setQuery) {
  if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing) {
    return false
  }
  const tag = event.target?.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || event.target?.isContentEditable) {
    return false
  }
  if (event.key === 'Escape') {
    if (!query) {
      return false
    }
    event.preventDefault()
    event.stopPropagation()
    setQuery('')
    return true
  }
  if (event.key === 'Backspace') {
    if (!query) {
      return false
    }
    event.preventDefault()
    event.stopPropagation()
    setQuery(query.slice(0, -1))
    return true
  }
  if (event.key.length !== 1) {
    return false
  }
  event.preventDefault()
  event.stopPropagation()
  setQuery(query + event.key)
  return true
}
