/**
 * Ops Center UI layout / preference — persisted to a JSON file path
 * configured under Settings → 数据库路径 (ops-ui-config.json by default).
 */

import { CHECKIN_LS_KEY, getCheckinSettings } from './ops-diary-checkin'
import { setItem } from '../../common/safe-local-storage'

export const OPS_UI_CONFIG_VERSION = 1

export function getOpsUiConfigSnapshot () {
  const store = window.store || {}
  return {
    version: OPS_UI_CONFIG_VERSION,
    exportedAt: new Date().toISOString(),
    opsUiState: store.opsUiState || {},
    opsCenterTab: store.opsCenterTab || store.opsUiState?.opsCenterTab || 'commands',
    checkinRemind: getCheckinSettings()
  }
}

export function applyOpsUiConfig (data) {
  if (!data || typeof data !== 'object') {
    throw new Error('无效的配置文件')
  }
  const store = window.store
  if (!store) throw new Error('应用未就绪')

  const ui = data.opsUiState && typeof data.opsUiState === 'object'
    ? data.opsUiState
    : {}
  const tab = data.opsCenterTab || ui.opsCenterTab || store.opsCenterTab || 'commands'
  store.opsUiState = {
    ...(store.opsUiState || {}),
    ...ui,
    opsCenterTab: tab
  }
  store.opsCenterTab = tab

  if (data.checkinRemind && typeof data.checkinRemind === 'object') {
    try {
      setItem(
        CHECKIN_LS_KEY,
        JSON.stringify(data.checkinRemind)
      )
    } catch {
      // ignore
    }
  }
  return store.opsUiState
}

/** Load ops UI config from the configured JSON path (main process). */
export function loadOpsUiConfigFromDisk () {
  try {
    if (!window.pre?.runSync) return null
    const data = window.pre.runSync('readOpsConfigJson')
    if (!data) return null
    applyOpsUiConfig(data)
    return data
  } catch (e) {
    console.error('loadOpsUiConfigFromDisk', e)
    return null
  }
}

/** Persist current ops UI config to the configured JSON path. */
export function saveOpsUiConfigToDisk () {
  try {
    if (!window.pre?.runSync) return null
    const snap = getOpsUiConfigSnapshot()
    return window.pre.runSync('writeOpsConfigJson', snap)
  } catch (e) {
    console.error('saveOpsUiConfigToDisk', e)
    return null
  }
}
