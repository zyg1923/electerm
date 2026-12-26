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
  delete next.opsConfigJsonPath
  const file = getConfigFilePath()
  const hasAny = next.mainDbPath || next.dataDbPath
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
  return {
    ...defaults,
    mainDbPath,
    dataDbPath,
    dbFolder: dirname(mainDbPath),
    customMain: !!normalizePath(cfg.mainDbPath),
    customData: !!normalizePath(cfg.dataDbPath),
    configuredMainDbPath: normalizePath(cfg.mainDbPath) || '',
    configuredDataDbPath: normalizePath(cfg.dataDbPath) || ''
  }
}

/**
 * One-time move of the old ops-ui-config.json into localKv.
 * Layout lives in ops-ui-state; check-in mute lives in ops-diary-checkin-settings.
 */
function migrateOpsUiConfigJson (localKvGet, localKvSet) {
  const resolved = getResolvedDbPaths()
  const files = [
    resolve(resolved.dbFolder, 'ops-ui-config.json'),
    resolve(dirname(resolved.mainDbPath), 'ops-ui-config.json')
  ]
  const seen = new Set()
  for (const file of files) {
    if (!file || seen.has(file) || !fs.existsSync(file)) continue
    seen.add(file)
    let data = null
    try {
      data = JSON.parse(fs.readFileSync(file, 'utf8') || '{}')
    } catch (e) {
      continue
    }
    if (!data || typeof data !== 'object') continue
    if (!localKvGet('ops-ui-state') && data.opsUiState && typeof data.opsUiState === 'object') {
      localKvSet('ops-ui-state', JSON.stringify(data.opsUiState))
    }
    if (!localKvGet('ops-diary-checkin-settings') && data.checkinRemind && typeof data.checkinRemind === 'object') {
      localKvSet('ops-diary-checkin-settings', JSON.stringify(data.checkinRemind))
    }
    if (localKvGet('ops-ui-state') || localKvGet('ops-diary-checkin-settings')) {
      try { fs.unlinkSync(file) } catch (e) {}
    }
  }
}

module.exports = {
  getAppDataPath,
  getConfigFilePath,
  getDefaultDbPaths,
  readDbPathsConfig,
  writeDbPathsConfig,
  getResolvedDbPaths,
  migrateOpsUiConfigJson
}
