/**
 * In-place app/backend restart (keeps Electron alive in development).
 * Dev UI is served by Vite (:5570); tray "重启" must revive Vite when it dies,
 * then respawn the Express session backend.
 */

const net = require('net')
const http = require('http')
const { spawn, execFileSync, execSync } = require('child_process')
const { resolve } = require('path')
const { existsSync, mkdirSync, writeFileSync } = require('fs')
const { shell } = require('electron')
const globalState = require('./glob-state')
const initServer = require('./init-server')
const { getConfig } = require('./get-config')
const { getLang, loadLocales } = require('./locales')
const { appPath, sshKeysPath } = require('../common/app-props')
const { isDev } = require('../common/runtime-constants')

const projectRoot = resolve(__dirname, '../../..')

let viteChild = null
let viteStarting = null

function killBackendProcess () {
  const { killBackend } = require('./tray')
  killBackend()
}

function waitPortFree (port, host = '127.0.0.1', timeoutMs = 8000) {
  if (!port) return Promise.resolve()
  const started = Date.now()
  return new Promise((resolvePromise, reject) => {
    const tryOnce = () => {
      const srv = net.createServer()
      srv.once('error', () => {
        if (Date.now() - started > timeoutMs) {
          reject(new Error(`port ${port} still busy after kill`))
          return
        }
        setTimeout(tryOnce, 120)
      })
      srv.once('listening', () => {
        srv.close(() => resolvePromise())
      })
      try {
        srv.listen(port, host)
      } catch (e) {
        if (Date.now() - started > timeoutMs) {
          reject(e)
          return
        }
        setTimeout(tryOnce, 120)
      }
    }
    tryOnce()
  })
}

function pingHttp (url, timeoutMs = 1500) {
  return new Promise((resolvePing) => {
    let settled = false
    const done = (ok) => {
      if (settled) return
      settled = true
      resolvePing(!!ok)
    }
    try {
      const u = new URL(url)
      const req = http.request({
        hostname: u.hostname,
        port: u.port || 80,
        path: (u.pathname || '/') + (u.search || ''),
        method: 'GET',
        timeout: timeoutMs
      }, (res) => {
        res.resume()
        done(res.statusCode >= 200 && res.statusCode < 500)
      })
      req.on('timeout', () => {
        try { req.destroy() } catch (e) {}
        done(false)
      })
      req.on('error', () => done(false))
      req.end()
    } catch (e) {
      done(false)
    }
  })
}

function getViteUrl () {
  const port = process.env.devPort || process.env.DEV_PORT || 5570
  return `http://127.0.0.1:${port}/`
}

async function waitHttpUp (url, timeoutMs = 60000) {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    if (await pingHttp(url, 1200)) return true
    await new Promise(r => setTimeout(r, 400))
  }
  return false
}

function resolveNodeBin () {
  const candidates = [
    process.env.npm_node_execpath,
    process.env.NODE_BINARY,
    // Electron's execPath is electron.exe — not usable for Vite
  ].filter(Boolean)
  for (const c of candidates) {
    if (existsSync(c) && !/electron/i.test(c)) return c
  }
  try {
    if (process.platform === 'win32') {
      const out = execFileSync('where.exe', ['node'], { encoding: 'utf8' })
      const line = String(out).split(/\r?\n/).map(s => s.trim()).find(Boolean)
      if (line && existsSync(line)) return line
    } else {
      const out = execFileSync('which', ['node'], { encoding: 'utf8' }).trim()
      if (out && existsSync(out)) return out
    }
  } catch (e) {}
  return 'node'
}

function spawnViteDevServer () {
  const viteDir = resolve(__dirname, '../../../build/vite')
  const script = resolve(viteDir, 'dev-server.js')
  if (!existsSync(script)) {
    throw new Error(`vite dev-server missing: ${script}`)
  }
  const nodeBin = resolveNodeBin()
  console.log('[restart] spawn vite', { nodeBin, script, cwd: viteDir })
  const child = spawn(nodeBin, [script], {
    cwd: viteDir,
    env: {
      ...process.env,
      NODE_ENV: 'development',
      DEV_PORT: String(process.env.devPort || process.env.DEV_PORT || 5570)
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
    shell: false
  })
  child.stdout.on('data', (buf) => {
    const s = String(buf).trim()
    if (s) console.log('[vite]', s)
  })
  child.stderr.on('data', (buf) => {
    const s = String(buf).trim()
    if (s) console.warn('[vite]', s)
  })
  child.on('exit', (code, signal) => {
    console.warn('[restart] vite exited', { code, signal })
    if (viteChild === child) viteChild = null
  })
  child.on('error', (err) => {
    console.error('[restart] vite spawn error', err)
  })
  return child
}

/**
 * Dev-only: ensure Vite (:5570) is serving. Spawns build/vite/dev-server.js if needed.
 */
async function ensureDevFrontend () {
  if (!isDev) return true
  const viteUrl = getViteUrl()
  if (await pingHttp(viteUrl, 1200)) {
    console.log('[restart] vite already up', viteUrl)
    return true
  }
  if (viteStarting) {
    return viteStarting
  }
  viteStarting = (async () => {
    console.log('[restart] vite down, starting…', viteUrl)
    if (viteChild && !viteChild.killed) {
      try { viteChild.kill() } catch (e) {}
      viteChild = null
      await new Promise(r => setTimeout(r, 300))
    }
    viteChild = spawnViteDevServer()
    const ok = await waitHttpUp(viteUrl, 60000)
    if (!ok) {
      throw new Error(`vite failed to start at ${viteUrl}`)
    }
    console.log('[restart] vite up', viteUrl)
    return true
  })().finally(() => {
    viteStarting = null
  })
  return viteStarting
}

async function startBackend (opts = {}) {
  const prev = globalState.get('config') || {}
  const reuse = opts.reuse !== false && !!prev.port
  const { config } = await getConfig(reuse)
  if (reuse) {
    config.port = prev.port
    config.tokenElecterm = prev.tokenElecterm
    if (prev.host) config.host = prev.host
  }
  const backendPort = globalState.get('backendPort')
  if (backendPort && !config.port) {
    config.port = backendPort
  }

  const { langs, langMap, sysLocale } = await loadLocales()
  const language = getLang(config, sysLocale, langs)
  config.language = language
  globalState.set('langMap', langMap)

  const child = await initServer(config, {
    ...process.env,
    appPath,
    sshKeysPath
  }, sysLocale)

  child.on('message', (m) => {
    if (m && m.showFileInFolder) {
      if (process.platform !== 'darwin') {
        shell.showItemInFolder(m.showFileInFolder)
      }
    }
  })

  globalState.set('serverInited', true)
  globalState.set('config', config)
  globalState.set('backendPort', config.port)
  return child
}

async function reloadWindows () {
  const appUrl = globalState.get('appUrl')
  const mainWin = globalState.get('win')
  const opsWin = globalState.get('opsWin')
  const wins = [mainWin, opsWin].filter(w => w && !w.isDestroyed())

  for (const win of wins) {
    try {
      if (typeof win.setOpacity === 'function') win.setOpacity(1)
      if (win === mainWin) win.setSkipTaskbar(false)
      win.show()
    } catch (e) {}
    try {
      win.webContents.send('power-resume', null)
    } catch (e) {}
    try {
      if (win === mainWin && appUrl) {
        await win.loadURL(appUrl)
      } else {
        await win.webContents.reloadIgnoringCache()
      }
    } catch (e) {
      console.warn('[restart] reload window failed', e.message)
    }
  }
}

/**
 * Dev hard restart: same as double-clicking build/restart.cmd —
 * stop Vite + Electron, then start both again (detached, outside Job Object).
 * Does NOT delete or replace build/restart.js — only launches it.
 */
function spawnHardDevRestart () {
  const restartJs = resolve(projectRoot, 'build/restart.js')
  if (!existsSync(restartJs)) {
    throw new Error(`missing ${restartJs}`)
  }
  const logDir = resolve(projectRoot, 'build/logs')
  if (!existsSync(logDir)) {
    mkdirSync(logDir, { recursive: true })
  }
  const logFile = resolve(logDir, 'electerm-hard-restart.log')
  const stamp = Date.now()

  if (process.platform === 'win32') {
    const batPath = resolve(logDir, `hard-restart-${stamp}.cmd`)
    writeFileSync(batPath, [
      '@echo off',
      `cd /d "${projectRoot}"`,
      `echo [%date% %time%] hard restart via build/restart.js>> "${logFile}"`,
      `node build\\restart.js >> "${logFile}" 2>&1`
    ].join('\r\n'), 'utf8')

    const rootEsc = projectRoot.replace(/\\/g, '\\\\')
    const batEsc = batPath.replace(/\\/g, '\\\\')
    const vbsPath = resolve(logDir, `hard-restart-${stamp}.vbs`)
    writeFileSync(vbsPath, [
      'Set sh = CreateObject("WScript.Shell")',
      `sh.CurrentDirectory = "${rootEsc}"`,
      // Hidden + do not wait — survives when stop.js kills electron.exe
      `sh.Run """${batEsc}""", 0, False`
    ].join('\r\n'), 'utf8')

    execSync(`wscript.exe //B //Nologo "${vbsPath}"`, {
      windowsHide: true,
      cwd: projectRoot
    })
    console.log('[restart] hard restart launched (build/restart.js via VBS)', { batPath, logFile })
    return true
  }

  const child = spawn(resolveNodeBin(), [restartJs], {
    cwd: projectRoot,
    detached: true,
    stdio: 'ignore',
    env: process.env
  })
  child.unref()
  console.log('[restart] hard restart launched (build/restart.js)', { pid: child.pid, logFile })
  return true
}

/**
 * Revive Vite (dev) + kill/respawn session backend + reload windows.
 */
async function softRestart () {
  const prev = globalState.get('config') || {}
  const port = prev.port || globalState.get('backendPort')
  const host = prev.host || '127.0.0.1'

  console.log('[restart] softRestart begin', {
    isDev,
    port,
    pid: globalState.get('childPid'),
    vite: getViteUrl()
  })

  if (isDev) {
    await ensureDevFrontend()
  }

  console.log('[restart] kill backend', { port, pid: globalState.get('childPid') })
  killBackendProcess()

  try {
    await waitPortFree(port, host, 8000)
  } catch (e) {
    console.warn('[restart] port wait:', e.message)
  }

  await startBackend({ reuse: true })
  console.log('[restart] backend up on', globalState.get('config')?.port)

  await reloadWindows()
  console.log('[restart] softRestart done')
  return true
}

function pingAppUrl () {
  const appUrl = globalState.get('appUrl')
  if (!appUrl) return Promise.resolve(false)
  return pingHttp(appUrl, 1500)
}

module.exports = {
  softRestart,
  spawnHardDevRestart,
  startBackend,
  pingAppUrl,
  killBackendProcess,
  waitPortFree,
  ensureDevFrontend
}
