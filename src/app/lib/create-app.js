const {
  app
} = require('electron')
const { createWindow } = require('./create-window')
const {
  packInfo
} = require('../common/runtime-constants')
const { initCommandLine } = require('./command-line')
const globalState = require('./glob-state')
const { getUserConfigNoEnc, getDbConfig } = require('./get-config')
const {
  setupDeepLinkHandlers
} = require('./deep-link')
const { handleSingleInstance } = require('./single-instance')
const { setupCrashReporter, setupCommandLineSwitches } = require('./crash-reporter')
let conf = {}

setupCrashReporter()

exports.createApp = async function () {
  app.setName(packInfo.name)
  // Windows: process-level AppUserModelID so secondary windows can override
  // with setAppDetails and appear separately in Alt+Tab / taskbar.
  if (process.platform === 'win32' && typeof app.setAppUserModelId === 'function') {
    app.setAppUserModelId('org.electerm.electerm')
  }
  // Set desktop name so Linux taskbars (e.g. UOS/Deepin dde-dock) can match
  // the window to the .desktop file embedded in the AppImage.
  if (process.platform === 'linux' && app.setDesktopName) {
    app.setDesktopName(packInfo.name)
  }
  setupCommandLineSwitches()

  const progs = initCommandLine()
  const opts = progs?.options
  globalState.set('serverPort', opts?.serverPort)

  const { allowMultiInstance = false } = await getUserConfigNoEnc()

  // Setup deep link handlers (open-url for macOS, etc.)
  setupDeepLinkHandlers()
  // Only request single instance lock if multi-instance is not allowed
  if (!allowMultiInstance) {
    // Use socket-based single instance lock for compatibility with Electron 22
    // where additionalData doesn't work in the second-instance event
    const isPrimaryInstance = await handleSingleInstance(progs)

    if (!isPrimaryInstance) {
      app.quit()
      return app
    }

    // Also use Electron's built-in lock as a fallback
    app.requestSingleInstanceLock()
  }

  async function focusOrCreateMainWindow () {
    const win = globalState.get('win')
    if (win && !win.isDestroyed()) {
      if (win.isMinimized()) {
        win.restore()
      }
      win.setSkipTaskbar(false)
      win.show()
      win.focus()
      return
    }
    // Window gone but process still alive (common after quit race) — recreate
    if (!conf || !Object.keys(conf).length) {
      conf = await getDbConfig()
    }
    await createWindow(conf)
  }

  app.on('second-instance', (event, commandLine) => {
    const newWindowFlag = commandLine.includes('--new-window')
    if (newWindowFlag) {
      createWindow(conf)
      return
    }
    focusOrCreateMainWindow()
  })
  app.whenReady().then(async () => {
    conf = await getDbConfig()
    createWindow(conf)
  })
  app.on('before-quit', () => {
    globalState.set('willQuit', true)
  })
  app.on('window-all-closed', (e) => {
    if (!globalState.get('willQuit')) {
      e.preventDefault()
    }
  })
  app.on('activate', () => {
    // On macOS it's common to re-create a window in the app when the
    // dock icon is clicked and there are no other windows open.
    focusOrCreateMainWindow()
  })
  return app
}
