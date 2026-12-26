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
const { handleSingleInstance, showPrimaryWindow } = require('./single-instance')
const { dbActionSync } = require('./db')
const { userNoEncryptConfigId } = require('../common/constants')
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

  let allowMultiInstance = false
  try {
    const noEnc = typeof dbActionSync === 'function'
      ? (dbActionSync('data', 'findOne', { _id: userNoEncryptConfigId }) || {})
      : await getUserConfigNoEnc()
    allowMultiInstance = noEnc.allowMultiInstance === true
  } catch (e) {
    const noEnc = await getUserConfigNoEnc()
    allowMultiInstance = noEnc.allowMultiInstance === true
  }

  // Setup deep link handlers (open-url for macOS, etc.)
  setupDeepLinkHandlers()
  // Only request single instance lock if multi-instance is not allowed
  if (!allowMultiInstance) {
    // Take the Electron lock before any window work so a desktop double-click
    // cannot boot a second copy while the DB config read is still in flight.
    const gotLock = app.requestSingleInstanceLock()
    if (!gotLock) {
      await handleSingleInstance(progs)
      app.quit()
      return app
    }

    // Socket pipe lets a later launch ask the running window to show itself.
    const isPrimaryInstance = await handleSingleInstance(progs)

    if (!isPrimaryInstance) {
      app.quit()
      return app
    }
  }

  async function focusOrCreateMainWindow () {
    if (showPrimaryWindow()) {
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
