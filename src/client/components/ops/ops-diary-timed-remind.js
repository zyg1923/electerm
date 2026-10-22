/**
 * Timed one-shot / recurring-day reminders for ops diary.
 * remindAt: 'YYYY-MM-DD HH:mm:ss' or timestamp.
 */

import uid from '../../common/uid'
import { pad2, toDateKey } from './ops-diary-calendar'
import { getItem, setItem } from '../../common/safe-local-storage'

const LS_KEY = 'ops-diary-timed-reminders'

export function parseRemindAt (v) {
  if (v == null || v === '') return 0
  if (typeof v === 'number' && Number.isFinite(v)) return v
  const s = String(v).trim().replace(/T/, ' ')
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})[ ](\d{2}):(\d{2})(?::(\d{2}))?$/)
  if (!m) {
    const t = Date.parse(s)
    return Number.isFinite(t) ? t : 0
  }
  return new Date(
    Number(m[1]),
    Number(m[2]) - 1,
    Number(m[3]),
    Number(m[4]),
    Number(m[5]),
    Number(m[6] || 0)
  ).getTime()
}

export function formatRemindAt (ts) {
  const n = Number(ts)
  if (!Number.isFinite(n) || n <= 0) return ''
  const d = new Date(n)
  return `${toDateKey(d)} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`
}

export function createTimedRemind (partial = {}) {
  const now = Date.now()
  const remindAt = parseRemindAt(partial.remindAt) || now
  return {
    id: partial.id || uid(),
    content: String(partial.content || ''),
    title: String(partial.title || '定时提醒'),
    remindAt,
    enabled: partial.enabled !== false,
    /** YYYY-MM-DD: muted for that calendar day */
    muteDate: String(partial.muteDate || ''),
    mutedUntil: Number(partial.mutedUntil) || 0,
    /** last fired slot key to avoid re-popup same minute */
    lastFiredKey: String(partial.lastFiredKey || ''),
    createdAt: partial.createdAt || now,
    updatedAt: partial.updatedAt || now
  }
}

export function listTimedReminds () {
  const store = window.store
  if (Array.isArray(store?.opsDiaryTimedReminds)) {
    return store.opsDiaryTimedReminds
  }
  try {
    const raw = getItem(LS_KEY)
    const list = raw ? JSON.parse(raw) : []
    return Array.isArray(list) ? list.map(createTimedRemind) : []
  } catch (e) {
    return []
  }
}

function persist (list) {
  const store = window.store
  if (store) store.opsDiaryTimedReminds = list
  try {
    setItem(LS_KEY, JSON.stringify(list))
  } catch (e) {}
  return list
}

export function saveTimedRemind (row) {
  const list = listTimedReminds().slice()
  const next = createTimedRemind({ ...row, updatedAt: Date.now() })
  const idx = list.findIndex(x => x.id === next.id)
  if (idx >= 0) list[idx] = next
  else list.unshift(next)
  persist(list)
  return next
}

export function removeTimedRemind (id) {
  return persist(listTimedReminds().filter(x => x.id !== id))
}

export function muteTimedRemindToday (id) {
  const today = toDateKey(new Date())
  const row = listTimedReminds().find(x => x.id === id)
  if (!row) return null
  return saveTimedRemind({ ...row, muteDate: today })
}

export function disableTimedRemind (id) {
  const row = listTimedReminds().find(x => x.id === id)
  if (!row) return null
  return saveTimedRemind({ ...row, enabled: false })
}

export function snoozeTimedRemind (id, ms) {
  const row = listTimedReminds().find(x => x.id === id)
  if (!row) return null
  const until = Date.now() + Math.max(60 * 1000, Number(ms) || 0)
  return saveTimedRemind({
    ...row,
    remindAt: until,
    lastFiredKey: '',
    muteDate: ''
  })
}

/** Due now: enabled, not muted today, past remindAt, not already fired this slot */
export function listDueTimedReminds (now = Date.now()) {
  const today = toDateKey(new Date(now))
  return listTimedReminds().filter(r => {
    if (r.enabled === false) return false
    if (r.muteDate && r.muteDate === today) return false
    if (r.mutedUntil && r.mutedUntil > now) return false
    if (!r.remindAt || r.remindAt > now) return false
    const slot = formatRemindAt(r.remindAt)
    if (r.lastFiredKey && r.lastFiredKey === slot) return false
    return true
  }).sort((a, b) => a.remindAt - b.remindAt)
}

export function markTimedRemindFired (id) {
  const row = listTimedReminds().find(x => x.id === id)
  if (!row) return null
  return saveTimedRemind({
    ...row,
    lastFiredKey: formatRemindAt(row.remindAt)
  })
}

export { LS_KEY as timedRemindLsKey }
