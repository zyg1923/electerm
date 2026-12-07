/**
 * Electron safeStorage on Windows: Local State holds an AES-256 key wrapped
 * with DPAPI. Payloads are Chromium "v10" AES-GCM. Same user can unwrap them.
 */

const fs = require('fs')
const path = require('path')
const crypto = require('crypto')
const { execFileSync } = require('child_process')

const V10 = Buffer.from('v10')
const NONCE_LEN = 12
const TAG_LEN = 16

let cachedKeys = null

function appDataDir () {
  return process.env.APPDATA || path.join(require('os').homedir(), 'AppData', 'Roaming')
}

function keyFiles () {
  const root = appDataDir()
  // Dev Electron locks userData to "Electron" before app.setName('electerm').
  // Packaged builds use the electerm profile. Try both.
  return [
    path.join(root, 'Electron', 'Local State'),
    path.join(root, 'electerm', 'Local State')
  ]
}

function unprotectDpapi (blob) {
  const b64 = blob.toString('base64')
  const ps = [
    'Add-Type -AssemblyName System.Security',
    `$in = [Convert]::FromBase64String('${b64}')`,
    '$out = [System.Security.Cryptography.ProtectedData]::Unprotect($in, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)',
    '[Convert]::ToBase64String($out)'
  ].join('; ')
  const out = execFileSync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', ps],
    { encoding: 'utf8', windowsHide: true }
  )
  return Buffer.from(String(out).trim(), 'base64')
}

function readAesKey (file) {
  const parsed = JSON.parse(fs.readFileSync(file, 'utf8'))
  const wrapped = Buffer.from(parsed.os_crypt.encrypted_key, 'base64')
  if (wrapped.subarray(0, 5).toString() !== 'DPAPI') {
    throw new Error('os_crypt key is not DPAPI')
  }
  const key = unprotectDpapi(wrapped.subarray(5))
  if (key.length !== 32) {
    throw new Error('unexpected safeStorage key length ' + key.length)
  }
  return key
}

function candidateKeys () {
  if (cachedKeys) return cachedKeys
  const keys = []
  for (const file of keyFiles()) {
    if (!fs.existsSync(file)) continue
    try {
      keys.push(readAesKey(file))
    } catch (_) {}
  }
  if (!keys.length) throw new Error('no safeStorage key')
  cachedKeys = keys
  return keys
}

function gcmDecrypt (key, input) {
  const nonce = input.subarray(3, 3 + NONCE_LEN)
  const body = input.subarray(3 + NONCE_LEN)
  const data = body.subarray(0, body.length - TAG_LEN)
  const tag = body.subarray(body.length - TAG_LEN)
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, nonce)
  decipher.setAuthTag(tag)
  return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8')
}

function decryptBuffer (buf) {
  const input = Buffer.isBuffer(buf) ? buf : Buffer.from(buf)
  if (input.subarray(0, 3).equals(V10)) {
    const keys = candidateKeys()
    let lastErr
    for (const key of keys) {
      try {
        return gcmDecrypt(key, input)
      } catch (e) {
        lastErr = e
      }
    }
    throw lastErr
  }
  return unprotectDpapi(input).toString('utf8')
}

function encryptString (plain) {
  const key = candidateKeys()[0]
  const nonce = crypto.randomBytes(NONCE_LEN)
  const cipher = crypto.createCipheriv('aes-256-gcm', key, nonce)
  const enc = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return Buffer.concat([V10, nonce, enc, tag])
}

module.exports = {
  isEncryptionAvailable () {
    try {
      candidateKeys()
      return true
    } catch (e) {
      return false
    }
  },
  encryptString,
  decryptString: decryptBuffer
}
