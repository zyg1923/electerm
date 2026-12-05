/**
 * Workbench sync helpers for ops diary (history query + batch supplement).
 *
 * Rules:
 * - Missing-day judgment ignores rest days (weekends / holidays).
 * - Upload never skips rest days: if a local diary exists with real content, sync it.
 * - Sync only on explicit user action (打开日志页 / 传输)，不后台轮询重试。
 */

import { notification } from '../common/notification'
import {
  fillMissingDiaryEntries,
  hasDiaryUploadableContent,
  isRemoteDailyIdTaken,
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
    // 远程 id 已被其它本地日志占用（常见于改日期后仍挂着旧 remoteDailyId）→ 不当作已同步
    if (isRemoteDailyIdTaken(rid, latest.id)) {
      return { synced: false, conflict: true, remoteId: rid }
    }
    markDiaryTransferred(latest, rid)
    return { synced: true, remoteId: rid }
  }
  return { synced: false }
}

/** One-shot listen (no multi-attempt loop). */
export async function listenDiaryUntilSyncedOrMark (entry) {
  if (!entry?.id) return { synced: false }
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
  const last = listDiaryEntries().find(x => x.id === entry.id) || entry
  if (!last.transferred && hasDiaryUploadableContent(last)) {
    markDiaryUnsynced(last)
  }
  return { synced: false }
}

/**
 * @deprecated 保存后不再自动后台监听；保留空实现以免旧调用报错。
 */
export function scheduleDiaryRemoteListen () {
  // no-op: 用户打开日志页 / 点传输时再请求工作台
}

/**
 * @deprecated 周期宿主不再后台 reconcile；保留空实现。
 */
export async function reconcileUnsyncedDiaries () {
  return { checked: 0, synced: 0 }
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
  let knownId = isValidRemoteDailyId(entry.remoteDailyId)
    ? String(entry.remoteDailyId)
    : found.remoteId
  // 改日期后残留的 remoteDailyId 若已被其它行占用，强制新建，避免两天共用一个远程 id
  if (knownId && isRemoteDailyIdTaken(knownId, entry.id)) {
    knownId = undefined
  }
  // findExisting 命中但已被其它本地行占用 → 也走新建
  if (found.remoteId && isRemoteDailyIdTaken(found.remoteId, entry.id)) {
    knownId = undefined
  }
  const body = await submitDaily({
    ...entry,
    id: undefined,
    remoteDailyId: knownId || undefined
  })
  const rid = body?.__remoteDailyId || knownId || (
    found.remoteId && !isRemoteDailyIdTaken(found.remoteId, entry.id)
      ? found.remoteId
      : undefined
  )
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
  const toast = (type, text) => {
    // 同步结果与打卡提醒统一右下角
    const api = notification[type] || notification.info
    api({
      message: text,
      placement: 'bottom-right',
      duration: 5
    })
  }
  if (r.created && !r.pending) {
    toast('success', `已生成本地草稿 ${r.created} 条（仅工作日缺报），请完善内容后再同步`)
  } else if (r.created) {
    toast('success', `草稿 ${r.created} 条；已同步 ${r.transferred} 条${restHint}${r.failed ? `，失败 ${r.failed}` : ''}`)
  } else if (r.pending) {
    toast('success', `已同步未传日报 ${r.transferred} 条${restHint}${r.failed ? `，失败 ${r.failed}` : ''}`)
  } else {
    toast('info', '本周期无需补充（工作日已齐且均已同步）')
  }
}
