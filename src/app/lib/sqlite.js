/**
 * sqlite api wrapper
 * Updated to use two database files: one for 'data' table, one for others
 * Accepts appPath and defaultUserName as parameters to avoid electron dependency
 */

const { dirname } = require('path')
const fs = require('fs')
const uid = require('../common/uid')
const { DatabaseSync } = require('node:sqlite')
const { getResolvedDbPaths, migrateOpsUiConfigJson } = require('./db-paths-config')

// Tables whose stored data values should be encrypted at rest
const ENC_TABLES = new Set(['bookmarks', 'profiles', 'data', 'history', 'terminalCommandHistory', 'aiChatHistory'])

// Within the 'data' table, only this specific record is encrypted
const DATA_ENC_ID = 'userConfig'

// Prefix added to stored strings to mark them as encrypted
const ENC_PREFIX = 'enc:'

function createDb (appPath, defaultUserName, { enc, dec } = {}) {
  const resolved = getResolvedDbPaths()
  const {
    appDataPath,
    mainDbPath,
    dataDbPath
  } = resolved
  const dbFolder = dirname(mainDbPath)
  const dataFolder = dirname(dataDbPath)

  if (!fs.existsSync(appDataPath)) {
    fs.mkdirSync(appDataPath, { recursive: true })
  }
  if (!fs.existsSync(dbFolder)) {
    fs.mkdirSync(dbFolder, { recursive: true })
  }
  if (!fs.existsSync(dataFolder)) {
    fs.mkdirSync(dataFolder, { recursive: true })
  }
  // Create two database instances (paths overridable via db-paths.json)
  const mainDb = new DatabaseSync(mainDbPath)
  const dataDb = new DatabaseSync(dataDbPath)

  const tables = [
    'bookmarks',
    'bookmarkGroups',
    'addressBookmarks',
    'terminalThemes',
    'lastStates',
    'data',
    'quickCommands',
    'log',
    'dbUpgradeLog',
    'profiles',
    'workspaces',
    'triggers',
    'history',
    'terminalCommandHistory',
    'aiChatHistory',
    'autoRunWidgets',
    'opsTasks',
    'opsAuditLogs',
    'opsApprovalRequests',
    'opsApprovalRules',
    'opsApprovalWhitelist',
    'transferHistory',
    'fileTransfers',
    'localKv'
  ]

  // Create tables in appropriate databases
  for (const table of tables) {
    if (table === 'data') {
      dataDb.exec(`CREATE TABLE IF NOT EXISTS \`${table}\` (_id TEXT PRIMARY KEY, data TEXT)`)
    } else {
      mainDb.exec(`CREATE TABLE IF NOT EXISTS \`${table}\` (_id TEXT PRIMARY KEY, data TEXT)`)
    }
  }

  // Helper function to get the appropriate database for a table
  function getDatabase (dbName) {
    return dbName === 'data' ? dataDb : mainDb
  }

  /**
   * Encrypt a plain JSON string for storage.
   * Returns the original string when encryption is not configured.
   */
  function encryptData (jsonStr) {
    if (!enc) return jsonStr
    return ENC_PREFIX + enc(jsonStr)
  }

  /**
   * Decrypt a stored string back to plain JSON.
   * Returns the original string when decryption is not configured or the
   * value was stored without encryption.
   */
  let decryptFailCount = 0

  function decryptData (stored) {
    if (!dec || !stored) return stored
    if (!stored.startsWith(ENC_PREFIX)) return stored
    const out = dec(stored.slice(ENC_PREFIX.length))
    // safeDecrypt returns null on failure; never feed ciphertext to JSON.parse
    if (out == null) {
      throw new Error('decrypt failed')
    }
    return out
  }

  function shouldEncForRow (dbName, id) {
    if (dbName === 'data') return id === DATA_ENC_ID
    return ENC_TABLES.has(dbName)
  }

  function toDoc (row, dbName) {
    if (!row) return null
    const shouldDec = dec && shouldEncForRow(dbName, row._id)
    let raw = row.data
    try {
      raw = shouldDec ? decryptData(row.data) : row.data
    } catch (e) {
      decryptFailCount += 1
      if (decryptFailCount <= 3) {
        console.error(`Error decrypting row ${row._id}:`, e.message)
      } else if (decryptFailCount === 4) {
        console.error('[db] further decrypt/parse errors suppressed')
      }
      return {
        _id: row._id
      }
    }
    let r = {}
    try {
      r = JSON.parse(raw || '{}')
    } catch (e) {
      decryptFailCount += 1
      if (decryptFailCount <= 3) {
        console.error(`Error parsing JSON for row ${row._id}:`, e.message)
      } else if (decryptFailCount === 4) {
        console.error('[db] further decrypt/parse errors suppressed')
      }
    }
    return {
      ...r,
      _id: row._id
    }
  }

  function toRow (doc, dbName) {
    const _id = doc._id || doc.id || uid()
    const copy = { ...doc }
    delete copy._id
    delete copy.id
    const jsonStr = JSON.stringify(copy)
    return {
      _id,
      data: enc && shouldEncForRow(dbName, _id) ? encryptData(jsonStr) : jsonStr
    }
  }

  function dbActionSync (dbName, op, ...args) {
    if (op === 'compactDatafile') {
      return
    }
    if (!tables.includes(dbName)) {
      return console.error(`Table ${dbName} does not exist`)
    }

    // Get the appropriate database for this table
    const db = getDatabase(dbName)

    if (op === 'find') {
      const sql = `SELECT * FROM \`${dbName}\``
      const stmt = db.prepare(sql)
      const rows = stmt.all()
      return (rows || []).map(row => toDoc(row, dbName)).filter(Boolean)
    } else if (op === 'findOne') {
      const query = args[0] || {}
      const sql = `SELECT * FROM \`${dbName}\` WHERE _id = ? LIMIT 1`
      const params = [query._id]
      const stmt = db.prepare(sql)
      const row = stmt.get(...params)
      return toDoc(row, dbName)
    } else if (op === 'insert') {
      const inserts = Array.isArray(args[0]) ? args[0] : [args[0]]
      const inserted = []
      for (const doc of inserts) {
        const { _id, data } = toRow(doc, dbName)
        const stmt = db.prepare(`INSERT OR REPLACE INTO \`${dbName}\` (_id, data) VALUES (?, ?)`)
        stmt.run(_id, data)
        inserted.push({ ...doc, _id })
      }
      return Array.isArray(args[0]) ? inserted : inserted[0]
    } else if (op === 'remove') {
      const query = args[0] || {}
      const sql = `DELETE FROM \`${dbName}\` WHERE _id = ?`
      const params = [query._id]
      const stmt = db.prepare(sql)
      const res = stmt.run(...params)
      return res.changes
    } else if (op === 'update') {
      const query = args[0]
      const updateObj = args[1]
      const options = args[2] || {}
      const { upsert = false } = options
      const qid = query._id || query.id
      const newData = updateObj.$set || updateObj
      const { _id, data } = toRow({
        _id: qid,
        ...newData
      }, dbName)
      let stmt
      let res
      if (upsert) {
        stmt = db.prepare(`REPLACE INTO \`${dbName}\` (_id, data) VALUES (?, ?)`)
        res = stmt.run(_id, data)
      } else {
        stmt = db.prepare(`UPDATE \`${dbName}\` SET data = ? WHERE _id = ?`)
        res = stmt.run(data, qid)
      }
      return res.changes
    }
  }

  // Keep Promise API for existing callers that use .then / .catch
  async function dbAction (dbName, op, ...args) {
    return dbActionSync(dbName, op, ...args)
  }

  function localKvGet (key) {
    const doc = dbActionSync('localKv', 'findOne', { _id: String(key) })
    if (!doc || doc.value === undefined || doc.value === null) return null
    return String(doc.value)
  }

  function localKvSet (key, value) {
    dbActionSync('localKv', 'insert', {
      _id: String(key),
      value: value == null ? '' : String(value)
    })
    return true
  }

  function localKvRemove (key) {
    return dbActionSync('localKv', 'remove', { _id: String(key) })
  }

  function localKvKeys () {
    const rows = dbActionSync('localKv', 'find') || []
    return rows.map(r => r._id).filter(Boolean)
  }

  migrateOpsUiConfigJson(localKvGet, localKvSet)

  function getDbPaths () {
    return {
      engine: 'sqlite',
      ...getResolvedDbPaths(),
      appDataPath,
      dbFolder,
      mainDbPath,
      dataDbPath
    }
  }

  return {
    dbAction,
    dbActionSync,
    tables,
    getDbPaths,
    localKvGet,
    localKvSet,
    localKvRemove,
    localKvKeys
  }
}

module.exports = {
  createDb
}
