/**
 * app entry
 */
const log = require('./common/log')
const { createApp } = require('./lib/create-app')
const globalState = require('./lib/glob-state')

// NOTE: Do NOT force userData → %AppData%/electerm here.
// Electron safeStorage (DPAPI) keys are bound to the existing userData
// profile; moving it makes every encrypted bookmark/profile fail decrypt
// and slows startup to a crawl. App data DBs already live under
// %AppData%/electerm via app-props; UI KV is in SQLite localKv (not LS).

globalState.set('initTime', Date.now())

log.debug('electerm start')

const app = createApp()
globalState.set('app', app)
