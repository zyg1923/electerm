/**
 * Single instance lock with socket-based IPC fallback
 * for Electron versions where additionalData doesn't work (e.g., Electron 22)
 */

const net = require('net')
const fs = require('fs')
const path = require('path')
const { app } = require('electron')
const globalState = require('./glob-state')

// Get socket path based on platform
function getSocketPath () {
  const appName = app.getName()
  if (process.platform === 'win32') {
    return `\\\\.\\pipe\\${appName}-instance-lock`
  }
  // Unix socket
  const tmpDir = app.getPath('temp')
  return path.join(tmpDir, `${appName}-instance.sock`)
}

const socketPath = getSocketPath()
let lockServer = null

// Clean up stale socket file on Unix
function cleanupSocket () {
  if (process.platform !== 'win32' && fs.existsSync(socketPath)) {
    try {
      fs.unlinkSync(socketPath)
    } catch (e) {
      // Ignore errors
    }
  }
}

/**
 * Start socket server to receive data from second instances
 * @param {Function} onSecondInstance - Callback when second instance sends data
 */
function startSocketServer (onSecondInstance) {
  cleanupSocket()

  const server = net.createServer((socket) => {
    let data = ''
    socket.on('data', (chunk) => {
      data += chunk.toString()
    })
    socket.on('end', () => {
      try {
        const parsed = JSON.parse(data)
        onSecondInstance(parsed)
      } catch (e) {
        console.error('Failed to parse second instance data:', e)
      }
    })
  })

  server.on('error', (err) => {
    console.error('Socket server error:', err)
    // Another instance already owns the pipe. Hand off and leave.
    if (err && (err.code === 'EADDRINUSE' || err.code === 'EACCES')) {
      sendToFirstInstance({ focusOnly: true }).finally(() => {
        app.quit()
      })
    }
  })

  server.listen(socketPath)
  lockServer = server

  // Clean up on app quit
  app.on('will-quit', () => {
    releaseInstanceLock()
  })

  return server
}

function releaseInstanceLock () {
  try {
    app.releaseSingleInstanceLock()
  } catch (e) {
    // ignore
  }
  if (lockServer) {
    try {
      lockServer.close()
    } catch (e) {
      // ignore
    }
    lockServer = null
  }
  cleanupSocket()
}

/**
 * Send data to primary instance via socket
 * @param {Object} data - Data to send
 * @returns {Promise<boolean>} - True if sent successfully
 */
function sendToFirstInstance (data) {
  return new Promise((resolve) => {
    let settled = false
    const finish = (ok) => {
      if (settled) return
      settled = true
      resolve(ok)
    }
    const client = net.createConnection(socketPath, () => {
      client.write(JSON.stringify(data || {}))
      client.end()
    })

    client.on('error', () => {
      // No server listening, we are the first instance
      finish(false)
    })

    client.on('close', () => {
      finish(true)
    })
  })
}

/** Same reveal as tray menu 显示: restore, unhide, focus. */
function showPrimaryWindow () {
  const win = globalState.get('win')
  if (win && !win.isDestroyed()) {
    if (win.isMinimized()) {
      win.restore()
    }
    win.setSkipTaskbar(false)
    win.show()
    win.focus()
    return true
  }
  return false
}

function commandLineWantsTab (data) {
  const argv = Array.isArray(data?.argv) ? data.argv : []
  return argv.some(arg => /^(ssh|telnet|rdp|vnc|serial|spice|ftp|http|https|electerm):\/\//i.test(String(arg || '')))
}

/**
 * Handle second instance connection with socket fallback
 * @param {Object} progs - Parsed command line options
 * @returns {Promise<boolean>} - True if this is the primary instance
 */
async function handleSingleInstance (progs) {
  // Try to send to existing instance first via socket
  const sent = await sendToFirstInstance(progs)
  if (sent) {
    // Successfully sent to primary instance, quit this one
    return false
  }

  // We are the primary instance, start socket server
  startSocketServer((data) => {
    const shown = showPrimaryWindow()
    const win = globalState.get('win')
    if (!shown) {
      // Primary process alive without a window — ask create-app to rebuild via activate
      try {
        if (app.isReady()) {
          app.emit('activate')
        }
      } catch (e) {}
      return
    }
    // Desktop relaunch only asks to show the existing window.
    if (win && !win.isDestroyed() && commandLineWantsTab(data)) {
      win.webContents.send('add-tab-from-command-line', data)
    }
  })

  return true
}

module.exports = {
  handleSingleInstance,
  sendToFirstInstance,
  startSocketServer,
  releaseInstanceLock,
  showPrimaryWindow
}
