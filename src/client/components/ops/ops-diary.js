/**
 * Ops diary CRUD + store helpers.
 */

import uid from '../../common/uid'
import { opsDiaryLsKey } from '../../common/constants'
import { enrichDateMeta, toDateKey } from './ops-diary-calendar'
import { getItem, getItemJSON, setItem } from '../../common/safe-local-storage'

/**
 * Merge diary lists by id, keeping the newer updatedAt.
 * Prevents main/ops dual-window debounce from clobbering a just-saved entry.
 */
export function mergeDiaryEntryLists (...lists) {
  const map = new Map()
  for (const list of lists) {
    if (!Array.isArray(list)) continue
    for (const e of list) {
      if (!e?.id) continue
      const prev = map.get(e.id)
      if (!prev || (Number(e.updatedAt) || 0) >= (Number(prev.updatedAt) || 0)) {
        map.set(e.id, e)
      }
    }
  }
  return Array.from(map.values()).sort(
    (a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0)
  )
}

/** Flush current diary list to DB immediately (do not wait for watch debounce). */
export function persistDiaryEntriesNow (list) {
  try {
    const arr = Array.isArray(list) ? list : []
    setItem(opsDiaryLsKey, JSON.stringify(arr))
    // verify round-trip so "已保存" means on disk
    const check = getItemJSON(opsDiaryLsKey, null)
    if (!Array.isArray(check)) {
      console.error('[ops-diary] persist verify failed: not array')
      return false
    }
    return true
  } catch (e) {
    console.error('[ops-diary] persist failed', e)
    return false
  }
}

export function clampDiaryHours (v, fallback = 0) {
  const n = Number(v)
  if (!Number.isFinite(n) || n < 0) return fallback
  return Math.round(n * 100) / 100
}

export function createDiaryEntry (partial = {}) {
  const now = Date.now()
  const date = partial.date || toDateKey(new Date())
  const leave = !!partial.leave
  const overtime = !!partial.overtime
  const compLeave = !!partial.compLeave
  // 旧数据无此字段 → 默认不出差
  const businessTrip = !!partial.businessTrip
  let leaveHours = clampDiaryHours(partial.leaveHours, 0)
  if (leave && leaveHours <= 0) {
    leaveHours = 8
  }
  let compLeaveHours = clampDiaryHours(partial.compLeaveHours, 0)
  if (compLeave && compLeaveHours <= 0) {
    compLeaveHours = 4
  }
  const dutyType = String(partial.dutyType || (
    leave ? '1' : (compLeave ? '2' : (businessTrip ? '3' : '4'))
  ))
  const workType = String(partial.workType || '1')
  const manHour = clampDiaryHours(
    partial.manHour != null ? partial.manHour : 8,
    8
  )
  const remoteDailyId = partial.remoteDailyId != null && String(partial.remoteDailyId) !== '-1'
    ? String(partial.remoteDailyId)
    : ''
  let transferred = false
  if (partial.transferred === true) transferred = true
  else if (partial.transferred === false) transferred = false
  else if (remoteDailyId) transferred = true
  return {
    id: partial.id || uid(),
    date,
    title: String(partial.title || ''),
    content: String(partial.content || ''),
    overtime,
    overtimeHours: overtime ? clampDiaryHours(partial.overtimeHours, 0) : 0,
    leave,
    leaveHours: leave ? leaveHours : 0,
    /** workbench leave-apply type: 事假/病假/小时假… */
    leaveType: String(partial.leaveType || (leave ? '事假' : '')),
    /** 请假事由（审批用；空则回退日志正文） */
    leaveReason: leave ? String(partial.leaveReason || '') : '',
    // 调休：可与加班/请假并存（如上午调休、下午上班、晚上加班）
    compLeave,
    compLeaveHours: compLeave ? compLeaveHours : 0,
    /** 是否出差（旧数据缺省为 false） */
    businessTrip,
    projectId: String(partial.projectId || ''),
    projectName: String(partial.projectName || ''),
    dutyType,
    workType,
    remarks: String(partial.remarks || ''),
    tomorrowPlan: String(partial.tomorrowPlan || ''),
    manHour,
    // workbench snowflake id after transfer; empty until synced
    remoteDailyId,
    transferred,
    transferredAt: transferred
      ? (Number(partial.transferredAt) || now)
      : (Number(partial.transferredAt) || 0),
    /** last time we queried workbench lists for this row */
    syncCheckedAt: Number(partial.syncCheckedAt) || 0,
    /** workbench workflow ids (加班审批 / 请假申请) */
    overtimeProcessId: String(partial.overtimeProcessId || ''),
    leaveProcessId: String(partial.leaveProcessId || ''),
    overtimeApplyStatus: String(partial.overtimeApplyStatus || ''),
    leaveApplyStatus: String(partial.leaveApplyStatus || ''),
    createdAt: partial.createdAt || now,
    updatedAt: partial.updatedAt || now
  }
}

/** Real content worth syncing (excludes period-end stubs). */
export function hasDiaryUploadableContent (entry) {
  const c = String(entry?.content || '').trim()
  return !!(c && c !== '（待补充）' && entry?.projectId)
}

/**
 * Infer 调休 / 补齐请假小时 / 休息日加班 from free text (old logs).
 */
export function parseDiaryFlagsFromText (text = '') {
  const s = String(text || '')
  let compLeave = /调休/.test(s)
  let compLeaveHours = 0
  const reComp = /调休\s*([\d.]+)\s*h?/gi
  let m
  while ((m = reComp.exec(s))) {
    compLeaveHours += Number(m[1]) || 0
  }
  if (compLeave && compLeaveHours <= 0) {
    if (/全天调休|调休\s*(一天|整天|全天)/.test(s)) {
      compLeaveHours = 8
    } else if (/上午调休|调休上午|下午调休|调休下午|半天调休/.test(s)) {
      compLeaveHours = 4
    } else {
      compLeaveHours = 4
    }
  }
  // 请假与调休可并存（正文里都写了就都认）
  const leave = /请假/.test(s)
  let leaveHours = 0
  const reLeave = /请假\s*([\d.]+)\s*h?/gi
  while ((m = reLeave.exec(s))) {
    leaveHours += Number(m[1]) || 0
  }
  if (/请假\s*(一天|整天|全天)/.test(s) && leaveHours <= 0) {
    leaveHours = 8
  }
  if (/上午请假|请假上午|下午请假|请假下午|半天请假/.test(s) && leaveHours <= 0) {
    leaveHours = 4
  }
  if (leave && leaveHours <= 0) {
    leaveHours = 8
  }
  let overtime = /加班/.test(s)
  let overtimeHours = 0
  const reOt = /加班\s*([\d.]+(?:\s*\+\s*[\d.]+)*)\s*h?/gi
  while ((m = reOt.exec(s))) {
    overtimeHours += String(m[1]).split(/\s*\+\s*/).reduce((a, b) => a + (Number(b) || 0), 0)
  }
  const reTail = /\+\s*([\d.]+)\s*h?\s*加班/gi
  while ((m = reTail.exec(s))) {
    overtimeHours += Number(m[1]) || 0
    overtime = true
  }
  return {
    compLeave: compLeave || compLeaveHours > 0,
    compLeaveHours: Math.max(0, Math.round(compLeaveHours * 100) / 100),
    leave: leave || leaveHours > 0,
    leaveHours: Math.max(0, Math.round(leaveHours * 100) / 100),
    overtime: overtime || overtimeHours > 0,
    overtimeHours: Math.max(0, Math.round(overtimeHours * 100) / 100)
  }
}

/**
 * Normalize one entry for new fields (调休 / 请假小时 / 休息日加班标记).
 * Does not invent overtime on rest days unless text/flags already say so.
 */
export function migrateDiaryEntry (entry) {
  if (!entry || !entry.date) return entry
  const text = `${entry.title || ''}\n${entry.content || ''}`
  const inferred = parseDiaryFlagsFromText(text)
  const meta = enrichDateMeta(entry.date)

  let leave = !!entry.leave
  let leaveHours = clampDiaryHours(entry.leaveHours, 0)
  let overtime = !!entry.overtime
  let overtimeHours = clampDiaryHours(entry.overtimeHours, 0)
  let compLeave = !!entry.compLeave
  let compLeaveHours = clampDiaryHours(entry.compLeaveHours, 0)

  // 旧数据：正文写了调休但没有字段
  if (!compLeave && inferred.compLeave) {
    compLeave = true
    compLeaveHours = inferred.compLeaveHours || 4
  }
  if (compLeave && compLeaveHours <= 0) {
    compLeaveHours = 4
  }

  // 旧数据：正文写了请假但未勾选；时长为 0 → 补默认（半天 4 / 全天 8）
  if (!leave && inferred.leave) {
    leave = true
  }
  if (leave && leaveHours <= 0) {
    leaveHours = inferred.leaveHours > 0 ? inferred.leaveHours : 8
  }

  // 旧数据：休息日正文有加班但未勾选
  if (!overtime && inferred.overtime && meta.isRest) {
    overtime = true
    overtimeHours = inferred.overtimeHours
  }
  // 法定假默认加班标记（时长仍可为空，表示仅标记）
  if (!overtime && meta.restKind === 'holiday' && /加班/.test(text)) {
    overtime = true
    overtimeHours = inferred.overtimeHours || overtimeHours
  }
  if (!overtime) overtimeHours = 0
  if (!leave) leaveHours = 0
  if (!compLeave) compLeaveHours = 0
  // 旧数据无 businessTrip 字段 → 默认不出差（不从 dutyType=3 推断）
  const businessTrip = !!entry.businessTrip

  return {
    ...entry,
    leave,
    leaveHours,
    overtime,
    overtimeHours,
    compLeave,
    compLeaveHours,
    businessTrip
  }
}

/**
 * 取「上一天」是否出差：有日记则看显式 businessTrip；无日记 / 旧数据 → false
 */
export function getPrevDayBusinessTrip (dateKey, entries = listDiaryEntries()) {
  const m = String(dateKey || '').match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!m) return false
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  d.setDate(d.getDate() - 1)
  const prev = toDateKey(d)
  return (entries || []).some(e => e && e.date === prev && !!e.businessTrip)
}

const DIARY_MIGRATE_LS = 'ops-diary-migrate-v3-comp-leave'
const DIARY_TRANSFER_MIGRATE_LS = 'ops-diary-migrate-v4-transferred'

/** One-shot refresh of old diary rows after schema change. */
export function migrateDiaryEntriesIfNeeded () {
  const store = window.store
  if (!store) return { changed: 0, skipped: true }
  try {
    if (getItem(DIARY_MIGRATE_LS) === '1') {
      // still run transfer-flag migration for existing installs
      return migrateDiaryTransferFlagsIfNeeded()
    }
  } catch (e) {}

  const list = listDiaryEntries()
  let changed = 0
  const normalized = list.map((e) => {
    const m = migrateDiaryEntry(e)
    const out = createDiaryEntry({
      ...m,
      id: e.id,
      createdAt: e.createdAt,
      updatedAt: e.updatedAt,
      // historical rows default to already transferred
      transferred: e.transferred === false ? false : true,
      remoteDailyId: e.remoteDailyId || '',
      transferredAt: e.transferredAt || e.updatedAt || e.createdAt || Date.now()
    })
    if (
      !!out.compLeave !== !!e.compLeave ||
      Number(out.compLeaveHours || 0) !== Number(e.compLeaveHours || 0) ||
      !!out.leave !== !!e.leave ||
      Number(out.leaveHours || 0) !== Number(e.leaveHours || 0) ||
      !!out.overtime !== !!e.overtime ||
      Number(out.overtimeHours || 0) !== Number(e.overtimeHours || 0) ||
      e.compLeave === undefined
    ) {
      changed++
    }
    return out
  })
  store.opsDiaryEntries = normalized
  try {
    setItem(DIARY_MIGRATE_LS, '1')
    setItem(DIARY_TRANSFER_MIGRATE_LS, '1')
  } catch (e2) {}
  return { changed, total: normalized.length }
}

/**
 * Existing local history defaults to transferred=true so only new logs need sync.
 */
export function migrateDiaryTransferFlagsIfNeeded () {
  const store = window.store
  if (!store) return { changed: 0, skipped: true }
  try {
    if (getItem(DIARY_TRANSFER_MIGRATE_LS) === '1') {
      return { changed: 0, skipped: true }
    }
  } catch (e) {}
  const list = listDiaryEntries()
  let changed = 0
  const next = list.map((e) => {
    if (e.transferred === true || e.transferred === false) {
      return e
    }
    changed++
    return {
      ...e,
      transferred: true,
      remoteDailyId: e.remoteDailyId || '',
      transferredAt: e.transferredAt || e.updatedAt || e.createdAt || Date.now()
    }
  })
  if (changed) store.opsDiaryEntries = next
  try {
    setItem(DIARY_TRANSFER_MIGRATE_LS, '1')
  } catch (e2) {}
  return { changed, total: next.length }
}

/**
 * Whether a workbench remoteDailyId is already bound to another local diary.
 * Prevents two dates sharing one remote id after date edits / listen.
 */
export function isRemoteDailyIdTaken (remoteDailyId, exceptLocalId) {
  const rid = remoteDailyId != null ? String(remoteDailyId) : ''
  if (!rid || rid === '-1') return false
  return listDiaryEntries().some(e =>
    e &&
    String(e.remoteDailyId || '') === rid &&
    String(e.id) !== String(exceptLocalId || '')
  )
}

/** Mark entry synced with workbench remote id. */
export function markDiaryTransferred (entry, remoteDailyId) {
  if (!entry) return entry
  const id = remoteDailyId != null && String(remoteDailyId) !== '-1'
    ? String(remoteDailyId)
    : (entry.remoteDailyId || '')
  // Never attach a remote id already owned by a different local row
  if (id && isRemoteDailyIdTaken(id, entry.id)) {
    return saveDiaryEntry(createDiaryEntry({
      ...entry,
      id: entry.id,
      remoteDailyId: '',
      transferred: false,
      transferredAt: 0,
      syncCheckedAt: Date.now(),
      createdAt: entry.createdAt,
      updatedAt: entry.updatedAt
    }))
  }
  return saveDiaryEntry(createDiaryEntry({
    ...entry,
    id: entry.id,
    remoteDailyId: id,
    transferred: true,
    transferredAt: Date.now(),
    syncCheckedAt: Date.now(),
    createdAt: entry.createdAt,
    updatedAt: entry.updatedAt
  }))
}

/** After listen: still not on workbench → 未同步. */
export function markDiaryUnsynced (entry) {
  if (!entry) return entry
  return saveDiaryEntry(createDiaryEntry({
    ...entry,
    id: entry.id,
    transferred: false,
    transferredAt: 0,
    syncCheckedAt: Date.now(),
    createdAt: entry.createdAt,
    updatedAt: entry.updatedAt
  }))
}

/**
 * Create local stub diaries for missing workdays (period-end one-click).
 * @returns {object[]} created entries
 */
export function fillMissingDiaryEntries (missingKeys = [], project = {}) {
  const projectId = String(project.projectId || '')
  const projectName = String(project.projectName || '')
  const created = []
  for (const date of missingKeys) {
    if (!date || entriesForDate(date).length) continue
    const entry = createDiaryEntry({
      date,
      title: '',
      content: '（待补充）',
      projectId,
      projectName,
      transferred: false
    })
    saveDiaryEntry(entry)
    created.push(entry)
  }
  return created
}

/**
 * Local diaries in range that still need workbench sync.
 * Includes rest-day rows (e.g. weekend overtime) — do not filter by workday.
 */
export function listUntransferredDiaryEntries (fromKey, toKey) {
  return filterDiaryEntries(listDiaryEntries(), { from: fromKey, to: toKey })
    .filter(e => !e.transferred)
}

/**
 * Written diaries not yet synced (has real content). Rest days included.
 */
export function listUnsyncedWrittenEntries (fromKey, toKey) {
  const scoped = fromKey && toKey
    ? filterDiaryEntries(listDiaryEntries(), { from: fromKey, to: toKey })
    : listDiaryEntries()
  return scoped.filter(e => !e.transferred && hasDiaryUploadableContent(e))
}

export function listDiaryEntries () {
  return Array.isArray(window.store?.opsDiaryEntries)
    ? window.store.opsDiaryEntries
    : []
}

export function saveDiaryEntry (entry) {
  const store = window.store
  if (!store) return entry
  // Merge with disk first so we never drop entries saved in the other window
  const disk = getItemJSON(opsDiaryLsKey, [])
  const list = mergeDiaryEntryLists(
    listDiaryEntries(),
    Array.isArray(disk) ? disk : []
  ).slice()
  const next = {
    ...entry,
    updatedAt: Date.now()
  }
  const idx = list.findIndex(x => x.id === next.id)
  if (idx >= 0) list[idx] = next
  else list.unshift(next)
  store.opsDiaryEntries = list
  const ok = persistDiaryEntriesNow(list)
  if (!ok) {
    next._persistFailed = true
  }
  store.addOpsAuditLog?.({ action: 'diary-save', detail: { id: next.id, date: next.date, ok } })
  return next
}

export function removeDiaryEntry (id) {
  const store = window.store
  if (!store) return
  const list = listDiaryEntries().filter(x => x.id !== id)
  store.opsDiaryEntries = list
  persistDiaryEntriesNow(list)
  store.addOpsAuditLog?.({ action: 'diary-delete', detail: { id } })
}

export function removeDiaryEntries (ids) {
  const set = new Set(ids || [])
  const store = window.store
  if (!store) return
  const list = listDiaryEntries().filter(x => !set.has(x.id))
  store.opsDiaryEntries = list
  persistDiaryEntriesNow(list)
}

/**
 * Filter by date range [fromKey, toKey] and keyword in title/content.
 */
export function filterDiaryEntries (entries, { from, to, keyword } = {}) {
  const kw = String(keyword || '').trim().toLowerCase()
  return (entries || []).filter(e => {
    if (from && e.date < from) return false
    if (to && e.date > to) return false
    if (kw) {
      const hay = `${e.title || ''}\n${e.content || ''}`.toLowerCase()
      if (!hay.includes(kw)) return false
    }
    return true
  }).slice().sort((a, b) => {
    if (a.date !== b.date) return b.date.localeCompare(a.date)
    return (b.updatedAt || 0) - (a.updatedAt || 0)
  })
}

export function entriesForDate (dateKey) {
  return listDiaryEntries().filter(e => e.date === dateKey)
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
}

export function withMeta (entry) {
  return {
    ...entry,
    ...enrichDateMeta(entry.date)
  }
}

/**
 * Apply import decisions.
 * decisions: [{ incoming, action: 'replace'|'skip'|'add', existingId? }]
 */
export function applyDiaryImport (decisions = []) {
  const store = window.store
  if (!store) return { added: 0, replaced: 0, skipped: 0 }
  let list = listDiaryEntries().slice()
  let added = 0
  let replaced = 0
  let skipped = 0
  for (const d of decisions) {
    if (d.action === 'skip') {
      skipped++
      continue
    }
    if (d.action === 'replace' && d.existingId) {
      const idx = list.findIndex(x => x.id === d.existingId)
      if (idx >= 0) {
        const old = list[idx]
        list[idx] = {
          ...old,
          ...d.incoming,
          id: old.id,
          createdAt: old.createdAt,
          updatedAt: Date.now()
        }
        replaced++
      } else {
        list.unshift(createDiaryEntry(d.incoming))
        added++
      }
      continue
    }
    // add
    list.unshift(createDiaryEntry({
      ...d.incoming,
      id: undefined,
      createdAt: d.incoming.createdAt || Date.now(),
      updatedAt: Date.now()
    }))
    added++
  }
  store.opsDiaryEntries = list
  store.addOpsAuditLog?.({
    action: 'diary-import',
    detail: { added, replaced, skipped }
  })
  return { added, replaced, skipped }
}

/**
 * ---- Ops diary events (日期区间事件，支持提醒) ----
 */
export function createDiaryEvent (partial = {}) {
  const now = Date.now()
  return {
    id: partial.id || uid(),
    title: String(partial.title || ''),
    content: String(partial.content || ''),
    startDate: partial.startDate || toDateKey(new Date()),
    endDate: partial.endDate || partial.startDate || toDateKey(new Date()),
    remind: partial.remind !== false,
    mutedUntil: Number(partial.mutedUntil) || 0,
    createdAt: partial.createdAt || now,
    updatedAt: partial.updatedAt || now
  }
}

export function listDiaryEvents () {
  return Array.isArray(window.store?.opsDiaryEvents)
    ? window.store.opsDiaryEvents
    : []
}

export function saveDiaryEvent (event) {
  const store = window.store
  if (!store) return event
  const list = listDiaryEvents().slice()
  const next = {
    ...event,
    endDate: (event.endDate && event.endDate >= event.startDate) ? event.endDate : event.startDate,
    updatedAt: Date.now()
  }
  const idx = list.findIndex(x => x.id === next.id)
  if (idx >= 0) list[idx] = next
  else list.unshift(next)
  store.opsDiaryEvents = list
  store.addOpsAuditLog?.({ action: 'diary-event-save', detail: { id: next.id, title: next.title } })
  return next
}

export function removeDiaryEvent (id) {
  const store = window.store
  if (!store) return
  store.opsDiaryEvents = listDiaryEvents().filter(x => x.id !== id)
  store.addOpsAuditLog?.({ action: 'diary-event-delete', detail: { id } })
}

/**
 * Filter events by keyword / date range [fromKey, toKey].
 */
export function filterDiaryEvents (events, { from, to, keyword } = {}) {
  const kw = String(keyword || '').trim().toLowerCase()
  return (events || []).filter(e => {
    if (from && e.endDate < from) return false
    if (to && e.startDate > to) return false
    if (kw) {
      const hay = `${e.title || ''}\n${e.content || ''}`.toLowerCase()
      if (!hay.includes(kw)) return false
    }
    return true
  }).slice().sort((a, b) => {
    if (a.startDate !== b.startDate) return a.startDate.localeCompare(b.startDate)
    return (b.updatedAt || 0) - (a.updatedAt || 0)
  })
}

/**
 * 最近 days 天内需要提醒的事件：事件区间与 [today, today+days] 有交集
 * （今天起未来 N 天内开始，或正在进行中），且 remind=true 且未处于静默期。
 */
export function upcomingEventsWithinDays (days = 7) {
  const today = toDateKey(new Date())
  const d = new Date()
  d.setDate(d.getDate() + days)
  const future = toDateKey(d)
  const now = Date.now()
  return listDiaryEvents().filter(e => {
    if (e.remind === false) return false
    if (e.mutedUntil && e.mutedUntil > now) return false
    if (!e.startDate || !e.endDate) return false
    if (e.endDate < today) return false
    if (e.startDate > future) return false
    return true
  }).sort((a, b) => a.startDate.localeCompare(b.startDate))
}
