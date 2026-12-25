/**
 * Force-stop Electerm frontend (Vite :5570) and Electron backend.
 * Usage: node build/stop.js
 */

const { execSync } = require('child_process')
const os = require('os')

function run (cmd) {
  try {
    execSync(cmd, { stdio: 'ignore', windowsHide: true })
    return true
  } catch (e) {
    return false
  }
}

function killPortListeners (port) {
  if (os.platform() !== 'win32') {
    run(`bash -lc "lsof -ti:${port} | xargs -r kill -9"`)
    return
  }
  try {
    const out = execSync('netstat -ano', { encoding: 'utf8', windowsHide: true })
    const pids = new Set()
    for (const line of out.split(/\r?\n/)) {
      if (!line.includes(':' + port) || !line.includes('LISTENING')) continue
      const parts = line.trim().split(/\s+/)
      const pid = parts[parts.length - 1]
      if (pid && /^\d+$/.test(pid) && pid !== '0') pids.add(pid)
    }
    for (const pid of pids) {
      if (run(`taskkill /F /PID ${pid} /T`)) {
        console.log('[stop] killed port', port, 'pid', pid)
      }
    }
  } catch (e) {}
}

function killByImage (name) {
  if (os.platform() === 'win32') {
    if (run(`taskkill /F /IM ${name} /T`)) {
      console.log('[stop] killed', name)
    }
  } else {
    run(`pkill -9 -f ${name} || true`)
  }
}

console.log('[stop] force stopping frontend + backend…')
killByImage('electron.exe')
killByImage('electerm.exe')
killPortListeners(5570)
killPortListeners(30975)
console.log('[stop] done')
