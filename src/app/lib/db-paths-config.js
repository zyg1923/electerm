/**
 * Custom SQLite / ops-config path overrides.
 * Stored outside the DBs themselves (chicken-and-egg):
 *   <DATA_PATH|appData/electerm>/db-paths.json
 */

const { resolve, dirname } = require('path')
const fs = require('fs')
const { appPath, defaultUserName } = require('../common/app-props')

function getAppDataPath () {
  return process.env.DATA_PATH || resolve(appPath, 'electerm')
}

function getConfigFilePath () {
  return resolve(getAppDataPath(), 'db-paths.json')
}

function getDefaultDbPaths () {
  const appDataPath = getAppDataPath()
  const dbFolder = resolve(appDataPath, 'users', defaultUserName)
  return {
    appDataPath,
    dbFolder,
    mainDbPath: resolve(dbFolder, 'electerm.db'),
    dataDbPath: resolve(dbFolder, 'electerm_data.db'),
    opsConfigJsonPath: resolve(dbFolder, 'ops-ui-config.json'),
    configFilePath: getConfigFilePath()
  }
}

function readDbPathsConfig () {
  const file = getConfigFilePath()
  try {
    if (!fs.existsSync(file)) return {}
    const raw = fs.readFileSync(file, 'utf8')
    const parsed = JSON.parse(raw || '{}')
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch (e) {
    return {}
  }
}

function normalizePath (p) {
  if (p == null || p === '') return null
  const s = String(p).trim()
  return s || null
}

function writeDbPathsConfig (partial = {}) {
  const appDataPath = getAppDataPath()
  if (!fs.existsSync(appDataPath)) {
    fs.mkdirSync(appDataPath, { recursive: true })
  }
  const prev = readDbPathsConfig()
  const next = {
    ...prev,
    ...partial
  }
  // empty string clears override
  if (next.mainDbPath === '' || next.mainDbPath == null) delete next.mainDbPath
  if (next.dataDbPath === '' || next.dataDbPath == null) delete next.dataDbPath
  if (next.opsConfigJsonPath === '' || next.opsConfigJsonPath == null) {
    delete next.opsConfigJsonPath
  }
  const file = getConfigFilePath()
  const hasAny = next.mainDbPath || next.dataDbPath || next.opsConfigJsonPath
  if (!hasAny) {
    if (fs.existsSync(file)) fs.unlinkSync(file)
    return getResolvedDbPaths()
  }
  fs.writeFileSync(file, JSON.stringify(next, null, 2), 'utf8')
  return getResolvedDbPaths()
}

/**
 * Resolve effective paths (defaults + overrides).
 */
function getResolvedDbPaths () {
  const defaults = getDefaultDbPaths()
  const cfg = readDbPathsConfig()
  const mainDbPath = normalizePath(cfg.mainDbPath) || defaults.mainDbPath
  const dataDbPath = normalizePath(cfg.dataDbPath) || defaults.dataDbPath
  const opsConfigJsonPath = normalizePath(cfg.opsConfigJsonPath) || defaults.opsConfigJsonPath
  return {
    ...defaults,
    mainDbPath,
    dataDbPath,
    opsConfigJsonPath,
    dbFolder: dirname(mainDbPath),
    customMain: !!normalizePath(cfg.mainDbPath),
    customData: !!normalizePath(cfg.dataDbPath),
    customOpsConfig: !!normalizePath(cfg.opsConfigJsonPath),
    configuredMainDbPath: normalizePath(cfg.mainDbPath) || '',
    configuredDataDbPath: normalizePath(cfg.dataDbPath) || '',
    configuredOpsConfigJsonPath: normalizePath(cfg.opsConfigJsonPath) || ''
  }
}

function readOpsConfigJson () {
  const { opsConfigJsonPath } = getResolvedDbPaths()
  try {
    if (!opsConfigJsonPath || !fs.existsSync(opsConfigJsonPath)) return null
    const raw = fs.readFileSync(opsConfigJsonPath, 'utf8')
    const parsed = JSON.parse(raw || '{}')
    return parsed && typeof parsed === 'object' ? parsed : null
  } catch (e) {
    return null
  }
}

function writeOpsConfigJson (data) {
  const { opsConfigJsonPath } = getResolvedDbPaths()
  if (!opsConfigJsonPath) {
    throw new Error('opsConfigJsonPath not set')
  }
  const dir = dirname(opsConfigJsonPath)
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true })
  }
  fs.writeFileSync(
    opsConfigJsonPath,
    JSON.stringify(data == null ? {} : data, null, 2),
    'utf8'
  )
  return { ok: true, path: opsConfigJsonPath }
}

module.exports = {
  getAppDataPath,
  getConfigFilePath,
  getDefaultDbPaths,
  readDbPathsConfig,
  writeDbPathsConfig,
  getResolvedDbPaths,
  readOpsConfigJson,
  writeOpsConfigJson
}
