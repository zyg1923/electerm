/**
 * Force-restart Electerm frontend (Vite) + Electron backend.
 * Fully detached — closing the launcher CMD will not stop them.
 * Usage: node build/restart.js
 */

const { execSync } = require('child_process')
const { resolve } = require('path')
const { startNpmDetached, sleep, waitPort, logDir } = require('./lib-spawn-dev')

const root = resolve(__dirname, '..')

console.log('[restart] stopping…')
try {
  execSync('node build/stop.js', {
    cwd: root,
    stdio: 'inherit',
    windowsHide: true
  })
} catch (e) {}

sleep(1500)

console.log('[restart] starting frontend (npm start)…')
startNpmDetached(['start'], 'electerm-vite')

console.log('[restart] waiting for Vite :5570…')
if (!waitPort(5570, 90000)) {
  console.error('[restart] Vite did not listen on :5570 — see', resolve(logDir, 'electerm-vite.log'))
} else {
  console.log('[restart] Vite is up on :5570')
}

console.log('[restart] starting backend (npm run app)…')
startNpmDetached(['run', 'app'], 'electerm-app')
sleep(3000)
console.log('[restart] done — background (no extra CMD). This window will close / return.')
console.log('[restart] logs:', logDir)
console.log('[restart] stop: build\\stop.cmd  or  build\\stop.vbs')
