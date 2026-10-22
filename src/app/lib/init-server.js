/**
 * server init script
 */

const createChildServer = require('../server/child-process')
const globalState = require('./glob-state')

const START_TIMEOUT_MS = 15000

module.exports = async (config, env, sysLocale) => {
  return new Promise((resolve, reject) => {
    let settled = false
    const child = createChildServer(config, env, sysLocale)

    const finish = (err, value) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (err) reject(err)
      else resolve(value)
    }

    const onExitAfterReady = () => {
      globalState.set('childPid', null)
      globalState.set('child', null)
    }

    const timer = setTimeout(() => {
      try { child.kill() } catch (e) {}
      finish(new Error(`backend start timeout (${START_TIMEOUT_MS}ms), port=${config.port}`))
    }, START_TIMEOUT_MS)

    child.once('exit', (code, signal) => {
      globalState.set('childPid', null)
      globalState.set('child', null)
      finish(new Error(`backend exited before ready: code=${code} signal=${signal}`))
    })

    child.on('error', (err) => {
      finish(err || new Error('backend process error'))
    })

    globalState.set('childPid', child.pid)
    globalState.set('child', child)
    globalState.set('backendPort', config.port)

    child.on('message', (m) => {
      if (m && m.serverInited) {
        child.removeAllListeners('exit')
        child.on('exit', onExitAfterReady)
        finish(null, child)
      }
    })
  })
}
