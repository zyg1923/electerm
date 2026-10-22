const {
  BrowserWindow, screen
} = require('electron')
const { resolve } = require('path')
const {
  isDev, packInfo, iconPath, isMac,
  minWindowWidth, minWindowHeight
} = require('../common/runtime-constants')
const defaults = require('../common/default-setting')
const {
  getWindowSize,
  setWindowPos,
  repairFullScreenGeometry
} = require('./window-control')
const { ensureWindowVisible } = require('./window-restore')
const { onClose } = require('./on-close')
const { initIpc, initAppServer } = require('./ipc')
const { disableShortCuts } = require('./key-bind')
const _ = require('./lodash.js')
const getPort = require('./get-port')
const globalState = require('./glob-state')
const webviewHandler = require('./webview-handler')
const { initTray } = require('./tray')

exports.createWindow = async function (userConfig) {
  globalState.set('closeAction', 'closeApp')
  globalState.set('requireAuth', !!userConfig.hashedPassword)
  const { width, height, x, y } = await getWindowSize()
  const { useSystemTitleBar = defaults.useSystemTitleBar } = userConfig
  const win = new BrowserWindow({
    width,
    height,
    x,
    y,
    fullscreenable: true,
    minWidth: minWindowWidth,
    minHeight: minWindowHeight,
    title: packInfo.name,
    frame: useSystemTitleBar,
    transparent: !useSystemTitleBar,
    backgroundColor: '#333333',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      enableRemoteModule: false,
      preload: resolve(__dirname, '../preload/preload.js'),
      webviewTag: true,
      devTools: !userConfig.disableDeveloperTool,
      spellcheck: false
    },
    titleBarStyle: useSystemTitleBar ? 'default' : 'hidden',
    icon: iconPath
  })
  // Safety net: verify the window is actually visible on a connected
  // display and move it to the primary display if not.
  ensureWindowVisible(win, screen)
  // hides the traffic lights
  if (isMac) {
    win.setWindowButtonVisibility(true)
  }

  win.webContents.session.setSpellCheckerDictionaryDownloadURL('https://00.00/')

  webviewHandler.init(win)

  globalState.set('win', win)
  if (process.platform === 'win32') {
    try {
      win.setAppDetails({
        appId: 'org.electerm.electerm',
        // Windows 要求 .exe/.ico；png 会导致 AppId 设置失败
        appIconPath: process.execPath,
        appIconIndex: 0,
        relaunchDisplayName: packInfo.name
      })
    } catch (e) {}
  }
  initTray()

  await initAppServer()
  initIpc()
  const port = isDev
    ? process.env.devPort || 5570
    : await getPort()
  const opts = `http://127.0.0.1:${port}/index.html?v=${packInfo.version}`
  globalState.set('appUrl', opts)
  globalState.set('serverPort', port)
  // If loading the URL fails (e.g. Vite died in dev), try revive once, then wait page
  let viteRescueTried = false
  win.webContents.on('did-fail-load', async (event, errorCode, errorDescription, validatedURL) => {
    // Ignore failures from the error page itself (data: URL) or aborted loads
    if (validatedURL && String(validatedURL).startsWith('data:')) return
    if (errorCode === -3) return // ERR_ABORTED
    console.error('Failed to load app URL:', errorCode, errorDescription, validatedURL)
    if (isDev && !viteRescueTried) {
      viteRescueTried = true
      try {
        const { ensureDevFrontend } = require('./restart-service')
        await ensureDevFrontend()
        await win.loadURL(opts)
        return
      } catch (e) {
        console.error('[restart] vite rescue on did-fail-load failed', e)
      }
    }
    const htmlContent = require('./error-page')(port, opts)
    const dataUrl = `data:text/html;charset=utf-8,${encodeURIComponent(htmlContent)}`
    win.loadURL(dataUrl)
  })
  win.loadURL(opts)
  win.webContents.once('dom-ready', () => {
    win.on('maximize', () => {
      if (!win.isDestroyed()) {
        win.webContents.send('maximize', null)
      }
    })
    win.on('unmaximize', () => {
      if (!win.isDestroyed()) {
        win.webContents.send('unmaximize', null)
      }
      const { width, height } = win.getBounds()
      if (width < minWindowWidth || height < minWindowHeight) {
        win.setBounds({
          x: 0,
          y: 0,
          width: minWindowWidth,
          height: minWindowHeight
        })
        win.center()
      }
    })
    win.on('resize', _.debounce(() => {
      if (!win.isMaximized()) {
        globalState.set('oldRectangle', win.getBounds())
      }
    }, 200))
    win.on('move', _.debounce(() => {
      const { x, y } = win.getBounds()
      setWindowPos({ x, y })
    }, 100))

    win.on('focus', () => {
      win.webContents.send('focused', null)
    })
    win.on('blur', () => {
      win.webContents.send('blur', null)
    })
    // macOS only: in native fullscreen, switching between apps goes through
    // the Spaces transition, which can leave the window frame stuck at an
    // intermediate (about half height) size — no resize event follows. Check
    // (and repair) the fullscreen bounds after the transitions settle; if the
    // frame was repaired, the resize event recovers the renderer with its
    // normal logic.
    if (isMac) {
      const repairGeometry = () => repairFullScreenGeometry()
      win.on('focus', () => {
        if (win.isFullScreen()) {
          setTimeout(repairGeometry, 300)
          setTimeout(repairGeometry, 800)
          setTimeout(repairGeometry, 1500)
        }
      })
      win.on('enter-full-screen', () => {
        setTimeout(repairGeometry, 300)
        setTimeout(repairGeometry, 800)
        setTimeout(repairGeometry, 1500)
      })
    }
    disableShortCuts(win)
  })
  win.on('close', onClose)
}
