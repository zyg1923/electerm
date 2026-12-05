/**
 * Fast start for desktop shortcut.
 * - If Vite + Electron already up → focus via instance pipe (no full spawn).
 * - If only Vite is up → start Electron only.
 * - Zombie Electron (process alive, pipe dead) → kill and restart Electron.
 * - Otherwise → start Vite, wait for :5570, then Electron.
 *
 * Full kill+restart remains: build/restart.sh
 */

const { execSync } = require('child_process')
const { resolve } = require('path')
const net = require('net')
const os = require('os')
const { startNpmDetached, sleep, waitPort, logDir } = require('./lib-spawn-dev')

const root = resolve(__dirname, '..')
const INSTANCE_PIPE = '\\\\.\\pipe\\electerm-instance-lock'

function isPortListening (port) {
  try {
    const out = execSync('netstat -ano', { encoding: 'utf8', windowsHide: true })
    return out.includes(':' + port) && out.includes('LISTENING')
  } catch (e) {
    return false
  }
}

/** Main electerm Electron PIDs only (exclude gpu/utility helpers). */
function listMainElectronPids () {
  if (os.platform() !== 'win32') {
    try {
      const out = execSync(
        'pgrep -f "electron.*(src/app/app|electerm)"',
        { encoding: 'utf8' }
      )
      return String(out || '').trim().split(/\s+/).filter(Boolean)
    } catch (e) {
      return []
    }
  }
  try {
    const ps1 = [
      "$ErrorActionPreference='SilentlyContinue'",
      "Get-CimInstance Win32_Process -Filter \"Name='electron.exe'\" |",
      "  Where-Object { $_.CommandLine -match 'src[\\\\/]app[\\\\/]app' -or $_.CommandLine -match 'work[\\\\/]app[\\\\/]app\\.js' } |",
      '  ForEach-Object { $_.ProcessId }'
    ].join('; ')
    const out = execSync(
      `powershell -NoProfile -ExecutionPolicy Bypass -Command ${JSON.stringify(ps1)}`,
      { encoding: 'utf8', windowsHide: true }
    )
    return String(out || '')
      .split(/\r?\n/)
      .map(s => s.trim())
      .filter(s => /^\d+$/.test(s))
  } catch (e) {
    try {
      const out = execSync(
        'tasklist /FI "IMAGENAME eq electron.exe" /FO CSV /NH',
        { encoding: 'utf8', windowsHide: true }
      )
      if (/electron\.exe/i.test(out) && !/No tasks|没有运行/i.test(out)) {
        return ['unknown']
      }
    } catch (e2) {}
    return []
  }
}

function isElectronRunning () {
  return listMainElectronPids().length > 0
}

function killElectronMains () {
  const pids = listMainElectronPids().filter(p => p !== 'unknown')
  for (const pid of pids) {
    try {
      execSync(`taskkill /PID ${pid} /T /F`, { stdio: 'ignore', windowsHide: true })
    } catch (e) {}
  }
  // also sweep leftover electron.exe if mains unknown
  if (!pids.length || pids.includes('unknown')) {
    try {
      execSync('taskkill /IM electron.exe /F', { stdio: 'ignore', windowsHide: true })
    } catch (e) {}
  }
  sleep(800)
}

/** Focus primary instance via named pipe — much faster than spawning npm run app. */
function focusExistingInstance (timeoutMs = 1200) {
  return new Promise((resolve) => {
    let done = false
    const finish = (ok) => {
      if (done) return
      done = true
      resolve(ok)
    }
    const client = net.createConnection(INSTANCE_PIPE, () => {
      try {
        client.write(JSON.stringify({
          options: {},
          argv: process.argv.slice(2)
        }))
        client.end()
      } catch (e) {
        finish(false)
      }
    })
    client.on('error', () => finish(false))
    client.on('close', () => finish(true))
    setTimeout(() => {
      try { client.destroy() } catch (e) {}
      finish(false)
    }, timeoutMs)
  })
}

function startElectron () {
  console.log('[start] starting Electron (npm run app)…')
  startNpmDetached(['run', 'app'], 'electerm-app')
}

async function main () {
  const viteUp = isPortListening(5570)
  let electronUp = isElectronRunning()

  console.log(`[start] vite:${viteUp ? 'up' : 'down'} electron:${electronUp ? 'up' : 'down'}`)

  if (viteUp && electronUp) {
    console.log('[start] already running — focusing via instance pipe…')
    const focused = await focusExistingInstance()
    if (focused) {
      console.log('[start] done (fast focus)')
      return
    }
    console.log('[start] pipe dead (zombie?) — restarting Electron only…')
    killElectronMains()
    startElectron()
    console.log('[start] done (electron restart, vite reused)')
    console.log('[start] logs:', logDir)
    return
  }

  if (viteUp && !electronUp) {
    startElectron()
    console.log('[start] done (vite already up)')
    console.log('[start] logs:', logDir)
    return
  }

  console.log('[start] cold start: Vite then Electron…')
  startNpmDetached(['start'], 'electerm-vite')
  console.log('[start] waiting for Vite :5570…')
  if (!waitPort(5570, 90000)) {
    console.error('[start] Vite did not listen on :5570 — see', resolve(logDir, 'electerm-vite.log'))
    process.exit(1)
  }
  console.log('[start] Vite is up')
  startElectron()
  sleep(800)
  console.log('[start] done')
  console.log('[start] logs:', logDir)
}

main().catch((e) => {
  console.error('[start] failed', e)
  process.exit(1)
})
