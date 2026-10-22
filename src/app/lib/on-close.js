/**
 * on close app
 */

const { dbAction } = require('./db')
const log = require('../common/log')
const globalState = require('./glob-state')
const { destroyTray, hideWindow, killBackend } = require('./tray')

exports.getExitStatus = async () => {
  const res = await dbAction('data', 'findOne', {
    _id: 'exitStatus'
  })
  return res && res.value ? res.value : ''
}

exports.onClose = async function (e) {
  if (!globalState.get('willQuit')) {
    e.preventDefault()
    hideWindow()
    return
  }
  const config = globalState.get('config')
  if (config.confirmBeforeExit && globalState.get('closeAction')) {
    const win = globalState.get('win')
    win?.webContents.send(
      'confirm-exit',
      globalState.get('closeAction')
    )
    globalState.set('closeAction', '')
    globalState.set('willQuit', false)
    return e.preventDefault()
  }
  log.debug('Closing app')
  const opsWin = globalState.get('opsWin')
  if (opsWin && !opsWin.isDestroyed()) {
    try { opsWin.destroy() } catch (e) {}
    globalState.set('opsWin', null)
  }
  killBackend()
  process.on('uncaughtException', function () {
    killBackend()
    process.exit(0)
  })
  log.debug('Child process killed')
  destroyTray()
  clearTimeout(globalState.get('timer'))
  globalState.set('win', null)
  const app = globalState.get('app')
  app.quit && app.quit()
}
