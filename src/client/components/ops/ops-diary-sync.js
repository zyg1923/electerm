/**
 * Workbench sync helpers for ops diary (history query + batch supplement).
 *
 * Rules:
 * - Missing-day judgment ignores rest days (weekends / holidays).
 * - Upload never skips rest days: if a local diary exists with real content, sync it.
 * - After local save without send: listen workbench records; still missing → 未同步.
 */

import { message } from 'antd'
import {
  fillMissingDiaryEntries,
  hasDiaryUploadableContent,
  listDiaryEntries,
  listUnsyncedWrittenEntries,
  markDiaryTransferred,
  markDiaryUnsynced
} from './ops-diary'
import {
  getScheduleRestInfo,
  getScheduleSettings,
  listMissingDiaryDates
} from './ops-diary-schedule'
import { toDateKey } from './ops-diary-calendar'
import {
  findExistingDaily,
  isValidRemoteDailyId,
  submitDaily
} from './ops-workbench-api'
import {
  listDiaryProjects,
  pickDefaultProject,
  setLastProjectId
} from './ops-diary-projects'

const LISTEN_ATTEMPTS = 3
const LISTEN_GAP_MS = 8000
const LISTEN_START_DELAY_MS = 2000
/** in-flight listen jobs by diary id */
const listenJobs = new Map()

function sleep (ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

/**
 * Entries to push to workbench in [from,to] (optional range = all).
 * Includes rest-day diaries — only "缺报判断" ignores rest days.
 */
export function listPendingUploadEntries (fromKey, toKey) {
  return listUnsyncedWrittenEntries(fromKey, toKey)
}

/**
 * One-shot: if workbench already has this day/project, mark local synced.
 */
export async function listenDiaryRemoteOnce (entry) {
  if (!entry?.id) return { synced: false }
  const latest = listDiaryEntries().find(x => x.id === entry.id) || entry
  if (latest.transferred) {
    return { synced: true, remoteId: latest.remoteDailyId || null }
  }
  if (!hasDiaryUploadableContent(latest)) {
    return { synced: false, skipped: true }
  }
  const found = await findExistingDaily(latest)
  if (found.exists && (found.remoteId || isValidRemoteDailyId(latest.remoteDailyId))) {
    const rid = found.remoteId || String(latest.remoteDailyId)
    markDiaryTransferred(latest, rid)
    return { synced: true, remoteId: rid }
  }
  return { synced: false }
}

/**
 * Poll workbench history a few times; if still absent → mark 未同步.
 */
export async function listenDiaryUntilSyncedOrMark (entry, {
  attempts = LISTEN_ATTEMPTS,
  gapMs = LISTEN_GAP_MS
} = {}) {
  if (!entry?.id) return { synced: false }
  for (let i = 0; i < attempts; i++) {
    const cur = listDiaryEntries().find(x => x.id === entry.id) || entry
    if (cur.transferred) {
      return { synced: true, remoteId: cur.remoteDailyId || null }
    }
    try {
      const r = await listenDiaryRemoteOnce(cur)
      if (r.synced) return r
      if (r.skipped) return r
    } catch (err) {
      console.debug('diary remote listen failed', cur.date, err)
    }
    if (i < attempts - 1) await sleep(gapMs)
  }
  const last = listDiaryEntries().find(x => x.id === entry.id) || entry
  if (!last.transferred && hasDiaryUploadableContent(last)) {
    markDiaryUnsynced(last)
  }
  return { synced: false }
}

/**
 * After save without send: start background listen (debounced per id).
 */
export function scheduleDiaryRemoteListen (entry) {
  if (!entry?.id || entry.transferred) return
  if (!hasDiaryUploadableContent(entry)) return
  const prev = listenJobs.get(entry.id)
  if (prev?.timer) clearTimeout(prev.timer)
  if (prev?.abort) prev.abort.cancelled = true
  const abort = { cancelled: false }
  const timer = setTimeout(() => {
    listenJobs.set(entry.id, { abort, timer: null })
    listenDiaryUntilSyncedOrMark(entry).finally(() => {
      const cur = listenJobs.get(entry.id)
      if (cur?.abort === abort) listenJobs.delete(entry.id)
    })
  }, LISTEN_START_DELAY_MS)
  listenJobs.set(entry.id, { abort, timer })
}

/**
 * Light background reconcile for a few pending rows (period host poll).
 */
export async function reconcileUnsyncedDiaries ({ limit = 5, minAgeMs = 60 * 1000 } = {}) {
  const now = Date.now()
  const pending = listPendingUploadEntries()
    .filter(e => {
      const checked = Number(e.syncCheckedAt) || 0
      return !checked || (now - checked >= minAgeMs)
    })
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
    .slice(0, limit)
  let synced = 0
  for (const e of pending) {
    if (listenJobs.has(e.id)) continue
    try {
      const r = await listenDiaryRemoteOnce(e)
      if (r.synced) synced++
      else if (!r.skipped) markDiaryUnsynced(e)
    } catch (err) {
      console.debug('reconcile unsynced failed', e.date, err)
    }
  }
  return { checked: pending.length, synced }
}

/**
 * Transfer one diary using workbench history structure for remote id.
 * Rest days are allowed — caller decides what to sync.
 * @returns {string|null} remoteDailyId
 */
export async function syncDiaryEntryToWorkbench (entry) {
  if (!entry?.projectId) {
    throw new Error('请先选择项目后再传输日志')
  }
  const content = String(entry.content || '').trim()
  if (!content || content === '（待补充）') {
    throw new Error('请先填写日志内容')
  }
  const found = await findExistingDaily(entry)
  const knownId = isValidRemoteDailyId(entry.remoteDailyId)
    ? String(entry.remoteDailyId)
    : found.remoteId
  const body = await submitDaily({
    ...entry,
    id: undefined,
    remoteDailyId: knownId || undefined
  })
  const rid = body?.__remoteDailyId || knownId || found.remoteId
  markDiaryTransferred(entry, rid)
  if (entry.projectId) setLastProjectId(entry.projectId)
  return rid ? String(rid) : null
}

/**
 * Period-end one-click:
 * 1) create local stubs for missing *workdays* only (rest days ignored)
 * 2) transfer all unsynced written rows — including rest-day logs
 */
export async function supplementPeriodDiaries (range) {
  if (!range?.from || !range?.to) {
    return { created: 0, transferred: 0, failed: 0, restUploaded: 0, unsynced: 0 }
  }
  const proj = pickDefaultProject(listDiaryProjects())
  const byDate = new Map()
  for (const e of listDiaryEntries()) {
    if (!e?.date) continue
    if (!byDate.has(e.date)) byDate.set(e.date, [])
    byDate.get(e.date).push(e)
  }
  const today = toDateKey(new Date())
  // Judgment: skip rest days when creating "missing" stubs
  const missing = listMissingDiaryDates(range.from, range.to, byDate, getScheduleSettings())
    .filter(k => k <= today)
  const created = fillMissingDiaryEntries(missing, proj)
  // Upload: any local diary with content — rest day + 未同步 included
  const pending = listPendingUploadEntries(range.from, range.to)
  let transferred = 0
  let failed = 0
  let restUploaded = 0
  for (const e of pending) {
    try {
      const rid = await syncDiaryEntryToWorkbench(e)
      if (rid) {
        transferred++
        if (getScheduleRestInfo(e.date).isRest) restUploaded++
      } else {
        failed++
      }
    } catch (err) {
      failed++
      console.debug('supplement transfer failed', e.date, err)
    }
  }
  return {
    created: created.length,
    transferred,
    failed,
    pending: pending.length,
    missing: missing.length,
    unsynced: pending.length,
    restUploaded
  }
}

export function openDiaryCenter () {
  try {
    window.store?.openOpsCenter?.('diary')
  } catch (e) {}
}

export function reportSupplementResult (r) {
  if (!r) return
  const restHint = r.restUploaded
    ? `（含休息日 ${r.restUploaded} 条）`
    : ''
  if (r.created && !r.pending) {
    message.success(`已生成本地草稿 ${r.created} 条（仅工作日缺报），请完善内容后再同步`)
  } else if (r.created) {
    message.success(`草稿 ${r.created} 条；已同步 ${r.transferred} 条${restHint}${r.failed ? `，失败 ${r.failed}` : ''}`)
  } else if (r.pending) {
    message.success(`已同步未传日报 ${r.transferred} 条${restHint}${r.failed ? `，失败 ${r.failed}` : ''}`)
  } else {
    message.info('本周期无需补充（工作日已齐且均已同步）')
  }
}
