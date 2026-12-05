/**
 * Bridge live tab snapshots between the main window and the standalone Ops window.
 * Diary data syncs via DB KV + BroadcastChannel; tabs live only in the main process memory.
 */

const CHANNEL = 'electerm-ops-tabs'

function pickTab (t) {
  if (!t) return null
  return {
    id: t.id,
    title: t.title,
    host: t.host,
    username: t.username,
    type: t.type,
    status: t.status,
    localShell: t.localShell,
    encode: t.encode
  }
}

export function startOpsWindowBridge (store) {
  if (typeof BroadcastChannel === 'undefined' || !store) return () => {}
  let ch
  try {
    ch = new BroadcastChannel(CHANNEL)
  } catch (e) {
    return () => {}
  }

  const standalone = (() => {
    try {
      return new URLSearchParams(window.location.search).get('standaloneOps') === '1'
    } catch (e2) {
      return false
    }
  })()

  if (standalone) {
    ch.onmessage = (ev) => {
      const data = ev.data
      if (!data || data.type !== 'tabs') return
      store.opsMirrorTabs = Array.isArray(data.tabs) ? data.tabs : []
      store.opsMirrorActiveTabId = data.activeTabId || ''
    }
    ch.postMessage({ type: 'request-tabs' })
    return () => {
      try { ch.close() } catch (e3) {}
    }
  }

  const publish = () => {
    const tabs = (store.tabs || []).map(pickTab).filter(Boolean)
    ch.postMessage({
      type: 'tabs',
      tabs,
      activeTabId: store.activeTabId || ''
    })
  }

  ch.onmessage = (ev) => {
    if (ev.data?.type === 'request-tabs') publish()
  }

  const timer = setInterval(publish, 2000)
  publish()
  return () => {
    clearInterval(timer)
    try { ch.close() } catch (e4) {}
  }
}
