/**
 * Work schedule for diary missing-day marks & period-end reminders.
 * Modes: 大小周 / 双休 / 单休 / 不休
 */

import {
  getRestInfo,
  parseDateKey,
  pad2,
  toDateKey
} from './ops-diary-calendar'
import { getItem, setItem } from '../../common/safe-local-storage'

export const SCHEDULE_LS_KEY = 'ops-diary-work-schedule'
export const SCHEDULE_REMIND_KEY = 'ops-diary-schedule-period-remind'

export const SCHEDULE_MODES = [
  { value: 'bigSmall', label: '大小周' },
  { value: 'double', label: '双休' },
  { value: 'single', label: '单休' },
  { value: 'none', label: '不休' }
]

export const PERIOD_TYPES = [
  { value: 'week', label: '本周' },
  { value: 'month', label: '本月' },
  { value: 'season', label: '本季节' },
  { value: 'year', label: '本年' }
]

const DEFAULT_PERIOD = { enabled: false, hour: 18, minute: 0 }

const DEFAULT_SETTINGS = {
  enabled: true,
  mode: 'double',
  /** 单休日：0=周日 … 6=周六 */
  singleOffDay: 0,
  /** 某一「大周」的周一（YYYY-MM-DD），用于推算大小周 */
  bigWeekAnchor: '2026-01-05',
  /** 大周是否周六上班（小周双休） */
  bigWeekWorksSaturday: true,
  markMissing: true,
  /** Calendar badge for written-but-not-transferred diaries */
  markUnsynced: true,
  periodRemind: {
    week: { ...DEFAULT_PERIOD, enabled: true },
    month: { ...DEFAULT_PERIOD, enabled: true },
    season: { ...DEFAULT_PERIOD },
    year: { ...DEFAULT_PERIOD }
  },
  lastFired: {
    week: '',
    month: '',
    season: '',
    year: '',
    /** YYYY-MM-DD when daily unsynced toast last fired */
    unsyncedDaily: ''
  },
  /**
   * Daily diary status toast (only ONE status shown, priority):
   * 1) 没有写日报  2) 没有同步  3) 没有审批
   */
  unsyncedDailyRemind: {
    enabled: true,
    hour: 18,
    minute: 0
  },
  mutedDate: ''
}

function readRaw () {
  try {
    const raw = getItem(SCHEDULE_LS_KEY)
    if (!raw) return { ...DEFAULT_SETTINGS }
    const parsed = JSON.parse(raw)
    return {
      ...DEFAULT_SETTINGS,
      ...(parsed && typeof parsed === 'object' ? parsed : {}),
      periodRemind: {
        ...DEFAULT_SETTINGS.periodRemind,
        ...(parsed?.periodRemind || {})
      },
      lastFired: {
        ...DEFAULT_SETTINGS.lastFired,
        ...(parsed?.lastFired || {})
      },
      unsyncedDailyRemind: {
        ...DEFAULT_SETTINGS.unsyncedDailyRemind,
        ...(parsed?.unsyncedDailyRemind || {})
      }
    }
  } catch (e) {
    return { ...DEFAULT_SETTINGS }
  }
}

export function getScheduleSettings () {
  return readRaw()
}

export function saveScheduleSettings (partial = {}) {
  const prev = readRaw()
  const next = {
    ...prev,
    ...partial,
    periodRemind: {
      ...prev.periodRemind,
      ...(partial.periodRemind || {})
    },
    lastFired: {
      ...prev.lastFired,
      ...(partial.lastFired || {})
    },
    unsyncedDailyRemind: {
      ...prev.unsyncedDailyRemind,
      ...(partial.unsyncedDailyRemind || {})
    }
  }
  try {
    setItem(SCHEDULE_LS_KEY, JSON.stringify(next))
  } catch (e) {}
  return next
}

function startOfWeekSunday (d) {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate())
  x.setDate(x.getDate() - x.getDay())
  return x
}

function addDays (d, n) {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate())
  x.setDate(x.getDate() + n)
  return x
}

/** Monday on/before date */
function mondayOnOrBefore (d) {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate())
  const day = x.getDay()
  const diff = day === 0 ? -6 : 1 - day
  x.setDate(x.getDate() + diff)
  return x
}

/**
 * @returns {'big'|'small'|''}
 */
export function getBigSmallWeekKind (dateOrKey, settings = getScheduleSettings()) {
  if (settings.mode !== 'bigSmall') return ''
  const d = dateOrKey instanceof Date ? dateOrKey : parseDateKey(dateOrKey)
  if (!d) return ''
  const anchor = parseDateKey(settings.bigWeekAnchor) || parseDateKey(DEFAULT_SETTINGS.bigWeekAnchor)
  if (!anchor) return ''
  const aMon = mondayOnOrBefore(anchor)
  const dMon = mondayOnOrBefore(d)
  const weeks = Math.round((dMon - aMon) / (7 * 24 * 60 * 60 * 1000))
  return weeks % 2 === 0 ? 'big' : 'small'
}

/**
 * Schedule-aware rest (national holiday overrides still win).
 */
export function getScheduleRestInfo (dateOrKey, settings = getScheduleSettings()) {
  const key = typeof dateOrKey === 'string' ? dateOrKey : toDateKey(dateOrKey)
  const base = getRestInfo(key)
  // 法定调休/节假日优先
  if (base.kind === 'holiday' || base.kind === 'makeup') {
    return { ...base, weekKind: getBigSmallWeekKind(key, settings) }
  }
  if (!settings.enabled) {
    return { ...base, weekKind: getBigSmallWeekKind(key, settings) }
  }
  const d = parseDateKey(key)
  if (!d) return { ...base, weekKind: '' }
  const day = d.getDay()
  const weekKind = getBigSmallWeekKind(key, settings)
  let isRest = false
  let kind = 'workday'
  const mode = settings.mode || 'double'
  if (mode === 'none') {
    isRest = false
    kind = 'workday'
  } else if (mode === 'double') {
    isRest = day === 0 || day === 6
    kind = isRest ? 'weekend' : 'workday'
  } else if (mode === 'single') {
    const off = Number(settings.singleOffDay)
    isRest = day === (Number.isFinite(off) ? off : 0)
    kind = isRest ? 'weekend' : 'workday'
  } else if (mode === 'bigSmall') {
    if (weekKind === 'small') {
      isRest = day === 0 || day === 6
    } else {
      // 大周：默认周六班、周日休
      if (settings.bigWeekWorksSaturday !== false) {
        isRest = day === 0
      } else {
        isRest = day === 0 || day === 6
      }
    }
    kind = isRest ? 'weekend' : 'workday'
  }
  return {
    isRest,
    label: isRest ? '休' : '班',
    kind,
    weekKind
  }
}

export function isDiaryWorkday (dateOrKey, settings = getScheduleSettings()) {
  const info = getScheduleRestInfo(dateOrKey, settings)
  return !info.isRest
}

export function eachDateKeys (fromKey, toKey) {
  const a = parseDateKey(fromKey)
  const b = parseDateKey(toKey)
  if (!a || !b || a > b) return []
  const out = []
  for (let d = new Date(a); d <= b; d = addDays(d, 1)) {
    out.push(toDateKey(d))
  }
  return out
}

/**
 * Workdays in [from,to] with no diary entry.
 * Rest days (周末/法定假) are ignored for "缺报" judgment only —
 * uploading still syncs rest-day diaries when they exist locally.
 * @param {Map<string, any[]>|Object} entriesByDate
 */
export function listMissingDiaryDates (fromKey, toKey, entriesByDate, settings = getScheduleSettings()) {
  const has = (key) => {
    if (entriesByDate instanceof Map) {
      const list = entriesByDate.get(key) || []
      return list.length > 0
    }
    const list = entriesByDate?.[key] || []
    return list.length > 0
  }
  const missing = []
  for (const key of eachDateKeys(fromKey, toKey)) {
    // 缺报判断：跳过休息日
    if (!isDiaryWorkday(key, settings)) continue
    if (has(key)) continue
    missing.push(key)
  }
  return missing
}

export function getPeriodRange (period, now = new Date()) {
  const y = now.getFullYear()
  const m = now.getMonth()
  if (period === 'week') {
    const start = startOfWeekSunday(now)
    const end = addDays(start, 6)
    return { from: toDateKey(start), to: toDateKey(end), key: `week:${toDateKey(start)}` }
  }
  if (period === 'month') {
    const from = `${y}-${pad2(m + 1)}-01`
    const last = new Date(y, m + 1, 0)
    return { from, to: toDateKey(last), key: `month:${y}-${pad2(m + 1)}` }
  }
  if (period === 'season') {
    const seasonIndex = Math.floor(m / 3)
    const startMonth = seasonIndex * 3
    const from = `${y}-${pad2(startMonth + 1)}-01`
    const last = new Date(y, startMonth + 3, 0)
    return { from, to: toDateKey(last), key: `season:${y}-Q${seasonIndex + 1}` }
  }
  if (period === 'year') {
    return { from: `${y}-01-01`, to: `${y}-12-31`, key: `year:${y}` }
  }
  const today = toDateKey(now)
  return { from: today, to: today, key: today }
}

/** Last calendar day of the period contains `now` */
export function isPeriodLastDay (period, now = new Date()) {
  const { to } = getPeriodRange(period, now)
  return toDateKey(now) === to
}

export function formatMissingDaysMessage (missingKeys = []) {
  if (!missingKeys.length) {
    return '本周期应写日报的工作日均已有日志。'
  }
  const lines = missingKeys.map((k) => {
    const d = parseDateKey(k)
    const week = d ? ['日', '一', '二', '三', '四', '五', '六'][d.getDay()] : ''
    return `${k}（周${week}）`
  })
  return `以下 ${missingKeys.length} 天未写日报（已排除休息日）：\n${lines.join('\n')}`
}

function listUnsyncedFromEntriesByDate (entriesByDate, fromKey, toKey) {
  const out = []
  for (const key of eachDateKeys(fromKey, toKey)) {
    const list = entriesByDate instanceof Map
      ? (entriesByDate.get(key) || [])
      : (entriesByDate?.[key] || [])
    for (const e of list) {
      if (e?.transferred) continue
      const c = String(e?.content || '').trim()
      if (!c || c === '（待补充）') continue
      if (!e.projectId) continue
      out.push(e)
    }
  }
  return out
}

export function formatUnsyncedMessage (unsynced = []) {
  if (!unsynced.length) return ''
  const lines = unsynced.map((e) => {
    const name = e.projectName || e.projectId || ''
    return `${e.date}${name ? ` · ${name}` : ''}`
  })
  return `以下 ${unsynced.length} 条已写日报但未同步到工作台：\n${lines.join('\n')}`
}

/** Whether this diary row still needs overtime approval. */
export function entryNeedsOvertimeApproval (entry, settings = getScheduleSettings()) {
  if (!entry?.overtime || !(Number(entry.overtimeHours) > 0)) return false
  if (entry.businessTrip) {
    // 出差：仅休息日（含法定）真实加班才要审
    return !!getScheduleRestInfo(entry.date, settings).isRest
  }
  return true
}

export function entryIsUnapprovedOt (entry, settings = getScheduleSettings()) {
  if (!entryNeedsOvertimeApproval(entry, settings)) return false
  const pid = String(entry.overtimeProcessId || '').trim()
  if (!pid || pid.startsWith('mock-')) return true
  return false
}

function listUnapprovedFromEntriesByDate (entriesByDate, fromKey, toKey, settings = getScheduleSettings()) {
  const out = []
  for (const key of eachDateKeys(fromKey, toKey)) {
    const list = entriesByDate instanceof Map
      ? (entriesByDate.get(key) || [])
      : (entriesByDate?.[key] || [])
    for (const e of list) {
      if (entryIsUnapprovedOt(e, settings)) out.push(e)
    }
  }
  return out
}

export function formatUnapprovedMessage (unapproved = []) {
  if (!unapproved.length) return ''
  const lines = unapproved.map((e) => {
    const h = Number(e.overtimeHours) || 0
    const name = e.projectName || e.projectId || ''
    return `${e.date}${name ? ` · ${name}` : ''}${h ? ` · 加班 ${h}h` : ''}`
  })
  return `以下 ${unapproved.length} 条日报需要加班审批但尚未发起：\n${lines.join('\n')}`
}

/**
 * Pick exactly one status (priority):
 * 1. missing 没有写日报
 * 2. unsynced 没有同步
 * 3. unapproved 没有审批
 */
export function pickDiaryStatusRemind ({
  missingKeys = [],
  unsynced = [],
  unapproved = []
} = {}) {
  if (missingKeys.length) {
    return {
      status: 'missing',
      title: '没有写日报',
      missing: missingKeys,
      unsynced: [],
      unapproved: [],
      message: formatMissingDaysMessage(missingKeys)
    }
  }
  if (unsynced.length) {
    return {
      status: 'unsynced',
      title: '没有同步日报',
      missing: [],
      unsynced,
      unapproved: [],
      message: formatUnsyncedMessage(unsynced)
    }
  }
  if (unapproved.length) {
    return {
      status: 'unapproved',
      title: '没有审批加班',
      missing: [],
      unsynced: [],
      unapproved,
      message: formatUnapprovedMessage(unapproved)
    }
  }
  return null
}

export function formatPeriodRemindMessage (missingKeys = [], unsynced = [], unapproved = []) {
  const picked = pickDiaryStatusRemind({ missingKeys, unsynced, unapproved })
  return picked?.message || formatMissingDaysMessage([])
}

/**
 * Due period-end reminders for `now`.
 * Fires when there are missing workdays and/or written-but-unsynced diaries.
 * @returns {{ period, label, range, missing, unsynced, fireKey }[]}
 */
export function listDuePeriodReminds (entriesByDate, now = Date.now(), settings = getScheduleSettings()) {
  if (!settings.enabled) return []
  const date = new Date(now)
  const today = toDateKey(date)
  if (settings.mutedDate === today) return []
  const hm = date.getHours() * 60 + date.getMinutes()
  const out = []
  for (const { value, label } of PERIOD_TYPES) {
    const cfg = settings.periodRemind?.[value] || DEFAULT_PERIOD
    if (!cfg.enabled) continue
    if (!isPeriodLastDay(value, date)) continue
    const target = (Number(cfg.hour) || 0) * 60 + (Number(cfg.minute) || 0)
    if (hm < target) continue
    const range = getPeriodRange(value, date)
    const fireKey = `${range.key}@${pad2(cfg.hour)}:${pad2(cfg.minute)}`
    if (settings.lastFired?.[value] === fireKey) continue
    const missing = listMissingDiaryDates(range.from, range.to, entriesByDate, settings)
      .filter((k) => k <= today)
    const unsynced = listUnsyncedFromEntriesByDate(entriesByDate, range.from, range.to)
    const unapproved = listUnapprovedFromEntriesByDate(entriesByDate, range.from, range.to, settings)
    const picked = pickDiaryStatusRemind({ missingKeys: missing, unsynced, unapproved })
    // nothing to do → skip toast
    if (!picked) continue
    out.push({
      period: value,
      label,
      range,
      status: picked.status,
      missing: picked.missing,
      unsynced: picked.unsynced,
      unapproved: picked.unapproved,
      fireKey,
      message: picked.message,
      title: `${label}·${picked.title}`
    })
  }
  return out
}

/**
 * Daily diary status remind — only ONE of:
 * 没有写日报 → 没有同步 → 没有审批
 */
export function listDueUnsyncedDailyRemind (entriesByDate, now = Date.now(), settings = getScheduleSettings()) {
  if (!settings.enabled) return null
  const cfg = settings.unsyncedDailyRemind || DEFAULT_SETTINGS.unsyncedDailyRemind
  if (cfg.enabled === false) return null
  const date = new Date(now)
  const today = toDateKey(date)
  if (settings.mutedDate === today) return null
  if (settings.lastFired?.unsyncedDaily === today) return null
  const hm = date.getHours() * 60 + date.getMinutes()
  const target = (Number(cfg.hour) || 18) * 60 + (Number(cfg.minute) || 0)
  if (hm < target) return null
  const from = (() => {
    const d = addDays(date, -31)
    return toDateKey(d)
  })()
  // 今天缺写（工作日）优先
  const missingToday = listMissingDiaryDates(today, today, entriesByDate, settings)
  const unsynced = listUnsyncedFromEntriesByDate(entriesByDate, from, today)
  const unapproved = listUnapprovedFromEntriesByDate(entriesByDate, from, today, settings)
  const picked = pickDiaryStatusRemind({
    missingKeys: missingToday,
    unsynced,
    unapproved
  })
  if (!picked) return null
  return {
    period: 'unsyncedDaily',
    label: picked.title,
    title: picked.title,
    status: picked.status,
    range: { from: picked.status === 'missing' ? today : from, to: today },
    missing: picked.missing,
    unsynced: picked.unsynced,
    unapproved: picked.unapproved,
    fireKey: today,
    message: picked.message
  }
}

export function markPeriodRemindFired (period, fireKey) {
  const s = readRaw()
  return saveScheduleSettings({
    lastFired: {
      ...s.lastFired,
      [period]: fireKey
    }
  })
}

export function markUnsyncedDailyRemindFired (dateKey) {
  const s = readRaw()
  return saveScheduleSettings({
    lastFired: {
      ...s.lastFired,
      unsyncedDaily: dateKey || toDateKey(new Date())
    }
  })
}

export function muteScheduleRemindToday () {
  return saveScheduleSettings({ mutedDate: toDateKey(new Date()) })
}

export function scheduleModeLabel (mode) {
  return SCHEDULE_MODES.find(x => x.value === mode)?.label || mode
}
