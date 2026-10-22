/**
 * Daily check-in / diary write reminder (default 18:00).
 * Shares rest-day rules with diary schedule — rest days do not remind.
 */

import { toDateKey } from './ops-diary-calendar'
import { getScheduleSettings, isDiaryWorkday } from './ops-diary-schedule'
import { getItem, setItem } from '../../common/safe-local-storage'

export const CHECKIN_REMIND_KEY = 'ops-diary-checkin-remind'
export const CHECKIN_LS_KEY = 'ops-diary-checkin-settings'
/** Cross-window sync for check-in toast (main ↔ ops center). */
export const CHECKIN_SYNC_CHANNEL = 'electerm-checkin-remind'

export const CHECKIN_SNOOZE_OPTIONS = [
  { label: '五分钟', minutes: 5 },
  { label: '半个小时', minutes: 30 },
  { label: '一个小时', minutes: 60 },
  { label: '一个半小时', minutes: 90 },
  { label: '两个小时', minutes: 120 }
]

const DEFAULT_SETTINGS = {
  enabled: true,
  hour: 18,
  minute: 0,
  snoozeUntil: 0,
  lastFiredDate: '',
  mutedDate: '',
  lastSnoozeMinutes: 5,
  lastCustomDate: '',
  lastCustomHour: 18,
  lastCustomMinute: 0,
  lastChoiceDate: ''
}

function readRaw () {
  try {
    const raw = getItem(CHECKIN_LS_KEY)
    if (!raw) return { ...DEFAULT_SETTINGS }
    const parsed = JSON.parse(raw)
    return {
      ...DEFAULT_SETTINGS,
      ...(parsed && typeof parsed === 'object' ? parsed : {})
    }
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

function persist (next) {
  try {
    setItem(CHECKIN_LS_KEY, JSON.stringify(next))
  } catch {
    // ignore
  }
  return next
}

/**
 * 跨自然日（零点后下次打开）刷新「稍后提醒」选项记忆。
 */
function applyMidnightRefresh (s, now = Date.now()) {
  const today = toDateKey(new Date(now))
  if (s.lastChoiceDate && s.lastChoiceDate !== today) {
    return {
      ...s,
      lastChoiceDate: '',
      lastSnoozeMinutes: DEFAULT_SETTINGS.lastSnoozeMinutes
    }
  }
  return s
}

export function getCheckinSettings (now = Date.now()) {
  let s = applyMidnightRefresh(readRaw(), now)
  const today = toDateKey(new Date(now))
  const raw = readRaw()
  if (raw.lastChoiceDate && raw.lastChoiceDate !== today) {
    persist(s)
  }
  return {
    enabled: s.enabled !== false,
    hour: Math.min(23, Math.max(0, Number(s.hour) || 18)),
    minute: Math.min(59, Math.max(0, Number(s.minute) || 0)),
    snoozeUntil: Number(s.snoozeUntil) || 0,
    lastFiredDate: String(s.lastFiredDate || ''),
    mutedDate: String(s.mutedDate || ''),
    lastSnoozeMinutes: Number(s.lastSnoozeMinutes) || 5,
    lastCustomDate: String(s.lastCustomDate || ''),
    lastCustomHour: Math.min(23, Math.max(0, Number(s.lastCustomHour) || 18)),
    lastCustomMinute: Math.min(59, Math.max(0, Number(s.lastCustomMinute) || 0)),
    lastChoiceDate: String(s.lastChoiceDate || '')
  }
}

export function saveCheckinSettings (patch) {
  const prev = getCheckinSettings()
  const next = {
    ...prev,
    ...(patch || {})
  }
  next.hour = Math.min(23, Math.max(0, Number(next.hour) || 18))
  next.minute = Math.min(59, Math.max(0, Number(next.minute) || 0))
  next.snoozeUntil = Number(next.snoozeUntil) || 0
  next.enabled = next.enabled !== false
  next.lastSnoozeMinutes = Number(next.lastSnoozeMinutes) || 5
  next.lastCustomHour = Math.min(23, Math.max(0, Number(next.lastCustomHour) || 18))
  next.lastCustomMinute = Math.min(59, Math.max(0, Number(next.lastCustomMinute) || 0))
  next.lastCustomDate = String(next.lastCustomDate || '')
  next.lastChoiceDate = String(next.lastChoiceDate || '')

  const scheduleChanged = (
    patch &&
    (Object.prototype.hasOwnProperty.call(patch, 'hour') ||
      Object.prototype.hasOwnProperty.call(patch, 'minute') ||
      Object.prototype.hasOwnProperty.call(patch, 'enabled'))
  )
  if (scheduleChanged && !Object.prototype.hasOwnProperty.call(patch, 'snoozeUntil')) {
    next.snoozeUntil = 0
    if (patch.enabled !== false) {
      next.lastFiredDate = ''
    }
  }
  return persist(next)
}

export function getTodayCheckinDueAt (settings = getCheckinSettings()) {
  const d = new Date()
  d.setHours(settings.hour, settings.minute, 0, 0)
  return d.getTime()
}

/** 今天提醒点已过时的提示 */
export function getPastDueHint (settings = getCheckinSettings(), now = Date.now()) {
  if (!settings.enabled) return ''
  const due = getTodayCheckinDueAt(settings)
  if (now < due) return ''
  const t = formatCheckinTime(settings)
  return `今天 ${t} 已过，无法再按该时间提醒；可改到更晚，或选次日同一时间。`
}

export function shouldShowCheckinRemind ({ force = false, now = Date.now() } = {}) {
  const settings = getCheckinSettings(now)
  if (!settings.enabled && !force) return false
  const today = toDateKey(new Date(now))
  if (settings.mutedDate === today && !force) return false
  if (settings.snoozeUntil > now && !force) return false
  // 与日报同一套班制：休息日不打卡提醒（预览 force 仍可弹出）
  if (!force && !isDiaryWorkday(today, getScheduleSettings())) return false
  if (force) return true
  if (now < getTodayCheckinDueAt(settings)) return false
  if (settings.lastFiredDate === today) return false
  return true
}

export function markCheckinFired (now = Date.now()) {
  return saveCheckinSettings({
    lastFiredDate: toDateKey(new Date(now)),
    snoozeUntil: 0
  })
}

export function snoozeCheckin (minutes, now = Date.now()) {
  const ms = Math.max(1, Number(minutes) || 5) * 60 * 1000
  const today = toDateKey(new Date(now))
  return saveCheckinSettings({
    snoozeUntil: now + ms,
    lastFiredDate: '',
    mutedDate: '',
    lastSnoozeMinutes: Number(minutes) || 5,
    lastChoiceDate: today
  })
}

/**
 * @param {{ hour: number, minute: number, dateKey?: string }} opts
 */
export function snoozeCheckinUntilTime (opts = {}, now = Date.now()) {
  const hour = opts.hour
  const minute = opts.minute
  const dateKey = opts.dateKey
  const h = Math.min(23, Math.max(0, Number(hour) || 0))
  const m = Math.min(59, Math.max(0, Number(minute) || 0))
  let target
  if (dateKey) {
    const parts = String(dateKey).split('-').map(Number)
    target = new Date(parts[0], (parts[1] || 1) - 1, parts[2] || 1, h, m, 0, 0)
  } else {
    target = new Date(now)
    target.setHours(h, m, 0, 0)
    if (target.getTime() <= now) {
      target.setDate(target.getDate() + 1)
    }
  }
  const today = toDateKey(new Date(now))
  return saveCheckinSettings({
    snoozeUntil: target.getTime(),
    lastFiredDate: '',
    mutedDate: '',
    lastCustomDate: toDateKey(target),
    lastCustomHour: h,
    lastCustomMinute: m,
    lastChoiceDate: today
  })
}

export function muteCheckinToday (now = Date.now()) {
  return saveCheckinSettings({
    mutedDate: toDateKey(new Date(now)),
    snoozeUntil: 0,
    lastFiredDate: toDateKey(new Date(now))
  })
}

export function formatCheckinTime (settings = getCheckinSettings()) {
  return `${String(settings.hour).padStart(2, '0')}:${String(settings.minute).padStart(2, '0')}`
}

/** 完整下次提醒：2026年10月8日 09:58 */
export function formatRemindDateTime (ts) {
  const n = Number(ts)
  if (!Number.isFinite(n) || n <= 0) return ''
  const d = new Date(n)
  const y = d.getFullYear()
  const mo = d.getMonth() + 1
  const day = d.getDate()
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  return `${y}年${mo}月${day}日 ${hm}`
}

/** 简短带相对日：今天 / 次日 / 完整日期 */
export function formatSnoozeTarget (ts, now = Date.now()) {
  const full = formatRemindDateTime(ts)
  if (!full) return ''
  const d = new Date(Number(ts))
  const today = toDateKey(new Date(now))
  const key = toDateKey(d)
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  if (key === today) return `今天 ${hm}（${full}）`
  const tomorrow = new Date(now)
  tomorrow.setDate(tomorrow.getDate() + 1)
  if (key === toDateKey(tomorrow)) return `次日 ${hm}（${full}）`
  return full
}

/**
 * 计算下一次会弹出提醒的时间戳；无则 0。
 * 优先稍后提醒 snoozeUntil，否则按每天设定推算。
 */
/** Next workday due timestamp (skip rest days same as diary). */
function nextWorkdayDueAt (now, settings, { skipToday = false } = {}) {
  const schedule = getScheduleSettings()
  const d = new Date(now)
  if (skipToday) {
    d.setDate(d.getDate() + 1)
    d.setHours(0, 0, 0, 0)
  }
  for (let i = 0; i < 60; i++) {
    const key = toDateKey(d)
    const due = new Date(
      d.getFullYear(),
      d.getMonth(),
      d.getDate(),
      settings.hour,
      settings.minute,
      0,
      0
    )
    if (isDiaryWorkday(key, schedule) && due.getTime() > now) {
      return due.getTime()
    }
    d.setDate(d.getDate() + 1)
    d.setHours(0, 0, 0, 0)
  }
  return 0
}

export function getNextCheckinAt (settings = getCheckinSettings(), now = Date.now()) {
  if (!settings.enabled) return 0
  if (settings.snoozeUntil > now) return settings.snoozeUntil

  const today = toDateKey(new Date(now))
  if (settings.mutedDate === today || settings.lastFiredDate === today) {
    return nextWorkdayDueAt(now, settings, { skipToday: true })
  }
  return nextWorkdayDueAt(now, settings)
}

/** 完整下次提醒（设置页用）：每天 18:00 · 下次 2026年10月8日 18:00 */
export function formatNextCheckinLabel (settings = getCheckinSettings(), now = Date.now()) {
  if (!settings.enabled) return '已关'
  const at = getNextCheckinAt(settings, now)
  if (!at) return `每天 ${formatCheckinTime(settings)}`
  const detail = formatRemindDateTime(at)
  if (settings.snoozeUntil > now) {
    return `下次 ${detail}`
  }
  return `每天 ${formatCheckinTime(settings)} · 下次 ${detail}`
}

/** 工具栏短文案，避免把「预览提醒」挤换行：10月8日 18:00 */
export function formatNextCheckinShort (settings = getCheckinSettings(), now = Date.now()) {
  if (!settings.enabled) return '已关'
  const at = getNextCheckinAt(settings, now)
  if (!at) return formatCheckinTime(settings)
  const d = new Date(at)
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  return `${d.getMonth() + 1}月${d.getDate()}日 ${hm}`
}
