/**
 * Festivals / memorial days for ops diary calendar cells.
 * Combines fixed solar dates + major lunar festivals.
 * (No import from ops-diary-calendar — avoid circular deps.)
 */

function pad2 (n) {
  return String(n).padStart(2, '0')
}

function toDateKey (d) {
  const x = d instanceof Date ? d : new Date(d)
  if (Number.isNaN(x.getTime())) return ''
  return `${x.getFullYear()}-${pad2(x.getMonth() + 1)}-${pad2(x.getDate())}`
}

function parseDateKey (key) {
  const m = String(key || '').match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!m) return null
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
}

/** MM-DD → names (solar / Gregorian) */
const SOLAR_FESTIVALS = {
  '01-01': ['元旦'],
  '02-14': ['情人节'],
  '03-08': ['妇女节'],
  '03-12': ['植树节'],
  '04-01': ['愚人节'],
  '05-01': ['劳动节'],
  '05-04': ['青年节'],
  '06-01': ['儿童节'],
  '07-01': ['建党节'],
  '07-07': ['七七事变纪念日'],
  '08-01': ['建军节'],
  '09-03': ['中国人民抗日战争胜利纪念日'],
  '09-10': ['教师节'],
  '09-18': ['九一八事变纪念日'],
  '10-01': ['国庆节'],
  '10-25': ['台湾光复纪念日', '抗美援朝纪念日'],
  '10-31': ['万圣节'],
  '11-11': ['光棍节'],
  '12-13': ['南京大屠杀死难者国家公祭日'],
  '12-24': ['平安夜'],
  '12-25': ['圣诞节']
}

/** lunar month-day → names（正月=1 … 腊月=12） */
const LUNAR_FESTIVALS = {
  '1-1': ['春节'],
  '1-15': ['元宵节'],
  '2-2': ['龙抬头'],
  '5-5': ['端午节'],
  '7-7': ['七夕'],
  '7-15': ['中元节'],
  '8-15': ['中秋节'],
  '9-9': ['重阳节'],
  '12-8': ['腊八节']
}

function getLunarMonthDay (d) {
  try {
    const fmt = new Intl.DateTimeFormat('zh-CN-u-ca-chinese', {
      month: 'numeric',
      day: 'numeric'
    })
    const parts = fmt.formatToParts(d)
    let month = 0
    let day = 0
    for (const p of parts) {
      if (p.type === 'month') month = Number(String(p.value).replace(/\D/g, '')) || 0
      if (p.type === 'day') day = Number(String(p.value).replace(/\D/g, '')) || 0
    }
    if (!month || !day) {
      // fallback parse e.g. "八月廿八"
      const s = fmt.format(d)
      const m = s.match(/(\d+)\s*月/)
      const dd = s.match(/(\d+)\s*日/) || s.match(/初([一二三四五六七八九十]+)|廿([一二三四五六七八九])|三十|([一二三四五六七八九十]+)日/)
      if (m) month = Number(m[1]) || month
      if (dd && dd[1]) day = Number(dd[1]) || day
    }
    return { month, day }
  } catch (e) {
    return { month: 0, day: 0 }
  }
}

/** nth weekday of month: n=1..5 or -1 for last; weekday 0=Sun..6=Sat */
function nthWeekdayOfMonth (year, monthIndex, weekday, n) {
  if (n > 0) {
    const first = new Date(year, monthIndex, 1)
    const shift = (weekday - first.getDay() + 7) % 7
    const day = 1 + shift + (n - 1) * 7
    const d = new Date(year, monthIndex, day)
    if (d.getMonth() !== monthIndex) return null
    return d
  }
  const last = new Date(year, monthIndex + 1, 0)
  const shift = (last.getDay() - weekday + 7) % 7
  return new Date(year, monthIndex, last.getDate() - shift)
}

function getRelativeFestivals (d) {
  const y = d.getFullYear()
  const key = toDateKey(d)
  const out = []
  const mothers = nthWeekdayOfMonth(y, 4, 0, 2) // May, 2nd Sunday
  const fathers = nthWeekdayOfMonth(y, 5, 0, 3) // June, 3rd Sunday
  const thanksgiving = nthWeekdayOfMonth(y, 10, 4, 4) // Nov, 4th Thursday
  if (mothers && toDateKey(mothers) === key) out.push('母亲节')
  if (fathers && toDateKey(fathers) === key) out.push('父亲节')
  if (thanksgiving && toDateKey(thanksgiving) === key) out.push('感恩节')
  return out
}

/**
 * @returns {string[]} festival / memorial names for the date (no solar terms)
 */
export function getFestivals (dateOrKey) {
  const d = dateOrKey instanceof Date ? dateOrKey : parseDateKey(dateOrKey)
  if (!d || Number.isNaN(d.getTime())) return []
  const md = `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
  const names = [...(SOLAR_FESTIVALS[md] || [])]
  const lunar = getLunarMonthDay(d)
  if (lunar.month && lunar.day) {
    const lk = `${lunar.month}-${lunar.day}`
    names.push(...(LUNAR_FESTIVALS[lk] || []))
  }
  names.push(...getRelativeFestivals(d))
  // unique preserve order
  return [...new Set(names)]
}

/**
 * Solar term + festivals for cell / meta display.
 * @returns {string[]}
 */
export function getDayObservances (dateOrKey, getSolarTermFn) {
  const list = []
  if (typeof getSolarTermFn === 'function') {
    const term = getSolarTermFn(dateOrKey)
    if (term) list.push(term)
  }
  list.push(...getFestivals(dateOrKey))
  return list
}
