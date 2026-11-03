/**
 * Resolve a file entry's symlink target to an absolute path.
 */

import resolve, { osResolve, normalizeWinLocalPath } from './resolve'
import normalizeRemotePath from './normalize-remote-path'
import { typeMap } from './constants'

/**
 * @param {{ path?: string, target?: string, type?: string }} file
 * @returns {string}
 */
export function resolveSymlinkAbsolute (file) {
  const target = String(file?.target || '').trim()
  if (!target) {
    return ''
  }
  const parent = file?.path || ''
  const isLocal = file?.type === typeMap.local
  if (isLocal) {
    if (/^[a-zA-Z]:/.test(target) || target.startsWith('\\\\') || target.startsWith('/')) {
      return normalizeWinLocalPath(target) || target
    }
    return normalizeWinLocalPath(osResolve(parent, target)) || osResolve(parent, target)
  }
  if (target.startsWith('/')) {
    return normalizeRemotePath(target) || target
  }
  const joined = resolve(parent || '/', target)
  return normalizeRemotePath(joined) || joined
}

/**
 * Directory to open for a symlink: target itself if dir link, else parent of target file.
 * @param {{ isDirectory?: boolean, path?: string, target?: string, type?: string }} file
 * @returns {string}
 */
export function resolveSymlinkOpenPath (file) {
  const abs = resolveSymlinkAbsolute(file)
  if (!abs) {
    return ''
  }
  if (file?.isDirectory) {
    return abs
  }
  const isLocal = file?.type === typeMap.local
  if (isLocal) {
    return normalizeWinLocalPath(osResolve(abs, '..')) || osResolve(abs, '..')
  }
  return normalizeRemotePath(resolve(abs, '..')) || resolve(abs, '..')
}

export function isSymlinkFile (file) {
  return !!(file && (file.isSymbolicLink || file.isSymbol) && !file.isParent && !file.isEmpty)
}
