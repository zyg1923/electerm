/**
 * Ops Center as a real OS window (Win11 Alt+Tab / taskbar).
 * AppId must be set BEFORE the first show(), otherwise it merges into electerm.
 * Must return quickly — never block the renderer IPC.
 */

const { BrowserWindow, screen, app } = require('electron')
const { resolve } = require('path')
const {
  packInfo, iconPath, isMac, isDev,
  minWindowWidth, minWindowHeight
} = require('../common/runtime-constants')
const { ensureWindowVisible } = require('./window-restore')
const globalState = require('./glob-state')

const MAIN_APP_ID = 'org.electerm.electerm'
const OPS_APP_ID = 'org.electerm.opscenter'
const OPS_TITLE = '运维中心'

function ensureMainAppId () {
  if (process.platform !== 'win32') return
  try { app.setAppUserModelId(MAIN_APP_ID) } catch (e) {}
}

function opsWindowUrl () {
  const base = globalState.get('appUrl')
  if (base) {
    try {
      const u = new URL(base)
      u.searchParams.set('standaloneOps', '1')
      return u.toString()
    } catch (e) {
      const sep = String(base).includes('?') ? '&' : '?'
      return `${base}${sep}standaloneOps=1`
    }
  }
  const port = isDev
    ? (process.env.devPort || 5570)
    : (globalState.get('serverPort') || 5570)
  return `http://127.0.0.1:${port}/index.html?standaloneOps=1&v=${packInfo.version}`
}

function ensureAppUrlSync () {
  if (globalState.get('appUrl')) return
  const port = isDev
    ? (process.env.devPort || 5570)
    : (globalState.get('serverPort') || 5570)
  globalState.set('appUrl', `http://127.0.0.1:${port}/index.html?v=${packInfo.version}`)
}

function markOpsWindow (win) {
  if (!win || win.isDestroyed()) return
  try {
    win.setSkipTaskbar(false)
    win.setTitle(OPS_TITLE)
    if (process.platform === 'win32') {
      win.setAppDetails({
        appId: OPS_APP_ID,
        appIconPath: process.execPath,
        appIconIndex: 0,
        relaunchDisplayName: OPS_TITLE
      })
    }
  } catch (e) {
    console.error('[ops-window] markOpsWindow', e)
  }
}

function bringToFront (win) {
  if (!win || win.isDestroyed()) return
  try {
    if (win.isMinimized()) win.restore()
    win.show()
    win.focus()
    if (process.platform === 'win32') {
      try { win.moveTop() } catch (e) {}
    }
  } catch (e) {}
}

function destroyOpsWin () {
  const broken = globalState.get('opsWin')
  if (broken && !broken.isDestroyed()) {
    try { broken.destroy() } catch (e) {}
  }
  globalState.set('opsWin', null)
}

exports.openOpsWindow = async function openOpsWindow (opts = {}) {
  try {
    ensureMainAppId()
    ensureAppUrlSync()

    let win = globalState.get('opsWin')
    if (win && !win.isDestroyed()) {
      markOpsWindow(win)
      bringToFront(win)
      if (opts.tab) {
        try { win.webContents.send('ops-window-tab', opts.tab) } catch (e) {}
      }
      return true
    }

    const conf = globalState.get('config') || {}
    const layout = opts.layout || {}
    const width = Math.max(640, Number(layout.width) || 1100)
    const height = Math.max(480, Number(layout.height) || 720)

    win = new BrowserWindow({
      width,
      height,
      minWidth: Math.min(minWindowWidth, 640),
      minHeight: Math.min(minWindowHeight, 480),
      title: OPS_TITLE,
      frame: true,
      transparent: false,
      skipTaskbar: false,
      autoHideMenuBar: true,
      backgroundColor: '#1f1f1f',
      show: false,
      center: true,
      parent: undefined,
      modal: false,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        enableRemoteModule: false,
        preload: resolve(__dirname, '../preload/preload.js'),
        webviewTag: false,
        devTools: conf.disableDeveloperTool !== true,
        spellcheck: false
      },
      icon: iconPath
    })

    try { win.setParentWindow(null) } catch (e) {}
    markOpsWindow(win)
    ensureWindowVisible(win, screen)
    if (isMac) win.setWindowButtonVisibility(true)

    globalState.set('opsWin', win)

    win.on('page-title-updated', (e) => {
      e.preventDefault()
      if (!win.isDestroyed()) win.setTitle(OPS_TITLE)
    })
    win.on('closed', () => {
      if (globalState.get('opsWin') === win) globalState.set('opsWin', null)
    })

    const notifyMainCrashed = (reason) => {
      console.error('[ops-window] crashed/fail', reason)
      try {
        const main = globalState.get('win')
        if (main && !main.isDestroyed()) {
          main.webContents.send('ops-window-crashed', { reason: String(reason || '') })
        }
      } catch (e) {}
      destroyOpsWin()
    }

    win.webContents.on('render-process-gone', (_e, details) => {
      if (details?.reason === 'clean-exit') return
      notifyMainCrashed(details?.reason || 'render-process-gone')
    })
    win.webContents.on('did-fail-load', (_e, errorCode, errorDescription, validatedURL) => {
      if (validatedURL && String(validatedURL).startsWith('data:')) return
      if (errorCode === -3) return // ERR_ABORTED
      notifyMainCrashed(`${errorCode} ${errorDescription}`)
    })

    const url = opsWindowUrl()
    console.log('[ops-window] loading', url)

    const showOnce = () => {
      if (win.isDestroyed()) return
      markOpsWindow(win)
      bringToFront(win)
      console.log('[ops-window] shown', OPS_APP_ID)
    }
    win.once('ready-to-show', showOnce)
    // 兜底：ready-to-show 偶发不触发时仍显示
    setTimeout(showOnce, 400)

    win.loadURL(url).then(() => {
      if (!win.isDestroyed()) {
        markOpsWindow(win)
        if (opts.tab) {
          try { win.webContents.send('ops-window-tab', opts.tab) } catch (e) {}
        }
      }
    }).catch((err) => {
      console.error('[ops-window] loadURL', err)
      notifyMainCrashed(err?.message || 'loadURL')
    })

    // 立刻返回，不阻塞渲染进程
    return true
  } catch (err) {
    console.error('[ops-window] open failed', err)
    destroyOpsWin()
    return false
  }
}

exports.focusOpsWindow = function focusOpsWindow () {
  const win = globalState.get('opsWin')
  if (!win || win.isDestroyed()) return false
  markOpsWindow(win)
  bringToFront(win)
  return true
}

exports.closeOpsWindow = function closeOpsWindow () {
  const win = globalState.get('opsWin')
  if (!win || win.isDestroyed()) return false
  win.close()
  return true
}

exports.isOpsWindowSender = function isOpsWindowSender (event) {
  const win = globalState.get('opsWin')
  return !!win && !win.isDestroyed() && event.sender === win.webContents
}

exports.ensureMainAppId = ensureMainAppId
