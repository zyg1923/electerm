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
import deepCopy from 'json-deep-copy'
import { refsStatic } from '../components/common/ref'
import dataCompare from '../common/data-compare'
import { saveOpsUiConfigToDisk } from '../components/ops/ops-ui-config'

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
    ls.setItemJSON(opsDiaryLsKey, store.opsDiaryEntries || [])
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

  // Cross-window sync (main ↔ 运维中心独立窗)：localStorage 变更时刷新内存
  window.addEventListener('storage', (ev) => {
    if (!ev.key) return
    if (ev.key === opsDiaryLsKey) {
      store.opsDiaryEntries = ls.getItemJSON(opsDiaryLsKey, [])
    } else if (ev.key === opsDiaryEventsLsKey) {
      store.opsDiaryEvents = ls.getItemJSON(opsDiaryEventsLsKey, [])
    } else if (ev.key === opsDiaryTimedRemindsLsKey) {
      store.opsDiaryTimedReminds = ls.getItemJSON(opsDiaryTimedRemindsLsKey, [])
    } else if (ev.key === opsUiLsKey) {
      const ui = ls.getItemJSON(opsUiLsKey, {})
      store.opsUiState = ui
      if (ui.opsCenterTab) store.opsCenterTab = ui.opsCenterTab
    }
  })
}

/**
 * @param {object} store
 * @param {{ light?: boolean }} [opts] light=true for standalone Ops window —
 *   only persist ops localStorage keys, skip DB/config/title side-effects that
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
      // Update snapshot immediately before async DB writes to prevent
      // race conditions: a second autoRun firing before the first
      // completes would see stale oldState and re-insert the same items,
      // causing NeDB unique constraint errors.
      refsStatic.add('oldState-' + name, deepCopy(n) || [])
      await Promise.all([
        ...removed.map(item => remove(name, item.id)),
        ...updated.map(item => update(item.id, item, name, false)),
        added.length ? insert(name, added) : Promise.resolve()
      ])
      if (orderChanged) {
        await update(
          `${name}:order`,
          newOrder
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
      window.pre.runGlobalAsync('saveUserConfig', store.config)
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
