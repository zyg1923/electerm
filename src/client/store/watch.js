/**
 * auto run when data change
 */

import createTitle from '../common/create-title'
import { autoRun } from 'manate'
import { update, remove, insert, dbNamesForWatch, dbNamesForSync } from '../common/db'
import {
  sftpDefaultSortSettingKey,
  checkedKeysLsKey,
  expandedKeysLsKey,
  resolutionsLsKey,
  localAddrBookmarkLsKey,
  syncServerDataKey,
  opsWizardLsKey,
  opsPlaybooksLsKey,
  opsQuickActionsLsKey,
  opsQuickRunLogsLsKey,
  opsDiaryLsKey,
  opsDiaryEventsLsKey,
  opsDiaryTimedRemindsLsKey,
  opsUiLsKey
} from '../common/constants'
import * as ls from '../common/safe-local-storage'
import { debounce, isEmpty } from 'lodash-es'
import toSimpleObj from '../common/to-simple-obj'
import { refsStatic } from '../components/common/ref'
import dataCompare from '../common/data-compare'
import { saveOpsUiConfigToDisk } from '../components/ops/ops-ui-config'
import { mergeDiaryEntryLists } from '../components/ops/ops-diary'

function watchOpsLocalState (store) {
  autoRun(() => {
    ls.setItemJSON(opsWizardLsKey, store.opsWizardState || { activeTool: 'chmod', forms: {} })
    return store.opsWizardState
  }, func => debounce(func, 300)).start()

  autoRun(() => {
    ls.setItemJSON(opsUiLsKey, store.opsUiState || {})
    try {
      saveOpsUiConfigToDisk()
    } catch (e) {}
    return store.opsUiState
  }, func => debounce(func, 500)).start()

  autoRun(() => {
    ls.setItemJSON(opsPlaybooksLsKey, store.opsPlaybooks || [])
    return store.opsPlaybooks
  }, func => debounce(func, 300)).start()

  autoRun(() => {
    ls.setItemJSON(opsQuickActionsLsKey, store.opsQuickActions || [])
    return store.opsQuickActions
  }, func => debounce(func, 300)).start()

  autoRun(() => {
    ls.setItemJSON(opsQuickRunLogsLsKey, store.opsQuickRunLogs || [])
    return store.opsQuickRunLogs
  }, func => debounce(func, 300)).start()

  autoRun(() => {
    const local = store.opsDiaryEntries || []
    const disk = ls.getItemJSON(opsDiaryLsKey, [])
    const merged = mergeDiaryEntryLists(local, Array.isArray(disk) ? disk : [])
    ls.setItemJSON(opsDiaryLsKey, merged)
    return store.opsDiaryEntries
  }, func => debounce(func, 300)).start()

  autoRun(() => {
    ls.setItemJSON(opsDiaryEventsLsKey, store.opsDiaryEvents || [])
    return store.opsDiaryEvents
  }, func => debounce(func, 300)).start()

  autoRun(() => {
    ls.setItemJSON(opsDiaryTimedRemindsLsKey, store.opsDiaryTimedReminds || [])
    return store.opsDiaryTimedReminds
  }, func => debounce(func, 300)).start()

  // Cross-window sync (main ↔ 运维中心独立窗)：DB KV + BroadcastChannel
  ls.subscribeKvChange((msg) => {
    const key = msg?.key
    if (!key) return
    if (key === opsDiaryLsKey) {
      const disk = ls.getItemJSON(opsDiaryLsKey, [])
      const diskArr = Array.isArray(disk) ? disk : []
      store.opsDiaryEntries = mergeDiaryEntryLists(
        store.opsDiaryEntries || [],
        diskArr
      )
    } else if (key === opsDiaryEventsLsKey) {
      store.opsDiaryEvents = ls.getItemJSON(opsDiaryEventsLsKey, [])
    } else if (key === opsDiaryTimedRemindsLsKey) {
      store.opsDiaryTimedReminds = ls.getItemJSON(opsDiaryTimedRemindsLsKey, [])
    } else if (key === opsUiLsKey) {
      const ui = ls.getItemJSON(opsUiLsKey, {})
      store.opsUiState = ui
      if (ui.opsCenterTab) store.opsCenterTab = ui.opsCenterTab
    }
  })
}

/**
 * @param {object} store
 * @param {{ light?: boolean }} [opts] light=true for standalone Ops window —
 *   only persist ops DB-KV keys, skip DB/config/title side-effects that
 *   fight the main window and can crash the second renderer.
 */
export default (store, opts = {}) => {
  if (opts.light) {
    watchOpsLocalState(store)
    return
  }

  for (const name of dbNamesForWatch) {
    // ai chat history changes on every streaming tick (200ms polls,
    // per-chunk agent updates); debounce to coalesce them into one
    // db write after the stream pauses
    const schedule = name === 'aiChatHistory' || name === 'fileTransfers'
      ? func => debounce(func, name === 'fileTransfers' ? 1500 : 1000)
      : undefined
    window[`watch${name}`] = autoRun(async () => {
      const n = store.getItems(name)
      if (window.migrating || store.initLoadingData) {
        return
      }
      if (!Array.isArray(n)) {
        return store[name]
      }
      const old = refsStatic.get('oldState-' + name)
      const { updated, added, removed } = dataCompare(
        old,
        n
      )
      const newOrder = (n || []).map(d => d.id)
      // with large collections (thousands of bookmarks) this autoRun fires
      // often; when neither content nor order changed, skip the deep-copy
      // snapshot and the DB writes entirely
      const orderChanged = !old ||
        old.length !== (n || []).length ||
        old.some((d, i) => d.id !== newOrder[i])
      if (!updated.length && !added.length && !removed.length && !orderChanged) {
        return store[name]
      }
      // Snapshot as plain JSON (not manate Proxy) — IPC structured clone
      // rejects Proxies with "An object could not be cloned."
      try {
        const plainN = toSimpleObj(n) || []
        refsStatic.add('oldState-' + name, plainN)
        const plainUpdated = (updated || [])
          .map(item => toSimpleObj(item))
          .filter(item => item && (item.id || item._id))
        const plainAdded = (toSimpleObj(added) || [])
          .filter(item => item && typeof item === 'object')
        const plainOrder = (toSimpleObj(newOrder) || [])
          .map(id => (id == null ? '' : String(id)))
          .filter(Boolean)
        await Promise.all([
          ...removed.map(item => remove(name, item.id || item._id)),
          ...plainUpdated.map(item => update(item.id || item._id, item, name, false)),
          plainAdded.length ? insert(name, plainAdded) : Promise.resolve()
        ])
        if (orderChanged) {
          await update(
            `${name}:order`,
            plainOrder
          )
        }
        if (name === 'bookmarks') {
          store.bookmarksMap = new Map(
            n.map(d => [d.id, d])
          )
        }
        await store.updateLastDataUpdateTime()
        if (dbNamesForSync.includes(name)) {
          const syncSetting = store.config.syncSetting || {}
          const { autoSync, autoSyncInterval, autoSyncDirection } = syncSetting
          if (autoSync && autoSyncInterval === 0) {
            if (autoSyncDirection === 'download') {
              await store.downloadSettingAll()
            } else {
              await store.uploadSettingAll()
            }
          }
        }
      } catch (e) {
        console.error(`[watch] persist ${name} failed`, e)
      }
      return store[name]
    }, schedule)
    window[`watch${name}`].start()
  }

  autoRun(async () => {
    ls.setItemJSON(resolutionsLsKey, store.resolutions)
    return store.resolutions
  }).start()

  autoRun(() => {
    if (!store.showModal) {
      store.focus()
    } else {
      store.blur()
    }
    return store.showModal
  }).start()

  autoRun(() => {
    if (!isEmpty(store.config)) {
      // Must plain-clone: store.config is a live object (may be reactive).
      window.pre.runGlobalAsync('saveUserConfig', toSimpleObj(store.config))
    }
    return store.config
  }, func => debounce(func, 100)).start()

  autoRun(() => {
    store.updateLastDataUpdateTime()
    return store.config.theme
  }, func => debounce(func, 100)).start()

  autoRun(() => {
    store.updateTabsStatus()
    return store.transferCount
  }).start()

  autoRun(() => {
    ls.setItemJSON(sftpDefaultSortSettingKey, store.sftpSortSetting)
    return store.sftpSortSetting
  }).start()

  autoRun(() => {
    ls.setItemJSON(expandedKeysLsKey, store.expandedKeys)
    return store.expandedKeys
  }).start()

  autoRun(() => {
    ls.setItemJSON(localAddrBookmarkLsKey, store.addressBookmarksLocal)
    return store.addressBookmarksLocal
  }).start()

  watchOpsLocalState(store)

  autoRun(() => {
    ls.setItemJSON(checkedKeysLsKey, store.checkedKeys)
    return store.checkedKeys
  }).start()

  autoRun(() => {
    ls.setItemJSON(syncServerDataKey, store.syncServerStatus)
    return store.syncServerStatus
  }).start()

  autoRun(() => {
    store.updateBatchInputSelectedTabIds()
    const tabs = store.getTabs()
    const { activeTabId } = store
    const tab = tabs.find(t => t.id === activeTabId)
    if (tab) {
      const title = createTitle(tab)
      window.pre.runGlobalAsync('setTitle', title)
      window.store.currentLayoutBatch = tab.batch
    }
    if (tab && store.rightPanelVisible) {
      window.store.openInfoPanelAction()
    }
    return store.activeTabId
  }).start()
}
