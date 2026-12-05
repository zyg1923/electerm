/**
 * Node sidecar for the Tauri shell.
 * Serves the same sync/async IPC the Electron preload used to bridge,
 * and starts the existing session server (SSH / SFTP / PTY) as a child.
 *
 * stdout line ELECTERM_SIDECAR_PORT=<n> is the ready signal for Tauri.
 */

const http = require('http')
const { installElectronShim } = require('./electron-shim')

installElectronShim()

const globalState = require('../app/lib/glob-state')
const ipcSync = require('../app/lib/ipc-sync')
const { getConfig } = require('../app/lib/get-config')
const { initIpc, initAppServer } = require('../app/lib/ipc')

globalState.set('initTime', Date.now())

function send (res, status, body) {
  const json = JSON.stringify(body)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Content-Length': Buffer.byteLength(json)
  })
  res.end(json)
}

function readBody (req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    req.on('data', (c) => chunks.push(c))
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8')
      if (!raw) return resolve({})
      try {
        resolve(JSON.parse(raw))
      } catch (e) {
        reject(e)
      }
    })
    req.on('error', reject)
  })
}

async function main () {
  const { config } = await getConfig(false)
  globalState.set('config', config)
  globalState.set('requireAuth', !!config.requireAuth)
  initIpc()

  try {
    await initAppServer()
    console.error('[sidecar] session server ready on', globalState.get('backendPort'))
  } catch (e) {
    console.error('[sidecar] session server failed:', e && e.message ? e.message : e)
  }

  const server = http.createServer(async (req, res) => {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type'
      })
      res.end()
      return
    }
    const url = new URL(req.url, 'http://127.0.0.1')
    if (req.method === 'GET' && url.pathname === '/health') {
      send(res, 200, {
        ok: true,
        shell: 'tauri',
        backendPort: globalState.get('backendPort') || 0
      })
      return
    }
    if (req.method !== 'POST' || (url.pathname !== '/sync' && url.pathname !== '/async')) {
      send(res, 404, { error: 'not found' })
      return
    }
    let payload = {}
    try {
      payload = await readBody(req)
    } catch (e) {
      send(res, 400, { error: 'bad json' })
      return
    }
    const name = String(payload.name || '')
    const args = Array.isArray(payload.args) ? payload.args : []
    try {
      if (url.pathname === '/sync') {
        if (!Object.prototype.hasOwnProperty.call(ipcSync, name) || typeof ipcSync[name] !== 'function') {
          send(res, 404, { error: 'unknown sync ipc: ' + name })
          return
        }
        send(res, 200, { result: ipcSync[name](...args) })
        return
      }
      const { callAsyncIpc } = require('../app/lib/ipc')
      const result = await callAsyncIpc(name, args)
      send(res, 200, { result })
    } catch (e) {
      send(res, 500, { error: e && e.message ? e.message : String(e) })
    }
  })

  server.listen(0, '127.0.0.1', () => {
    const { port } = server.address()
    process.stdout.write(`ELECTERM_SIDECAR_PORT=${port}\n`)
    console.error('[sidecar] ipc on 127.0.0.1:' + port)
  })
}

main().catch((e) => {
  console.error('[sidecar] fatal', e)
  process.exit(1)
})
