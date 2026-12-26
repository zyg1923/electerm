/**
 * Diary helpers for the monthly overtime/leave report and the weekly export list.
 */

import dayjs from 'dayjs'

const WEEKDAY_NAMES = ['日', '一', '二', '三', '四', '五', '六']

/** Monday of the week that contains `value`. Sunday belongs to the week that started the previous Monday. */
export function mondayOf (value) {
  const d = dayjs(value)
  const weekday = d.day()
  const delta = weekday === 0 ? -6 : 1 - weekday
  return d.add(delta, 'day').startOf('day')
}

/** Monday–Sunday range that contains `value`. */
export function weekRange (value) {
  const monday = mondayOf(value)
  return {
    from: monday.format('YYYY-MM-DD'),
    to: monday.add(6, 'day').format('YYYY-MM-DD'),
    monday
  }
}

export function formatRangeLabel (from, to) {
  const a = dayjs(from)
  const b = dayjs(to)
  return `${from}（周${WEEKDAY_NAMES[a.day()]}） ~ ${to}（周${WEEKDAY_NAMES[b.day()]}）`
}

/**
 * Diary rows in the date range, oldest day first.
 * Same-day rows follow createdAt so the order stays stable.
 */
export function listDiaryInRange (entries, from, to) {
  return (entries || [])
    .filter(e => e?.date && e.date >= from && e.date <= to)
    .slice()
    .sort((a, b) => {
      if (a.date !== b.date) return a.date.localeCompare(b.date)
      return (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0)
    })
}

export function listMonthAttendance (entries, from, to) {
  return (entries || [])
    .filter(e => e?.date && e.date >= from && e.date <= to)
    .filter(e => (e.overtime && Number(e.overtimeHours) > 0) || (e.leave && Number(e.leaveHours) > 0))
    .slice()
    .sort((a, b) => {
      if (a.date !== b.date) return a.date.localeCompare(b.date)
      return (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0)
    })
}

export function diaryFullText (entry) {
  const title = String(entry?.title || '').trim()
  const content = String(entry?.content || '').trim()
  if (title && content && title !== content) return `${title}\n${content}`
  return content || title || '（无正文）'
}

export function diaryBrief (entry, max = 42) {
  const text = diaryFullText(entry).replace(/\s+/g, ' ').trim()
  if (!text) return '（无正文）'
  if (text.length <= max) return text
  return `${text.slice(0, max)}…`
}

export function sumHours (rows, key) {
  return Math.round((rows || []).reduce((n, r) => n + (Number(r?.[key]) || 0), 0) * 100) / 100
}
