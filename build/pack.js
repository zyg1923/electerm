/**
 * Local package build (frontend + app assets).
 * Usage: node build/pack.js
 *
 * 1) force-stop Vite/Electron (avoids EBUSY on work/app)
 * 2) clean → compile (vite-build once) → prepare-file
 */

const { execSync } = require('child_process')
const { resolve } = require('path')
const os = require('os')

const root = resolve(__dirname, '..')

function run (label, cmd, { ignoreError = false } = {}) {
  console.log(`\n[pack] === ${label} ===\n$ ${cmd}`)
  try {
    execSync(cmd, {
      cwd: root,
      stdio: 'inherit',
      env: process.env,
      windowsHide: true
    })
  } catch (e) {
    if (ignoreError) {
      console.warn(`[pack] warn: ${label} failed (continue)`)
      return
    }
    throw e
  }
}

function sleep (ms) {
  try {
    if (os.platform() === 'win32') {
      execSync(
        `ping -n ${Math.max(2, Math.ceil(ms / 1000) + 1)} 127.0.0.1 >nul`,
        { stdio: 'ignore', windowsHide: true }
      )
    } else {
      execSync(`sleep ${Math.ceil(ms / 1000)}`, { stdio: 'ignore' })
    }
  } catch (e) {}
}

console.log('[pack] electerm package build starting…')
run('stop frontend/backend (unlock work/app)', 'node build/stop.js', { ignoreError: true })
sleep(2000)
run('clean', 'npm run clean', { ignoreError: true })
sleep(500)
// compile already runs vite-build once — do NOT run vite-build before this
run('compile (vite-build + copy + pug)', 'npm run compile')
run('prepare-file', 'npm run prepare-file')
console.log('\n[pack] done → output under work/')
