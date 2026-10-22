/**
 * Solar/lunar display helpers + Chinese rest-day detection for ops diary.
 */

import { getDayObservances, getFestivals } from './ops-diary-festivals'

/** Official rest / work adjustment (YYYY-MM-DD). rest=true 休, rest=false 班 */
const CN_DAY_OVERRIDES = {
  // 2024
  '2024-01-01': true,
  '2024-02-04': false,
  '2024-02-10': true, '2024-02-11': true, '2024-02-12': true,
  '2024-02-13': true, '2024-02-14': true, '2024-02-15': true, '2024-02-16': true, '2024-02-17': true,
  '2024-02-18': false,
  '2024-04-04': true, '2024-04-05': true, '2024-04-06': true, '2024-04-07': false,
  '2024-04-28': false,
  '2024-05-01': true, '2024-05-02': true, '2024-05-03': true, '2024-05-04': true, '2024-05-05': true,
  '2024-05-11': false,
  '2024-06-10': true,
  '2024-09-14': false,
  '2024-09-15': true, '2024-09-16': true, '2024-09-17': true,
  '2024-09-29': false,
  '2024-10-01': true, '2024-10-02': true, '2024-10-03': true, '2024-10-04': true,
  '2024-10-05': true, '2024-10-06': true, '2024-10-07': true,
  '2024-10-12': false,
  // 2025
  '2025-01-01': true,
  '2025-01-26': false,
  '2025-01-28': true, '2025-01-29': true, '2025-01-30': true, '2025-01-31': true,
  '2025-02-01': true, '2025-02-02': true, '2025-02-03': true, '2025-02-04': true,
  '2025-02-08': false,
  '2025-04-04': true, '2025-04-05': true, '2025-04-06': true,
  '2025-04-27': false,
  '2025-05-01': true, '2025-05-02': true, '2025-05-03': true, '2025-05-04': true, '2025-05-05': true,
  '2025-05-31': true,
  '2025-09-28': false,
  '2025-10-01': true, '2025-10-02': true, '2025-10-03': true, '2025-10-04': true,
  '2025-10-05': true, '2025-10-06': true, '2025-10-07': true, '2025-10-08': true,
  '2025-10-11': false,
  // 2026
  '2026-01-01': true, '2026-01-02': true, '2026-01-03': true,
  '2026-01-04': false,
  '2026-02-14': false,
  '2026-02-15': true, '2026-02-16': true, '2026-02-17': true, '2026-02-18': true,
  '2026-02-19': true, '2026-02-20': true, '2026-02-21': true, '2026-02-22': true, '2026-02-23': true,
  '2026-02-28': false,
  '2026-04-04': true, '2026-04-05': true, '2026-04-06': true,
  '2026-05-01': true, '2026-05-02': true, '2026-05-03': true, '2026-05-04': true, '2026-05-05': true,
  '2026-05-09': false,
  '2026-06-19': true, '2026-06-20': true, '2026-06-21': true,
  '2026-09-20': false,
  '2026-09-25': true, '2026-09-26': true, '2026-09-27': true,
  '2026-10-01': true, '2026-10-02': true, '2026-10-03': true, '2026-10-04': true,
  '2026-10-05': true, '2026-10-06': true, '2026-10-07': true,
  '2026-10-10': false,
  // 2027
  '2027-01-01': true, '2027-01-02': true, '2027-01-03': true,
  '2027-02-06': false,
  '2027-02-07': true, '2027-02-08': true, '2027-02-09': true, '2027-02-10': true,
  '2027-02-11': true, '2027-02-12': true, '2027-02-13': true,
  '2027-02-17': false,
  '2027-04-03': true, '2027-04-04': true, '2027-04-05': true,
  '2027-05-01': true, '2027-05-02': true, '2027-05-03': true, '2027-05-04': true, '2027-05-05': true,
  '2027-05-08': false,
  '2027-06-09': true, '2027-06-10': true, '2027-06-11': true,
  '2027-09-15': true, '2027-09-16': true, '2027-09-17': true,
  '2027-09-18': false,
  '2027-10-01': true, '2027-10-02': true, '2027-10-03': true, '2027-10-04': true,
  '2027-10-05': true, '2027-10-06': true, '2027-10-07': true,
  '2027-10-09': false
}

export function pad2 (n) {
  return String(n).padStart(2, '0')
}

export function toDateKey (d) {
  const x = d instanceof Date ? d : new Date(d)
  if (Number.isNaN(x.getTime())) return ''
  return `${x.getFullYear()}-${pad2(x.getMonth() + 1)}-${pad2(x.getDate())}`
}

export function parseDateKey (key) {
  const m = String(key || '').match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!m) return null
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
}

export function formatDateTime (ts) {
  const n = Number(ts)
  if (!Number.isFinite(n) || n <= 0) return '-'
  const d = new Date(n)
  return `${toDateKey(d)} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`
}

const LUNAR_DAY_CN = [
  '',
  '初一', '初二', '初三', '初四', '初五', '初六', '初七', '初八', '初九', '初十',
  '十一', '十二', '十三', '十四', '十五', '十六', '十七', '十八', '十九', '二十',
  '廿一', '廿二', '廿三', '廿四', '廿五', '廿六', '廿七', '廿八', '廿九', '三十'
]

const LUNAR_MONTH_CN = {
  1: '正月',
  2: '二月',
  3: '三月',
  4: '四月',
  5: '五月',
  6: '六月',
  7: '七月',
  8: '八月',
  9: '九月',
  10: '十月',
  11: '冬月',
  12: '腊月'
}

/** 24 节气名称（从小寒起） */
const SOLAR_TERM_NAMES = [
  '小寒', '大寒', '立春', '雨水', '惊蛰', '春分',
  '清明', '谷雨', '立夏', '小满', '芒种', '夏至',
  '小暑', '大暑', '立秋', '处暑', '白露', '秋分',
  '寒露', '霜降', '立冬', '小雪', '大雪', '冬至'
]

/** 相对 1900-01-06 02:05 的分钟偏移（传统节气推算表） */
const SOLAR_TERM_INFO = [
  0, 21208, 42467, 63836, 85337, 107014,
  128867, 150921, 173149, 195551, 218072, 240693,
  263343, 285989, 308563, 331033, 353350, 375494,
  397447, 419210, 440795, 462224, 483532, 504758
]

function getSolarTermDate (year, termIndex) {
  const base = Date.UTC(1900, 0, 6, 2, 5)
  const ms = 31556925974.7 * (year - 1900) + SOLAR_TERM_INFO[termIndex] * 60000
  return new Date(base + ms)
}

/** 若当天是节气则返回名称，否则空串 */
export function getSolarTerm (dateOrKey) {
  const d = dateOrKey instanceof Date ? dateOrKey : parseDateKey(dateOrKey)
  if (!d || Number.isNaN(d.getTime())) return ''
  const y = d.getFullYear()
  const key = toDateKey(d)
  for (let i = 0; i < 24; i++) {
    // 年末小寒/大寒可能落在下一年推算边界，多查相邻年
    for (const yy of [y - 1, y, y + 1]) {
      if (toDateKey(getSolarTermDate(yy, i)) === key) {
        return SOLAR_TERM_NAMES[i]
      }
    }
  }
  return ''
}

function toLunarDayCn (dayNum) {
  const n = Number(dayNum)
  if (Number.isFinite(n) && LUNAR_DAY_CN[n]) return LUNAR_DAY_CN[n]
  return `${dayNum}日`
}

function toLunarMonthCn (monthPart) {
  const raw = String(monthPart || '').trim()
  if (!raw) return ''
  if (/月/.test(raw) && !/^\d+月$/.test(raw)) {
    return raw.replace(/月月/, '月')
  }
  const num = Number(String(raw).replace(/月/g, ''))
  if (LUNAR_MONTH_CN[num]) return LUNAR_MONTH_CN[num]
  return /月/.test(raw) ? raw : `${raw}月`
}

/** 阴历文案：八月初一 */
export function getLunarLabel (dateOrKey) {
  const d = dateOrKey instanceof Date ? dateOrKey : parseDateKey(dateOrKey)
  if (!d || Number.isNaN(d.getTime())) return '-'
  try {
    const fmt = new Intl.DateTimeFormat('zh-CN-u-ca-chinese', {
      month: 'long',
      day: 'numeric'
    })
    const parts = fmt.formatToParts(d)
    const month = toLunarMonthCn(parts.find(p => p.type === 'month')?.value || '')
    const dayRaw = parts.find(p => p.type === 'day')?.value || ''
    const day = toLunarDayCn(dayRaw)
    if (month && day) return `${month}${day}`
    return fmt.format(d).replace(/\s/g, '').replace(/(\d+)日$/, (_, n) => toLunarDayCn(n))
  } catch (_) {
    return '-'
  }
}

export function getSolarLabel (dateOrKey) {
  const d = dateOrKey instanceof Date ? dateOrKey : parseDateKey(dateOrKey)
  if (!d || Number.isNaN(d.getTime())) return '-'
  const week = ['日', '一', '二', '三', '四', '五', '六'][d.getDay()]
  const term = getSolarTerm(d)
  const base = `${toDateKey(d)} 周${week}`
  return term ? `${base} · ${term}` : base
}

/** 中文星期名，如「星期四」 */
export function getChineseWeekName (dateOrKey) {
  const d = dateOrKey instanceof Date ? dateOrKey : parseDateKey(dateOrKey)
  if (!d || Number.isNaN(d.getTime())) return ''
  return ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'][d.getDay()]
}

/** 中文日期完整格式，如「2026年9月24日 星期四」 */
export function formatChineseDate (dateOrKey) {
  const d = dateOrKey instanceof Date ? dateOrKey : parseDateKey(dateOrKey)
  if (!d || Number.isNaN(d.getTime())) return '-'
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 ${getChineseWeekName(d)}`
}

/** 中文日期（不含星期），如「2026年9月24日」 */
export function formatChineseDateShort (dateOrKey) {
  const d = dateOrKey instanceof Date ? dateOrKey : parseDateKey(dateOrKey)
  if (!d || Number.isNaN(d.getTime())) return '-'
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`
}

/**
 * @returns {{ isRest: boolean, label: string, kind: 'holiday'|'weekend'|'workday'|'makeup' }}
 */
export function getRestInfo (dateOrKey) {
  const key = typeof dateOrKey === 'string' ? dateOrKey : toDateKey(dateOrKey)
  const d = parseDateKey(key)
  if (!d) {
    return { isRest: false, label: '-', kind: 'workday' }
  }
  if (Object.prototype.hasOwnProperty.call(CN_DAY_OVERRIDES, key)) {
    const rest = CN_DAY_OVERRIDES[key]
    return rest
      ? { isRest: true, label: '休', kind: 'holiday' }
      : { isRest: false, label: '班', kind: 'makeup' }
  }
  const day = d.getDay()
  if (day === 0 || day === 6) {
    return { isRest: true, label: '休', kind: 'weekend' }
  }
  return { isRest: false, label: '班', kind: 'workday' }
}

export function enrichDateMeta (dateKey) {
  const rest = getRestInfo(dateKey)
  const festivals = getFestivals(dateKey)
  const observances = getDayObservances(dateKey, getSolarTerm)
  return {
    date: dateKey,
    solar: getSolarLabel(dateKey),
    lunar: getLunarLabel(dateKey),
    solarTerm: getSolarTerm(dateKey),
    festivals,
    observances,
    isRest: rest.isRest,
    restLabel: rest.label,
    restKind: rest.kind
  }
}
