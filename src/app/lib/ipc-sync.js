/**
 * ipc main
 */

const {
  shell,
  clipboard,
  app
} = require('electron')
const log = require('../common/log')
const constants = require('../common/runtime-constants')
const windowMove = require('./window-drag-move.js')
const globalState = require('./glob-state')
const { transferKeys } = require('../server/transfer')
const os = require('os')
const {
  isTest
} = require('../common/app-props')
const {
  getScreenSize
} = require('./window-control')
const _ = require('./lodash.js')
const { getStorageKey } = require('./storage-key')

const isMaximized = () => {
  const win = globalState.get('win')
  if (!win || (typeof win.isDestroyed === 'function' && win.isDestroyed())) return false
  const {
    width: widthMax,
    height: heightMax,
    x: sx,
    y: sy
  } = getScreenSize()
  const { width, height, x, y } = win.getBounds()
  return widthMax === width &&
    heightMax === height &&
    x === sx &&
    y === sy
}

const dbApi = require('./db')
const {
  getDefaultDbPaths,
  getResolvedDbPaths,
  writeDbPathsConfig,
  readOpsConfigJson,
  writeOpsConfigJson
} = require('./db-paths-config')
const { exportDbBackup } = require('./db-backup')

module.exports = {
  getStorageKey,
  getDbPaths: () => {
    return typeof dbApi.getDbPaths === 'function'
      ? dbApi.getDbPaths()
      : getResolvedDbPaths()
  },
  getDefaultDbPaths,
  setDbPaths: (partial = {}) => {
    // Persist only; active connections keep old paths until restart
    return writeDbPathsConfig(partial)
  },
  exportDbBackup: (destDir) => {
    const paths = typeof dbApi.getDbPaths === 'function'
      ? dbApi.getDbPaths()
      : getResolvedDbPaths()
    return exportDbBackup(destDir, paths || {})
  },
  readOpsConfigJson: () => readOpsConfigJson(),
  writeOpsConfigJson: (data) => writeOpsConfigJson(data),
  localKvGet: (key) => dbApi.localKvGet(key),
  localKvSet: (key, value) => dbApi.localKvSet(key, value),
  localKvRemove: (key) => dbApi.localKvRemove(key),
  localKvKeys: () => dbApi.localKvKeys(),
  dbAction: (...args) => {
    if (typeof dbApi.dbActionSync === 'function') {
      return dbApi.dbActionSync(...args)
    }
    const r = dbApi.dbAction(...args)
    // NeDB returns Promises; sync IPC cannot await them
    if (r && typeof r.then === 'function') {
      throw new Error('dbAction sync is only available with sqlite (Node >= 22)')
    }
    return r
  },
  nodePtyCheck: () => {
    try {
      return !!require('node-pty')
    } catch (err) {
      log.error('Failed to load node-pty:', err)
      return false
    }
  },
  windowMove,
  readClipboard: () => {
    return clipboard.readText()
  },
  writeClipboard: str => {
    clipboard.writeText(str)
  },
  resolve: (...args) => {
    const mapped = args.map(a => (
      typeof a === 'string' && /^[a-zA-Z]:$/.test(a)
        ? a + '\\'
        : a
    ))
    return require('path').resolve(...mapped)
  },
  join: (...args) => require('path').join(...args),
  basename: (...args) => require('path').basename(...args),
  showItemInFolder: (href) => {
    try {
      const fs = require('fs')
      const pathMod = require('path')
      let p = typeof href === 'string' ? href.trim() : ''
      if (!p) {
        return false
      }
      // Windows: normalize slashes so Explorer accepts the path
      if (process.platform === 'win32') {
        p = p.replace(/\//g, '\\')
      }
      if (fs.existsSync(p)) {
        shell.showItemInFolder(p)
        return true
      }
      // File missing (failed transfer etc.): open parent folder if possible
      const parent = pathMod.dirname(p)
      if (parent && parent !== p && fs.existsSync(parent)) {
        shell.openPath(parent)
        return true
      }
      return false
    } catch (e) {
      return false
    }
  },
  openExternal: (url) => {
    shell.openExternal(url)
  },
  getArgs: () => {
    return globalState.get('rawArgs')
  },
  shouldAuth: () => globalState.get('requireAuth'),
  getLoadTime: () => {
    return globalState.get('loadTime')
      ? { loadTime: globalState.get('loadTime') }
      : { initTime: globalState.get('initTime') }
  },
  setLoadTime: (loadTime) => {
    globalState.set('loadTime', loadTime)
  },
  getInitTime: () => {
    return globalState.get('initTime')
  },
  isMaximized,
  isSecondInstance: () => {
    return isTest ? false : globalState.get('isSecondInstance')
  },
  osInfo: () => {
    return Object.keys(os).map((k, i) => {
      const vf = os[k]
      if (!_.isFunction(vf)) {
        return null
      }
      let v
      try {
        v = vf()
      } catch (e) {
        return null
      }
      if (!v) {
        return null
      }
      v = JSON.stringify(v, null, 2)
      return { k, v }
    }).filter(d => d)
  },
  getInitLocale: () => {
    const config = globalState.get('config')
    const langMap = globalState.get('langMap')
    return {
      language: config?.language || 'en_us',
      langMap: langMap || {}
    }
  },
  getConstants: () => {
    return {
      sep: require('path').sep,
      ...constants,
      versions: JSON.stringify(process.versions),
      transferKeys,
      fsFunctions: [
        'run',
        'runWinCmd',
        'access',
        'statAsync',
        'lstatAsync',
        'cp',
        'abortCp',
        'mv',
        'mkdir',
        'touch',
        'chmod',
        'rename',
        'unlink',
        'rmrf',
        'readdirAsync',
        'readFile',
        'readFileAsBase64',
        'writeFile',
        'openFile',
        'zipFolder',
        'unzipFile',
        'readCustom',
        'exists',
        'readdir',
        'mkdir',
        'realpath',
        'statCustom',
        'openCustom',
        'closeCustom',
        'writeCustom',
        'getFolderSize',
        'readlink',
        'readdirWithStats'
      ]
    }
  }
}
