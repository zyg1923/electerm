/**
 * sync data to github gist related
 */

import { get, pick, debounce } from 'lodash-es'
import copy from 'json-deep-copy'
import { action } from 'manate'
import {
  settingMap, packInfo, syncTypes, syncDataMaps, migrateMemoryKeys,
  migrateLocalStorageMap
} from '../common/constants'
import { update, getData, dbNames } from '../common/db'
import fetch from '../common/fetch-from-server'
import download from '../common/download'
import { fixBookmarks } from '../common/db-fix'
import dayjs from 'dayjs'
import parseJsonSafe from '../common/parse-json-safe'
import { runImportTask } from '../common/import-task'
import Modal from '../components/common/modal'
import message from '../components/common/message'
import * as ls from '../common/safe-local-storage'

const e = window.translate

const {
  version: packVer
} = packInfo

// Server-managed config keys that must never be overwritten by an
// imported/synced config, because they are specific to the running
// server instance.  Overwriting tokenElecterm in particular breaks
// every subsequent WebSocket connection (terminals, sftp, transfers)
// because the token no longer matches the server's JWT secret, causing
// connections to silently fail verification — the terminal appears to
// connect but input never works until the app is restarted.
const serverManagedConfigKeys = [
  'tokenElecterm',
  'host',
  'port',
  'server',
  'wsHost',
  'wsPort',
  'useSystemTitleBar'
]

function stripServerManagedKeys (conf) {
  if (!conf || typeof conf !== 'object') return conf
  const safe = { ...conf }
  for (const k of serverManagedConfigKeys) {
    delete safe[k]
  }
  return safe
}

function isJSON (str = '') {
  return str.startsWith('[')
}

/**
 * Names of data types that are actually encrypted on upload when a
 * sync password is set.  Only these types trigger the fail-closed
 * check on download.
 */
const encryptedDataNames = new Set([
  settingMap.bookmarks,
  settingMap.profiles
])

/**
 * Decrypt sync data with fail-closed semantics.
 *
 * Only bookmarks and profiles are encrypted on upload when a sync
 * password is configured.  For those two types, plaintext JSON
 * (content starting with '[') must never be silently accepted when a
 * password is set — it could be attacker-injected data from a
 * compromised sync backend.  Instead, we reject it so the user is
 * alerted rather than silently importing untrusted data.
 *
 * For all other data types, plaintext JSON is expected even when a
 * password is set, so we accept it without error.
 */
async function decryptSyncData (str, pass, dataName) {
  if (!str) {
    return str
  }
  if (isJSON(str)) {
    if (pass && encryptedDataNames.has(dataName)) {
      throw new Error(
        'Sync data is plaintext but a sync password is configured. ' +
        'This may indicate the data was tampered with or the sync backend is compromised. ' +
        'Aborting sync download for safety.'
      )
    }
    return str
  }
  return window.pre.runGlobalAsync('decryptAsync', str, pass)
}

async function fetchData (type, func, args, token, proxy) {
  const data = {
    type,
    action: 'sync',
    func,
    args,
    token,
    proxy
  }
  return fetch(data)
}

function updateSyncServerStatusFromGist (store, gist, type) {
  const statusContent = get(gist, 'files["electerm-status.json"].content')
  const status = statusContent ? parseJsonSafe(statusContent) : undefined
  store.syncServerStatus[type] = status
}

export default (Store) => {
  Store.prototype.updateSyncSetting = function (data) {
    const { store } = window
    const nd = Object.assign({}, copy(store.config.syncSetting), data)
    if (data.giteeGistId && !data.giteeSyncPassword) {
      delete nd.giteeSyncPassword
    }
    if (data.githubGistId && !data.githubSyncPassword) {
      delete nd.githubSyncPassword
    }
    store.setConfig({
      syncSetting: nd
    })
  }

  Store.prototype.getSyncToken = function (type) {
    if (type === syncTypes.custom || type === syncTypes.cloud) {
      const arr = ['AccessToken', 'ApiUrl']
      if (type === syncTypes.custom) {
        arr.push('GistId')
      }
      return arr.map(
        p => {
          return get(window.store.config, 'syncSetting.' + type + p)
        }
      ).join('####')
    }
    if (type === syncTypes.webdav) {
      // WebDAV token format: serverUrl####username####password####skipVerify
      const serverUrl = get(window.store.config, 'syncSetting.webdavServerUrl')
      const username = get(window.store.config, 'syncSetting.webdavUsername')
      const password = get(window.store.config, 'syncSetting.webdavPassword')
      const skipVerify = get(window.store.config, 'syncSetting.webdavSkipVerify') || false
      return [serverUrl, username, password, skipVerify].join('####')
    }
    return get(window.store.config, 'syncSetting.' + type + 'AccessToken')
  }

  Store.prototype.getSyncPassword = function (type) {
    return get(window.store.config, 'syncSetting.' + type + 'SyncPassword')
  }

  Store.prototype.getSyncGistId = function (type) {
    return get(window.store.config, 'syncSetting.' + type + 'GistId')
  }

  Store.prototype.getSyncProxy = function (type) {
    return get(window.store.config, 'syncSetting.' + type + 'Proxy')
  }

  Store.prototype.testSyncToken = async function (type) {
    const { store } = window
    store.isSyncingSetting = true
    const token = store.getSyncToken(type)
    const gist = await fetchData(
      type,
      'test',
      [],
      token,
      store.getSyncProxy(type)
    )
      .catch(err => {
        console.error(err)
        return err
      })
    store.isSyncingSetting = false
    return gist
  }

  // Store.prototype.createGist = async function (type) {
  //   const { store } = window
  //   store.isSyncingSetting = true
  //   const token = store.getSyncToken(type)
  //   const data = {
  //     description: 'sync electerm data',
  //     files: {
  //       'placeholder.js': {
  //         content: 'placeholder'
  //       }
  //     },
  //     public: false
  //   }
  //   const res = await fetchData(
  //     type, 'create', [data], token, store.getSyncProxy(type)
  //   ).catch(
  //     store.onError
  //   )
  //   if (res && type !== syncTypes.custom) {
  //     store.updateSyncSetting({
  //       [type + 'GistId']: res.id,
  //       [type + 'Url']: res.html_url
  //     })
  //   }
  //   store.isSyncingSetting = false
  // }

  Store.prototype.handleClearSyncSetting = async function () {
    const { store } = window
    const currentSyncType = store.syncType
    const currentSettings = store.config.syncSetting || {}
    // Create a new object without the current sync type's settings
    const updatedSettings = Object.keys(currentSettings).reduce((acc, key) => {
      if (!key.startsWith(currentSyncType)) {
        acc[key] = currentSettings[key]
      }
      return acc
    }, {})
    store.setConfig({
      syncSetting: updatedSettings
    })
  }

  Store.prototype.uploadSettingAll = async function () {
    const { store, onSyncAll } = window
    if (store.autoSyncReady === false) {
      return
    }
    if (onSyncAll) {
      return
    }
    window.onSyncAll = true
    const types = Object.keys(syncTypes)
    for (const type of types) {
      const gistId = store.getSyncGistId(type)
      // For WebDAV, check if server URL is configured
      if (type === syncTypes.webdav) {
        const serverUrl = get(window.store.config, 'syncSetting.webdavServerUrl')
        if (serverUrl) {
          await store.uploadSetting(type)
        }
      } else if (gistId) {
        await store.uploadSetting(type)
      }
    }
    window.onSyncAll = false
  }

  Store.prototype.downloadSettingAll = async function () {
    const { store, onSyncAll } = window
    if (store.autoSyncReady === false) {
      return
    }
    if (onSyncAll) {
      return
    }
    window.onSyncAll = true
    const types = Object.keys(syncTypes)
    for (const type of types) {
      const gistId = store.getSyncGistId(type)
      if (type === syncTypes.webdav) {
        const serverUrl = get(window.store.config, 'syncSetting.webdavServerUrl')
        if (serverUrl) {
          await store.downloadSetting(type)
        }
      } else if (gistId) {
        await store.downloadSetting(type)
      }
    }
    window.onSyncAll = false
  }

  Store.prototype.uploadSetting = async function (type) {
    if (window[type + 'IsSyncing']) {
      return false
    }
    window[type + 'IsSyncing'] = true
    const { store } = window
    store.isSyncingSetting = true
    store.isSyncUpload = true
    await store.uploadSettingAction(type).catch(store.onError)
    store.isSyncingSetting = false
    store.isSyncUpload = false
    window[type + 'IsSyncing'] = false
  }

  Store.prototype.previewServerData = async function (type) {
    const { store } = window
    const token = store.getSyncToken(type)
    const gistId = store.getSyncGistId(type)

    // Handle WebDAV preview differently
    if (type === syncTypes.webdav) {
      const gist = await fetchData(
        type,
        'download',
        [],
        token,
        store.getSyncProxy(type)
      )
      if (gist && gist.files) {
        const statusContent = get(gist, 'files["electerm-status.json"].content')
        const status = statusContent ? parseJsonSafe(statusContent) : undefined
        store.syncServerStatus[type] = status
      }
      return gist
    }

    const gist = await fetchData(
      type,
      'getOne',
      [gistId],
      token,
      store.getSyncProxy(type)
    )
    updateSyncServerStatusFromGist(store, gist, type)
    return gist
  }

  Store.prototype.previewServerDataWithCompare = async function (type) {
    const { store } = window
    const token = store.getSyncToken(type)
    const gistId = store.getSyncGistId(type)
    const pass = store.getSyncPassword(type)
    const { names } = store.getDataSyncNames()

    // Get server data
    let serverGist
    if (type === syncTypes.webdav) {
      serverGist = await fetchData(
        type,
        'download',
        [],
        token,
        store.getSyncProxy(type)
      )
    } else {
      serverGist = await fetchData(
        type,
        'getOne',
        [gistId],
        token,
        store.getSyncProxy(type)
      )
    }

    // Update status
    if (type === syncTypes.webdav) {
      if (serverGist && serverGist.files) {
        const statusContent = get(serverGist, 'files["electerm-status.json"].content')
        const status = statusContent ? parseJsonSafe(statusContent) : undefined
        store.syncServerStatus[type] = status
      }
    } else {
      updateSyncServerStatusFromGist(store, serverGist, type)
    }

    // Compare data
    const comparison = []
    const localData = {}
    const serverData = {}

    for (const n of names) {
      // Get local data
      const localItems = store.getItems(n)
      localData[n] = localItems

      // Get server data
      let serverStr
      if (type === syncTypes.webdav) {
        serverStr = get(serverGist, `files["${n}.json"].content`)
      } else {
        serverStr = get(serverGist, `files["${n}.json"].content`)
      }

      let serverItems = []
      if (serverStr) {
        try {
          serverStr = await decryptSyncData(serverStr, pass, n)
          serverItems = JSON.parse(serverStr)
        } catch (e) {
          console.error(`Failed to parse server data for ${n}:`, e)
        }
      }
      serverData[n] = serverItems

      // Find unique items
      const localIds = new Set(localItems.map(item => item.id))
      const serverIds = new Set(serverItems.map(item => item.id))

      const onlyLocal = localItems.filter(item => !serverIds.has(item.id))
      const onlyServer = serverItems.filter(item => !localIds.has(item.id))
      const common = localItems.filter(item => serverIds.has(item.id))

      comparison.push({
        name: n,
        localCount: localItems.length,
        serverCount: serverItems.length,
        onlyLocal: onlyLocal.length,
        onlyServer: onlyServer.length,
        common: common.length,
        localItems: onlyLocal,
        serverItems: onlyServer
      })
    }

    return {
      localData,
      serverData,
      comparison
    }
  }

  Store.prototype.uploadSettingAction = async function (type) {
    const { store } = window
    const token = store.getSyncToken(type)
    const gistId = store.getSyncGistId(type)
    // if (!gistId && type !== syncTypes.cloud && type !== syncTypes.custom) {
    //   await store.createGist(type)
    //   gistId = store.getSyncGistId(type)
    // }
    if (!gistId && type !== syncTypes.custom && type !== syncTypes.cloud && type !== syncTypes.webdav) {
      return
    }
    const pass = store.getSyncPassword(type)
    const objs = {}
    const { names, syncConfig } = store.getDataSyncNames()
    for (const n of names) {
      let str = store.getItems(n)
      const order = await getData(`${n}:order`)
      if (order && order.length) {
        str.sort((a, b) => {
          const ai = order.findIndex(r => r === a.id)
          const bi = order.findIndex(r => r === b.id)
          return ai - bi
        })
      }
      str = JSON.stringify(str)
      if (
        (n === settingMap.bookmarks || n === settingMap.profiles) &&
        pass
      ) {
        str = await window.pre.runGlobalAsync('encryptAsync', str, pass)
      }
      objs[`${n}.json`] = {
        content: str
      }
      objs[`${n}.order.json`] = {
        content: 'empty'
      }
      if (syncConfig) {
        objs['userConfig.json'] = {
          content: JSON.stringify(
            store.getSyncConfig()
          )
        }
      }
    }
    const now = Date.now()
    const status = {
      lastSyncTime: now,
      electermVersion: packVer,
      deviceName: window.pre.osInfo().find(r => r.k === 'hostname')?.v || 'unknown'
    }

    // Handle WebDAV upload differently
    if (type === syncTypes.webdav) {
      const uploadData = {}
      for (const [key, value] of Object.entries(objs)) {
        uploadData[key] = value.content
      }
      uploadData['electerm-status.json'] = JSON.stringify(status)

      const res = await fetchData(
        type,
        'upload',
        [uploadData],
        token,
        store.getSyncProxy(type)
      )
      if (res && !res.error) {
        store.updateSyncSetting({
          [type + 'LastSyncTime']: now
        })
        store.syncServerStatus[type] = status
      }
      return
    }

    const gistData = {
      description: 'sync electerm data',
      files: {
        ...objs,
        'electerm-status.json': {
          content: JSON.stringify(status)
        }
      }
    }
    const res = await fetchData(
      type,
      'update',
      [gistId, gistData],
      token,
      store.getSyncProxy(type)
    )
    if (res) {
      store.updateSyncSetting({
        [type + 'LastSyncTime']: now
      })
      updateSyncServerStatusFromGist(store, gistData, type)
    }
  }

  Store.prototype.downloadSetting = async function (type) {
    const { store } = window
    store.isSyncingSetting = true
    store.isSyncDownload = true
    await store.downloadSettingAction(type).catch(store.onError)
    store.isSyncingSetting = false
    store.isSyncDownload = false
  }

  Store.prototype.downloadSettingAction = async function (type) {
    const { store } = window
    const token = store.getSyncToken(type)
    const gistId = store.getSyncGistId(type)
    // if (!gistId && type !== syncTypes.cloud && type !== syncTypes.custom) {
    //   await store.createGist(type)
    //   gistId = store.getSyncGistId(type)
    // }
    if (!gistId && type !== syncTypes.custom && type !== syncTypes.cloud && type !== syncTypes.webdav) {
      return
    }
    const pass = store.getSyncPassword(type)

    // Handle WebDAV download differently
    if (type === syncTypes.webdav) {
      const gist = await fetchData(
        type,
        'download',
        [],
        token,
        store.getSyncProxy(type)
      )
      if (gist && gist.files) {
        const statusContent = get(gist, 'files["electerm-status.json"].content')
        const status = statusContent ? parseJsonSafe(statusContent) : undefined
        store.syncServerStatus[type] = status

        const { names, syncConfig } = store.getDataSyncNames()
        for (const n of names) {
          let str = get(gist, `files["${n}.json"].content`)
          if (!str) {
            if (n === settingMap.bookmarks) {
              throw new Error(('Seems you have a empty WebDAV folder, you can try upload first'))
            } else {
              continue
            }
          }
          str = await decryptSyncData(str, pass, n)
          let arr = JSON.parse(str)
          if (n === settingMap.terminalThemes) {
            arr = store.fixThemes(arr)
          } else if (n === settingMap.bookmarks) {
            arr = fixBookmarks(arr)
          }
          let strOrder = get(gist, `files["${n}.order.json"].content`)
          if (isJSON(strOrder)) {
            strOrder = JSON.parse(strOrder)
            arr.sort((a, b) => {
              const ai = strOrder.findIndex(r => r === a.id)
              const bi = strOrder.findIndex(r => r === b.id)
              return ai - bi
            })
          }
          store.setItems(n, arr)
        }
        if (syncConfig) {
          const userConfig = parseJsonSafe(
            get(gist, 'files["userConfig.json"].content')
          )
          if (userConfig) {
            store.setConfig(stripServerManagedKeys(userConfig))
          }
          if (userConfig && userConfig.theme) {
            store.setTheme(userConfig.theme)
          }
        }

        const up = {
          [type + 'LastSyncTime']: Date.now()
        }
        if (pass) {
          up[type + 'SyncPassword'] = pass
        }
        store.updateSyncSetting(up)
      }
      store.isSyncingSetting = false
      store.isSyncDownload = false
      return
    }

    const gist = await fetchData(
      type,
      'getOne',
      [gistId],
      token,
      store.getSyncProxy(type)
    )
    if (gist) {
      updateSyncServerStatusFromGist(store, gist, type)
    }
    const { names, syncConfig } = store.getDataSyncNames()
    for (const n of names) {
      let str = get(gist, `files["${n}.json"].content`)
      if (!str) {
        if (n === settingMap.bookmarks) {
          throw new Error(('Seems you have a empty gist, you can try use existing gist ID or upload first'))
        } else {
          continue
        }
      }
      str = await decryptSyncData(str, pass, n)
      let arr = JSON.parse(
        str
      )
      if (n === settingMap.terminalThemes) {
        arr = store.fixThemes(arr)
      } else if (n === settingMap.bookmarks) {
        arr = fixBookmarks(arr)
      }
      let strOrder = get(gist, `files["${n}.order.json"].content`)
      if (isJSON(strOrder)) {
        strOrder = JSON.parse(strOrder)
        arr.sort((a, b) => {
          const ai = strOrder.findIndex(r => r === a.id)
          const bi = strOrder.findIndex(r => r === b.id)
          return ai - bi
        })
      }
      store.setItems(n, arr)
    }
    if (syncConfig) {
      const userConfig = parseJsonSafe(
        get(gist, 'files["userConfig.json"].content')
      )
      if (userConfig) {
        store.setConfig(stripServerManagedKeys(userConfig))
      }
      if (userConfig && userConfig.theme) {
        store.setTheme(userConfig.theme)
      }
    }

    const up = {
      [type + 'LastSyncTime']: Date.now()
    }
    if (type !== syncTypes.custom) {
      Object.assign(up, {
        [type + 'GistId']: gist.id,
        [type + 'Url']: gist.html_url
      })
    }
    if (pass) {
      up[type + 'SyncPassword'] = pass
    }
    store.updateSyncSetting(up)
    store.isSyncingSetting = false
    store.isSyncDownload = false
  }

  // store.syncSetting = async (syncSetting = store.config.syncSetting || {}) => {
  //   let gist = await store.getGist(syncSetting)
  //   if (!gist) {
  //     return
  //   }
  //   gist = gist.data
  //   if (!gist.files['electerm-status.json']) {
  //     return
  //   }
  //   const status = JSON.parse(gist.files['electerm-status.json'].content)
  //   if (status.lastSyncTime > store.lastUpdateTime) {
  //     store.uploadSetting()
  //   } else if (status.lastSyncTime < store.lastUpdateTime) {
  //     store.downloadSetting()
  //   }
  // }

  // store.checkSettingSync = () => {
  //   if (get(store, 'config.syncSetting.autoSync')) {
  //     store.uploadSetting()
  //   }
  // }
  Store.prototype.onChangeEncrypt = function (v) {
    window.store.updateSyncSetting({
      syncEncrypt: v
    })
  }

  Store.prototype.updateLastDataUpdateTime = debounce(function () {
    const { store } = window
    store.lastDataUpdateTime = Date.now()
    update('lastDataUpdateTime', store.lastDataUpdateTime)
  }, 1000)

  Store.prototype.getMigrateNames = function () {
    // Keep widgets out: they are runtime plugin instances, not user config.
    // Settings live in objs.config instead of settingMap.setting.
    return [...new Set([...dbNames, ...(migrateMemoryKeys || [])])]
      .filter(n => n && n !== settingMap.setting && n !== settingMap.widgets)
  }

  Store.prototype.persistMigrateLocalKeys = function () {
    const { store } = window
    for (const [key, lsKey] of Object.entries(migrateLocalStorageMap || {})) {
      if (store[key] === undefined) continue
      ls.setItemJSON(lsKey, store[key])
    }
  }

  Store.prototype.handleExportAllData = async function () {
    const { store } = window
    const names = store.getMigrateNames()
    const objs = {
      type: 'electerm-migrate',
      version: packVer,
      exportedAt: Date.now()
    }
    for (const n of names) {
      const items = store.getItems(n)
      if (Array.isArray(items)) {
        objs[n] = items
        const order = await getData(`${n}:order`)
        if (order && order.length && objs[n].length) {
          objs[n].sort((a, b) => {
            const ai = order.findIndex(r => r === a.id)
            const bi = order.findIndex(r => r === b.id)
            return ai - bi
          })
        }
      } else if (items != null) {
        objs[n] = copy(items)
      } else {
        objs[n] = []
      }
    }
    objs.config = stripServerManagedKeys(copy(store.config))
    const text = JSON.stringify(objs, null, 2)
    const name = dayjs().format('YYYY-MM-DD-HH-mm-ss') + '-electerm-migrate.json'
    download(name, text)
  }

  Store.prototype.applyMigrateImport = async function (objs) {
    const { store } = window
    const allNames = store.getMigrateNames().filter(n => objs[n] !== undefined)
    const names = allNames.filter(n => Array.isArray(objs[n]))
    const otherNames = allNames.filter(n => !Array.isArray(objs[n]) && objs[n] != null)
    const fixed = {}
    for (const n of names) {
      let arr = objs[n] || []
      if (n === settingMap.terminalThemes) {
        arr = store.fixThemes(arr)
      } else if (n === settingMap.bookmarks) {
        arr = fixBookmarks(arr)
      }
      fixed[n] = arr
    }
    const watchNames = names.filter(n => typeof window[`watch${n}`] !== 'undefined')
    action(() => {
      for (const n of names) {
        if (Array.isArray(store.getItems(n))) {
          store.setItems(n, [])
        }
      }
    })()
    await runImportTask({
      title: e('import') === 'import' ? '导入' : e('import'),
      batch: 200,
      stopWatchers: watchNames,
      steps: names.map((n) => {
        const arr = fixed[n]
        return {
          label: n,
          items: arr,
          process: (chunk) => {
            if (!Array.isArray(store[n])) {
              store[n] = []
            }
            store[n].push(...chunk)
          }
        }
      })
    })
    action(() => {
      for (const n of otherNames) {
        store[n] = copy(objs[n])
      }
    })()
    store.persistMigrateLocalKeys()
    if (objs.config && typeof objs.config === 'object') {
      store.updateConfig(stripServerManagedKeys(objs.config))
      if (objs.config.theme) {
        store.setTheme(objs.config.theme)
      }
    }
    message.success('导入完成，配置、主题、连接、历史与传输记录已恢复')
  }

  Store.prototype.importAll = async function (file) {
    const txt = file.fileContent !== undefined
      ? file.fileContent
      : await window.fs.readFile(file.filePath)
    let objs
    try {
      objs = JSON.parse(txt)
    } catch (err) {
      message.error('导入失败：不是有效的 JSON 文件')
      return
    }
    if (!objs || typeof objs !== 'object') {
      message.error('导入失败：文件内容无效')
      return
    }
    const bm = Array.isArray(objs.bookmarks) ? objs.bookmarks.length : 0
    const hist = Array.isArray(objs.history) ? objs.history.length : 0
    const themes = Array.isArray(objs.terminalThemes) ? objs.terminalThemes.length : 0
    const transfers = Array.isArray(objs.transferHistory) ? objs.transferHistory.length : 0
    Modal.confirm({
      title: '确认导入并覆盖？',
      content: `将覆盖当前同类数据。文件中约有 ${bm} 条连接、${hist} 条链接历史、${themes} 套主题、${transfers} 条传输历史，以及全部应用设置。`,
      okText: '导入',
      cancelText: '取消',
      onOk: () => {
        window.store.applyMigrateImport(objs)
      }
    })
  }

  Store.prototype.handleAutoSync = function (v) {
    const { store } = window
    store.updateSyncSetting({
      autoSync: v
    })
  }

  Store.prototype.toggleDataSyncSelected = function (key) {
    const { store } = window
    const {
      dataSyncSelected = 'all'
    } = store.config
    let arr = dataSyncSelected && dataSyncSelected !== 'all'
      ? dataSyncSelected.split(',')
      : Object.keys(syncDataMaps)
    if (arr.includes(key)) {
      arr = arr.filter(d => d !== key)
    } else {
      arr.push(key)
    }
    store.setConfig({
      dataSyncSelected: arr.join(',')
    })
  }
  Store.prototype.getDataSyncNames = function (all) {
    const { store } = window
    const {
      dataSyncSelected = 'all'
    } = store.config
    const syncAll = all || dataSyncSelected === 'all'
    const keys = syncAll
      ? Object.keys(syncDataMaps)
      : dataSyncSelected.split(',')
    const names = keys
      .filter(d => d !== 'settings')
      .map(d => syncDataMaps[d]).flat()
    const syncConfig = keys.includes('settings')
    return {
      names,
      syncConfig
    }
  }
  Store.prototype.getSyncConfig = function () {
    const { store } = window
    const configSyncKeys = [
      'keepaliveInterval',
      'rightClickSelectsWord',
      'pasteWhenContextMenu',
      'ctrlOrMetaOpenTerminalLink',
      'hotkey',
      'sshReadyTimeout',
      'transferChunkSize',
      'transferChunkSizeUnit',
      'transferConcurrency',
      'transferChunkEnabled',
      'scrollback',
      'fontSize',
      'execWindows',
      'execMac',
      'execLinux',
      'execWindowsArgs',
      'execMacArgs',
      'execLinuxArgs',
      'disableSshHistory',
      'disableTransferHistory',
      'terminalType',
      'keepaliveCountMax',
      'saveTerminalLogToFile',
      'checkUpdateOnStart',
      'cursorBlink',
      'cursorStyle',
      'terminalWordSeparator',
      'confirmBeforeExit',
      'autoRefreshWhenSwitchToSftp',
      'addTimeStampToTermLog',
      'showHiddenFilesOnSftpStart',
      'terminalInfos',
      'remoteMonitorBarEnabled',
      'remoteMonitorBarItems',
      'filePropsEnabled',
      'hideIP',
      'terminalTimeout',
      'theme',
      'language',
      'copyWhenSelect',
      'customCss',
      'dataSyncSelected',
      'baseURLAI',
      'modelAI',
      'roleAI',
      'languageAI',
      'proxyAI',
      'disableDeveloperTool',
      'terminalBackgroundText',
      'terminalBackgroundTextSize',
      'terminalBackgroundTextColor',
      'terminalBackgroundTextFontFamily'
    ]
    return pick(store.config, configSyncKeys)
  }
}
