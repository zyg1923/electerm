/**
 * beforeDevCommand for Tauri: keep the existing Vite server if it is already up.
 */

const { spawn } = require('child_process')
const net = require('net')
const path = require('path')

const port = Number(process.env.DEV_PORT || 5570)

function isUp () {
  return new Promise((resolve) => {
    const socket = net.connect({ port, host: '127.0.0.1' }, () => {
      socket.end()
      resolve(true)
    })
    socket.on('error', () => resolve(false))
  })
}

isUp().then((up) => {
  if (up) {
    console.log('[tauri] vite already listening on ' + port)
    process.exit(0)
  }
  const child = spawn(process.execPath, [path.join(__dirname, 'vite', 'dev-server.js')], {
    cwd: path.resolve(__dirname, '..'),
    stdio: 'inherit',
    windowsHide: true
  })
  child.on('exit', (code) => process.exit(code || 0))
})
