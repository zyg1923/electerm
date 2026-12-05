/**
 * Preload for the session child when it is plain Node (Tauri sidecar).
 * Electron's binary provides original-fs; Node does not.
 */
const Module = require('module')
const original = Module.prototype.require
Module.prototype.require = function (id) {
  if (id === 'original-fs') return original.call(this, 'fs')
  return original.apply(this, arguments)
}
