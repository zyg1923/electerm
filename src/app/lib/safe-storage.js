/**
 * Safe storage wrapper using Electron's safeStorage API.
 * Provides OS-level encryption:
 *   - macOS:   Keychain
 *   - Windows: DPAPI (Data Protection API, bound to current user account)
 *   - Linux:   libsecret / gnome-keyring (falls back to an internal key)
 *
 * Encrypted values are stored as base64 strings prefixed with SAFE_PREFIX so
 * they can be distinguished from plain-text or legacy-encrypted values.
 */

const SAFE_PREFIX = 'v2:safe:'

let _ss = null
let _decryptFailLogged = 0

function getSS () {
  if (_ss === null) {
    try {
      const { safeStorage } = require('electron')
      _ss = safeStorage
    } catch (_) {
      _ss = undefined
    }
  }
  return _ss
}

/**
 * Encrypt a string using the OS-level secure storage.
 * Returns the original string unchanged when safeStorage is unavailable.
 * @param {string} str
 * @returns {string}
 */
exports.safeEncrypt = function (str) {
  if (typeof str !== 'string' || !str) return str
  const ss = getSS()
  if (!ss) return str
  try {
    const buf = ss.encryptString(str)
    return SAFE_PREFIX + buf.toString('base64')
  } catch (e) {
    if (_decryptFailLogged < 1) {
      console.error('[safe-storage] encrypt error:', e.message)
    }
    return str
  }
}

/**
 * Decrypt a string that was encrypted with safeEncrypt.
 * On failure returns `null` (do not return ciphertext — callers would JSON.parse it).
 * @param {string} str
 * @returns {string|null}
 */
exports.safeDecrypt = function (str) {
  if (typeof str !== 'string' || !str) return str
  if (!str.startsWith(SAFE_PREFIX)) return str
  const ss = getSS()
  if (!ss) return null
  try {
    const base64 = str.slice(SAFE_PREFIX.length)
    const buf = Buffer.from(base64, 'base64')
    return ss.decryptString(buf)
  } catch (e) {
    _decryptFailLogged += 1
    if (_decryptFailLogged <= 3) {
      console.error('[safe-storage] decrypt error:', e.message)
    } else if (_decryptFailLogged === 4) {
      console.error('[safe-storage] further decrypt errors suppressed')
    }
    return null
  }
}

exports.SAFE_PREFIX = SAFE_PREFIX
