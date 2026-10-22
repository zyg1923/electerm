/**
 * get first free open port
 */

const log = require('../common/log')
const globalState = require('./glob-state')
let port = null

function getPort (fromPort = 30975) {
  // Prefer the real session-backend port. In dev, `serverPort` is Vite (5570)
  // and must not be reused as the Express listen port.
  const backendPort = globalState.get('backendPort')
  if (backendPort) {
    port = parseInt(backendPort, 10)
    return Promise.resolve(port)
  }
  const serverPort = globalState.get('serverPort')
  const { isDev } = require('../common/runtime-constants')
  const vitePort = parseInt(process.env.devPort || 5570, 10)
  if (serverPort && !(isDev && parseInt(serverPort, 10) === vitePort)) {
    port = parseInt(serverPort, 10)
    return Promise.resolve(
      port
    )
  }
  return new Promise((resolve, reject) => {
    require('find-free-port')(fromPort, '127.0.0.1', function (err, freePort) {
      if (err) {
        reject(err)
      } else {
        port = freePort
        resolve(freePort)
      }
    })
  })
}

module.exports = () => {
  if (port) {
    return port
  }
  return getPort()
    .catch(e => {
      log.error('failed to get free port')
      return 0
    })
}
