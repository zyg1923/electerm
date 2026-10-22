/**
 * Start Electerm in development mode (same as: npm start + npm run app).
 * Processes are fully detached — closing this CMD window will NOT stop them.
 *
 * Usage:
 *   node build/dev.js
 *   build\dev.cmd
 */

const { execSync } = require('child_process')
const { resolve } = require('path')
const { startNpmDetached, sleep, waitPort, logDir } = require('./lib-spawn-dev')

const root = resolve(__dirname, '..')

console.log('[dev] development mode: Vite (:5570) + Electron')
console.log('[dev] stopping old processes…')
try {
  execSync('node build/stop.js', {
    cwd: root,
    stdio: 'inherit',
    windowsHide: true
  })
} catch (e) {}

sleep(1500)

console.log('[dev] starting frontend → npm start')
startNpmDetached(['start'], 'electerm-vite')

console.log('[dev] waiting for Vite :5570…')
if (!waitPort(5570, 90000)) {
  console.error('[dev] Vite did not listen on :5570 — see', resolve(logDir, 'electerm-vite.log'))
  process.exitCode = 1
} else {
  console.log('[dev] Vite is up on :5570')
}

console.log('[dev] starting backend → npm run app')
startNpmDetached(['run', 'app'], 'electerm-app')
sleep(3000)
console.log('[dev] done — background (no extra CMD). This window will close / return.')
console.log('[dev] logs:', logDir)
console.log('[dev] stop: build\\stop.cmd  or  build\\stop.vbs')
