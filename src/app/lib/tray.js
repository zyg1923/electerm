/**
 * system tray: hide to tray on close, quit only from tray menu
 */

const { Tray, Menu, nativeImage, app } = require('electron')
const { existsSync } = require('fs')
const { execSync } = require('child_process')
const { trayIconPath, iconPath, packInfo } = require('../common/runtime-constants')
const globalState = require('./glob-state')
const { releaseInstanceLock } = require('./single-instance')

let tray = null

function getTrayIcon () {
  const src = existsSync(trayIconPath) ? trayIconPath : iconPath
  const img = nativeImage.createFromPath(src)
  if (img.isEmpty()) {
    return nativeImage.createEmpty()
  }
  return img.resize({ width: 16, height: 16 })
}

function showWindow () {
  const win = globalState.get('win')
  if (!win || win.isDestroyed()) {
    return
  }
  if (win.isMinimized()) {
    win.restore()
  }
  win.setSkipTaskbar(false)
  win.show()
  win.focus()
}

/** Kill the Node session/backend child (and its tree on Windows). */
function killBackend () {
  const child = globalState.get('child')
  const pid = (child && child.pid) || globalState.get('childPid')
  if (child && !child.killed) {
    try { child.kill('SIGTERM') } catch (e) {}
  }
  if (pid) {
    try {
      if (process.platform === 'win32') {
        execSync(`taskkill /pid ${pid} /T /F`, { stdio: 'ignore' })
      } else {
        try {
          process.kill(-pid, 'SIGTERM')
        } catch (e) {
          process.kill(pid, 'SIGTERM')
        }
      }
    } catch (e) {
      try { process.kill(pid) } catch (e2) {}
    }
  }
  globalState.set('childPid', null)
  globalState.set('child', null)
  globalState.set('serverInited', false)
}

/** Hide windows before hard teardown so the user does not see a close flash. */
function hideWindowsQuietly () {
  const opsWin = globalState.get('opsWin')
  if (opsWin && !opsWin.isDestroyed()) {
    try {
      if (typeof opsWin.setOpacity === 'function') opsWin.setOpacity(0)
      opsWin.hide()
    } catch (e) {}
  }
  const win = globalState.get('win')
  if (win && !win.isDestroyed()) {
    try {
      if (typeof win.setOpacity === 'function') win.setOpacity(0)
      win.setSkipTaskbar(true)
      win.hide()
    } catch (e) {}
  }
}

function hardRelaunch () {
  hideWindowsQuietly()
  killBackend()
  try {
    const opsWin = globalState.get('opsWin')
    if (opsWin && !opsWin.isDestroyed()) {
      opsWin.destroy()
    }
  } catch (e) {}
  globalState.set('opsWin', null)
  globalState.set('closeAction', '')
  globalState.set('willQuit', true)
  releaseInstanceLock()
  app.relaunch()
  app.exit(0)
}

/**
 * Tray / menu restart:
 * Dev → hard restart via build/restart.js (stop Vite+Electron, start both).
 * Prod → soft in-place backend restart; hardRelaunch as last resort.
 */
function restartApp () {
  const { softRestart, spawnHardDevRestart } = require('./restart-service')
  const { isDev } = require('../common/runtime-constants')

  if (isDev) {
    try {
      spawnHardDevRestart()
      // stop.js inside restart.js will kill electron; no soft path
      return
    } catch (err) {
      console.error('[restart] hard restart spawn failed, fallback soft', err)
    }
  }

  softRestart()
    .then(() => {
      console.log('[restart] soft restart ok')
      showWindow()
    })
    .catch((err) => {
      console.error('[restart] soft restart failed', err)
      return softRestart()
        .then(() => {
          console.log('[restart] soft restart ok (retry)')
          showWindow()
        })
        .catch((err2) => {
          console.error('[restart] soft restart retry failed', err2)
          if (isDev) {
            showWindow()
            return
          }
          hardRelaunch()
        })
    })
}

function quitApp () {
  globalState.set('willQuit', true)
  const win = globalState.get('win')
  if (win && !win.isDestroyed()) {
    win.close()
    return
  }
  const inst = globalState.get('app') || app
  inst.quit && inst.quit()
}

function hideWindow () {
  const win = globalState.get('win')
  if (!win || win.isDestroyed()) {
    return
  }
  win.setSkipTaskbar(true)
  win.hide()
}

function initTray () {
  if (tray && !tray.isDestroyed()) {
    return tray
  }
  tray = new Tray(getTrayIcon())
  tray.setToolTip(packInfo.name)
  tray.setContextMenu(Menu.buildFromTemplate([
    {
      label: '显示',
      click: showWindow
    },
    {
      label: '重启',
      click: restartApp
    },
    { type: 'separator' },
    {
      label: '退出',
      click: quitApp
    }
  ]))
  tray.on('click', showWindow)
  return tray
}

function destroyTray () {
  if (tray && !tray.isDestroyed()) {
    tray.destroy()
  }
  tray = null
}

module.exports = {
  initTray,
  destroyTray,
  showWindow,
  hideWindow,
  quitApp,
  restartApp,
  killBackend,
  hardRelaunch
}
