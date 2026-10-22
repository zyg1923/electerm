/**
 * Diary import/export: csv / xlsx / xls via SheetJS.
 */

import * as XLSX from 'xlsx'
import { formatDateTime, toDateKey } from './ops-diary-calendar'
import { createDiaryEntry, withMeta } from './ops-diary'

export const DIARY_HEADERS = [
  '日期',
  '标题',
  '内容',
  '阳历',
  '阴历',
  '是否休息',
  '是否加班',
  '加班时长(小时)',
  '是否请假',
  '请假时长(小时)',
  '是否调休',
  '调休时长(小时)',
  '是否出差',
  '创建时间',
  '编辑时间',
  'ID'
]

function rowFromEntry (entry) {
  const m = withMeta(entry)
  return {
    日期: m.date,
    标题: m.title || '',
    内容: m.content || '',
    阳历: m.solar || '',
    阴历: m.lunar || '',
    是否休息: m.isRest ? '是' : '否',
    是否加班: m.overtime ? '是' : '否',
    '加班时长(小时)': Number(m.overtimeHours) || 0,
    是否请假: m.leave ? '是' : '否',
    '请假时长(小时)': Number(m.leaveHours) || 0,
    是否调休: m.compLeave ? '是' : '否',
    '调休时长(小时)': Number(m.compLeaveHours) || 0,
    是否出差: m.businessTrip ? '是' : '否',
    创建时间: formatDateTime(m.createdAt),
    编辑时间: formatDateTime(m.updatedAt),
    ID: m.id || ''
  }
}

function pick (row, keys) {
  for (const k of keys) {
    if (row[k] != null && String(row[k]).trim() !== '') {
      return String(row[k]).trim()
    }
  }
  return ''
}

function parseMaybeTime (s) {
  if (!s) return 0
  const t = Date.parse(String(s).replace(/-/g, '/'))
  return Number.isFinite(t) ? t : 0
}

function normalizeDateCell (v) {
  if (v == null || v === '') return ''
  if (v instanceof Date) {
    return toDateKey(v)
  }
  if (typeof v === 'number' && XLSX.SSF) {
    // excel serial date
    try {
      const parsed = XLSX.SSF.parse_date_code(v)
      if (parsed) {
        return `${parsed.y}-${String(parsed.m).padStart(2, '0')}-${String(parsed.d).padStart(2, '0')}`
      }
    } catch (_) {}
  }
  const s = String(v).trim()
  // YYYY-MM-DD / YYYY/MM/DD / YYYY.MM.DD（可带时间后缀，如 2025-01-01 12:30:00）
  const m = s.match(/^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})(?:\s|T|$)/)
  if (m) {
    return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`
  }
  // YYYYMMDD
  const compact = s.match(/^(\d{4})(\d{2})(\d{2})$/)
  if (compact) {
    return `${compact[1]}-${compact[2]}-${compact[3]}`
  }
  // 2025年1月1日
  const cn = s.match(/^(\d{4})年(\d{1,2})月(\d{1,2})日/)
  if (cn) {
    return `${cn[1]}-${cn[2].padStart(2, '0')}-${cn[3].padStart(2, '0')}`
  }
  const t = Date.parse(s)
  if (Number.isFinite(t)) return toDateKey(new Date(t))
  return s
}

function parseBoolCell (v) {
  if (v == null) return false
  const s = String(v).trim().toLowerCase()
  if (['是', 'true', '1', 'y', 'yes', '加班', '请假', '调休', '出差', '√', '✓'].includes(s)) return true
  return false
}

function parseHoursCell (v) {
  const n = Number(v)
  return Number.isFinite(n) && n >= 0 ? n : 0
}

export function entryFromImportRow (row) {
  const date = normalizeDateCell(pick(row, ['日期', 'date', 'Date', 'DATE']))
  if (!date) return null
  const title = pick(row, ['标题', 'title', 'Title', 'TITLE'])
  const content = pick(row, ['内容', 'content', 'Content', '正文', 'CONTENT'])
  const id = pick(row, ['ID', 'id', 'Id'])
  const createdAt = parseMaybeTime(pick(row, ['创建时间', 'createdAt', 'created_at', 'Created At']))
  const updatedAt = parseMaybeTime(pick(row, ['编辑时间', 'updatedAt', 'updated_at', 'Updated At']))
  const overtime = parseBoolCell(pick(row, ['是否加班', 'overtime', 'Overtime', 'OT']))
  const overtimeHours = parseHoursCell(pick(row, ['加班时长(小时)', '加班时长', 'overtimeHours', 'hours']))
  const leave = parseBoolCell(pick(row, ['是否请假', 'leave', 'Leave', '请假']))
  const leaveHours = parseHoursCell(pick(row, ['请假时长(小时)', '请假时长', 'leaveHours']))
  const compLeave = parseBoolCell(pick(row, ['是否调休', 'compLeave', '调休', 'CompLeave']))
  const compLeaveHours = parseHoursCell(pick(row, ['调休时长(小时)', '调休时长', 'compLeaveHours']))
  const businessTrip = parseBoolCell(pick(row, ['是否出差', 'businessTrip', '出差', 'BusinessTrip']))
  return createDiaryEntry({
    id: id || undefined,
    date,
    title,
    content,
    overtime,
    overtimeHours,
    leave,
    leaveHours,
    compLeave,
    compLeaveHours,
    businessTrip,
    createdAt: createdAt || Date.now(),
    updatedAt: updatedAt || Date.now()
  })
}

export function buildDiarySheetRows (entries) {
  return (entries || []).map(rowFromEntry)
}

export const DIARY_TEMPLATE_HEADERS = [
  '日期',
  '标题',
  '内容',
  '是否加班',
  '加班时长(小时)',
  '是否请假',
  '请假时长(小时)',
  '是否调休',
  '调休时长(小时)',
  '是否出差'
]

/**
 * Export a blank xlsx template with simplified headers + empty rows.
 */
export function exportDiaryTemplate () {
  const aoa = [DIARY_TEMPLATE_HEADERS]
  for (let i = 0; i < 60; i++) aoa.push(['', '', '', '', '', '', ''])
  const sheet = XLSX.utils.aoa_to_sheet(aoa)
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, sheet, '日志')
  const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' })
  return {
    blob: new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
    filename: 'ops-diary-template.xlsx'
  }
}

/**
 * Parse plain-text work log (log.txt style) into diary entries
 * matching the import template columns:
 * 日期 / 标题 / 内容 / 是否加班 / 加班时长(小时)
 *
 * Block format:
 *   --------------------
 *   2026-09-08 星期二 8h 加班1h
 *   content lines...
 */
export function parseDiaryPlainText (text) {
  const raw = String(text || '').replace(/^\uFEFF/, '')
  const lines = raw.split(/\r?\n/)
  const blocks = []
  let cur = []
  const flush = () => {
    const nonempty = cur.map(l => l.replace(/\s+$/g, '')).filter(l => l.trim())
    cur = []
    if (nonempty.length) blocks.push(nonempty)
  }
  for (const line of lines) {
    if (/^-{10,}\s*$/.test(line)) {
      flush()
      continue
    }
    cur.push(line)
  }
  flush()

  const entries = []
  for (const block of blocks) {
    const head = block[0]
    const hm = head.match(/^(\d{4})-(\d{1,2})-(\d{1,2})\s+星期[一二三四五六日天](.*)$/)
    if (!hm) continue
    const date = `${hm[1]}-${hm[2].padStart(2, '0')}-${hm[3].padStart(2, '0')}`
    const rest = hm[4] || ''
    const { overtime, overtimeHours } = parseTextLogOvertime(rest)
    const { leave, leaveHours } = parseTextLogLeave(rest)
    const { compLeave, compLeaveHours } = parseTextLogCompLeave(rest + '\n' + block.slice(1).join('\n'))
    const body = block.slice(1).join('\n').replace(/^\n+/, '').replace(/\n+$/, '')
    // 标题留空：正文已含完整内容，避免标题与内容重复
    const row = entryFromImportRow({
      日期: date,
      标题: '',
      内容: body,
      是否加班: overtime ? '是' : '否',
      '加班时长(小时)': overtimeHours,
      是否请假: leave ? '是' : '否',
      '请假时长(小时)': leaveHours,
      是否调休: compLeave ? '是' : '否',
      '调休时长(小时)': compLeaveHours
    })
    if (row) entries.push(row)
  }
  return entries
}

function parseTextLogOvertime (rest) {
  const s = String(rest || '')
  let overtime = /加班/.test(s)
  let overtimeHours = 0

  // 加班1.5h / 加班 1.5h / 春节加班 6.5h / 加班1.5h+5h
  const reOt = /加班\s*([\d.]+(?:\s*\+\s*[\d.]+)*)\s*h?/g
  let m
  while ((m = reOt.exec(s))) {
    const sum = String(m[1]).split(/\s*\+\s*/).reduce((a, p) => {
      const n = Number(p)
      return a + (Number.isFinite(n) ? n : 0)
    }, 0)
    overtimeHours += sum
  }

  // +6h加班 / + 1h加班
  const reTail = /\+\s*([\d.]+)\s*h?\s*加班/g
  while ((m = reTail.exec(s))) {
    overtimeHours += Number(m[1]) || 0
    overtime = true
  }

  return {
    overtime: overtime || overtimeHours > 0,
    overtimeHours: Math.max(0, Math.round(overtimeHours * 100) / 100)
  }
}

function parseTextLogLeave (rest) {
  const s = String(rest || '')
  let leave = /请假/.test(s)
  let leaveHours = 0
  const re = /请假\s*([\d.]+)\s*h?/g
  let m
  while ((m = re.exec(s))) {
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
  return {
    leave: leave || leaveHours > 0,
    leaveHours: Math.max(0, Math.round(leaveHours * 100) / 100)
  }
}

function parseTextLogCompLeave (rest) {
  const s = String(rest || '')
  let compLeave = /调休/.test(s)
  let compLeaveHours = 0
  const re = /调休\s*([\d.]+)\s*h?/g
  let m
  while ((m = re.exec(s))) {
    compLeaveHours += Number(m[1]) || 0
  }
  if (/全天调休|调休\s*(一天|整天|全天)/.test(s) && compLeaveHours <= 0) {
    compLeaveHours = 8
  }
  if (/上午调休|调休上午|下午调休|调休下午|半天调休/.test(s) && compLeaveHours <= 0) {
    compLeaveHours = 4
  }
  if (compLeave && compLeaveHours <= 0) {
    compLeaveHours = 4
  }
  return {
    compLeave: compLeave || compLeaveHours > 0,
    compLeaveHours: Math.max(0, Math.round(compLeaveHours * 100) / 100)
  }
}


export function exportDiaryBlob (entries, format = 'xlsx') {
  const rows = buildDiarySheetRows(entries)
  const sheet = XLSX.utils.json_to_sheet(rows, { header: DIARY_HEADERS })
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, sheet, '日志')
  const fmt = String(format || 'xlsx').toLowerCase()
  if (fmt === 'csv') {
    const csv = XLSX.utils.sheet_to_csv(sheet)
    return {
      blob: new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }),
      filename: `ops-diary-${toDateKey(new Date())}.csv`
    }
  }
  const bookType = fmt === 'xls' ? 'xls' : 'xlsx'
  const buf = XLSX.write(wb, { bookType, type: 'array' })
  const mime = bookType === 'xls'
    ? 'application/vnd.ms-excel'
    : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  return {
    blob: new Blob([buf], { type: mime }),
    filename: `ops-diary-${toDateKey(new Date())}.${bookType}`
  }
}

export function downloadBlob (blob, filename) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}

export async function parseDiaryFile (file) {
  const name = String(file.name || '').toLowerCase()
  const isText = name.endsWith('.txt') ||
    name.endsWith('.log') ||
    String(file.type || '').startsWith('text/')

  if (isText) {
    const text = await file.text()
    const entries = parseDiaryPlainText(text)
    if (!entries.length) {
      throw new Error('未解析到有效日志块（需要「YYYY-MM-DD 星期X」开头）')
    }
    return { entries, sheetName: 'text', fileName: file.name || name }
  }

  const buf = await file.arrayBuffer()
  // 不用 cellDates：SheetJS 生成的 Date 会带本地时区偏移（如 9/26 变成 9-25 23:59），
  // 改为保留原始序列号/文本，由 normalizeDateCell 统一解析（SSF.parse_date_code 结果正确）。
  const wb = XLSX.read(buf, { type: 'array', cellDates: false })
  const sheetName = wb.SheetNames[0]
  if (!sheetName) {
    throw new Error('文件中没有工作表')
  }
  const sheet = wb.Sheets[sheetName]
  const json = XLSX.utils.sheet_to_json(sheet, { defval: '' })
  const entries = []
  for (const row of json) {
    const e = entryFromImportRow(row)
    if (e) entries.push(e)
  }
  if (!entries.length) {
    throw new Error('未解析到有效日志行（需要「日期」列）')
  }
  return { entries, sheetName, fileName: file.name || name }
}

/**
 * Build import conflict plan against existing diary.
 * Match priority: same id → same date+title → same date (first)
 */
export function buildImportPlan (incomingList, existingList) {
  const existing = existingList || []
  const byId = new Map(existing.map(e => [e.id, e]))
  const byDate = new Map()
  for (const e of existing) {
    if (!byDate.has(e.date)) byDate.set(e.date, [])
    byDate.get(e.date).push(e)
  }

  return (incomingList || []).map((inc, index) => {
    let existingHit = null
    let matchType = ''
    if (inc.id && byId.has(inc.id)) {
      existingHit = byId.get(inc.id)
      matchType = 'id'
    } else {
      const sameDay = byDate.get(inc.date) || []
      existingHit = sameDay.find(e => (e.title || '') === (inc.title || '')) ||
        (sameDay.length === 1 ? sameDay[0] : null)
      if (existingHit) {
        matchType = sameDay.find(e => (e.title || '') === (inc.title || '')) ? 'date+title' : 'date'
      }
    }
    return {
      key: `${index}-${inc.date}-${inc.id || ''}`,
      incoming: inc,
      existing: existingHit,
      matchType,
      action: existingHit ? 'replace' : 'add' // default: replace conflicts, add new
    }
  })
}
