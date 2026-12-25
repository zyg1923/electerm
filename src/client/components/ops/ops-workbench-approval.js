/**
 * Workbench overtime / leave workflow helpers.
 * - Query existing applications (real read APIs) and bind processInstanceId
 * - Build form payloads with diary defaults
 * - Start process is MOCK only (no real submit) until enabled
 */

import {
  getWorkbenchAuth,
  workbenchRequest
} from './ops-workbench-api'
import {
  getScheduleSettings,
  isDiaryWorkday
} from './ops-diary-schedule'
import { getItem, setItem } from '../../common/safe-local-storage'

const BASE = 'http://192.168.0.4:3002/workbench/api'

/** true = call real workbench startProcess */
export const REAL_START_PROCESS = true

const LS_DEPT_HEAD = 'ops-workbench-last-dept-head'
const LS_DEPT_USERS = 'ops-diary-dept-users'
const LS_LEAVE_TYPES = 'ops-diary-leave-types'
const LS_COPY_USERS_OT = 'ops-workbench-last-copy-users-ot'
const LS_COPY_USERS_LEAVE = 'ops-workbench-last-copy-users-leave'
const PROCESS_KEY_OT = 'work-overtime'
const PROCESS_KEY_LEAVE = 'leave-apply'

/** Builtin CC defaults (names + workbench ids from leave-apply process). */
export const DEFAULT_COPY_NAMES_OT = ['尤爽']
export const DEFAULT_COPY_NAMES_LEAVE = ['王桂荣', '林毅', '尤爽']
const KNOWN_COPY_USERS = {
  尤爽: { id: '1622442416548524033', name: '尤爽' },
  王桂荣: { id: '1622442269546557442', name: '王桂荣' },
  林毅: { id: '1622441698659840001', name: '林毅' }
}

/** 午休固定 12:00–13:30，时长计算时按重叠扣减 */
export const LUNCH_HOURS = 1.5
export const LUNCH_START_HM = '12:00'
export const LUNCH_END_HM = '13:30'
/** 休息日（法定假 / 大小周等班制休息）默认开始 */
const REST_START_HM = '08:30'
/** 工作日默认开始（下班后加班） */
const WORKDAY_START_HM = '18:00'

export function getLastDeptHead () {
  try {
    const raw = getItem(LS_DEPT_HEAD)
    if (!raw) return null
    const o = JSON.parse(raw)
    if (o?.id) return { id: String(o.id), name: String(o.name || '') }
  } catch (e) {}
  return null
}

export function saveLastDeptHead (user) {
  if (!user?.id) return null
  const next = { id: String(user.id), name: String(user.name || user.realName || '') }
  try {
    setItem(LS_DEPT_HEAD, JSON.stringify(next))
  } catch (e) {}
  return next
}

export function listLocalDeptUsers () {
  try {
    const raw = getItem(LS_DEPT_USERS)
    const list = raw ? JSON.parse(raw) : []
    return Array.isArray(list) ? list : []
  } catch (e) {
    return []
  }
}

/** Full replace local dept-user list (全量同步). */
export function replaceLocalDeptUsers (remoteList = []) {
  const next = (Array.isArray(remoteList) ? remoteList : []).map(u => ({
    id: String(u.id),
    name: String(u.name || u.realName || u.account || u.id),
    account: String(u.account || ''),
    deptName: String(u.deptName || '')
  })).sort((a, b) => String(a.name).localeCompare(String(b.name), 'zh'))
  try {
    setItem(LS_DEPT_USERS, JSON.stringify(next))
  } catch (e) {}
  return next
}

/** Prefer last-used dept head; else first. */
export function pickDefaultDeptHead (list = listLocalDeptUsers()) {
  const arr = Array.isArray(list) ? list : []
  const last = getLastDeptHead()
  if (last?.id) {
    const hit = arr.find(u => String(u.id) === String(last.id))
    if (hit) return hit
    return last
  }
  return arr[0] || null
}

function copyUsersLsKey (kind) {
  return kind === 'leave' ? LS_COPY_USERS_LEAVE : LS_COPY_USERS_OT
}

function normalizeCopyUserList (list = []) {
  const out = []
  const seen = new Set()
  for (const u of Array.isArray(list) ? list : []) {
    const id = String(u?.id || '').trim()
    if (!id || seen.has(id)) continue
    seen.add(id)
    out.push({
      id,
      name: String(u.name || u.realName || u.account || id)
    })
  }
  return out
}

/**
 * Last CC list for overtime/leave.
 * @returns {{ saved: boolean, users: {id:string,name:string}[] }}
 * saved=false → never submitted, use builtin defaults
 * saved=true + users=[] → last time cleared, keep empty
 */
export function getLastCopyUsers (kind = 'ot') {
  try {
    const raw = getItem(copyUsersLsKey(kind))
    if (!raw) return { saved: false, users: [] }
    const o = JSON.parse(raw)
    if (o && o.saved === true) {
      return { saved: true, users: normalizeCopyUserList(o.users) }
    }
    // legacy: bare array means previously saved
    if (Array.isArray(o)) {
      return { saved: true, users: normalizeCopyUserList(o) }
    }
  } catch (e) {}
  return { saved: false, users: [] }
}

export function saveLastCopyUsers (kind = 'ot', users = []) {
  const next = {
    saved: true,
    users: normalizeCopyUserList(users)
  }
  try {
    setItem(copyUsersLsKey(kind), JSON.stringify(next))
  } catch (e) {}
  return next
}

/** Resolve display names against dept list, then known workbench ids. */
export function resolveCopyUsersByNames (names = [], list = listLocalDeptUsers()) {
  const arr = Array.isArray(list) ? list : []
  const out = []
  const seen = new Set()
  for (const name of names || []) {
    const n = String(name || '').trim()
    if (!n) continue
    const hit = arr.find(u => String(u.name || '') === n) ||
      arr.find(u => String(u.name || '').includes(n)) ||
      KNOWN_COPY_USERS[n] ||
      null
    if (!hit?.id) continue
    const id = String(hit.id)
    if (seen.has(id)) continue
    seen.add(id)
    out.push({
      id,
      name: String(hit.name || n)
    })
  }
  return out
}

/**
 * Default CC: last submission wins (incl. empty);
 * first time → OT 尤爽 / leave 王桂荣,林毅,尤爽.
 */
export function pickDefaultCopyUsers (kind = 'ot', list = listLocalDeptUsers()) {
  const last = getLastCopyUsers(kind)
  if (last.saved) {
    // re-resolve names against current dept list when possible
    return last.users.map((u) => {
      const hit = (Array.isArray(list) ? list : []).find(x => String(x.id) === String(u.id))
      return hit
        ? { id: String(hit.id), name: String(hit.name || u.name || '') }
        : u
    })
  }
  const names = kind === 'leave' ? DEFAULT_COPY_NAMES_LEAVE : DEFAULT_COPY_NAMES_OT
  return resolveCopyUsersByNames(names, list)
}

export function formatCopyUserIds (users = []) {
  return normalizeCopyUserList(users).map(u => u.id).join(',')
}

export function formatCopyUserNames (users = []) {
  return normalizeCopyUserList(users).map(u => u.name).join(',')
}

export function listLocalLeaveTypes () {
  try {
    const raw = getItem(LS_LEAVE_TYPES)
    const list = raw ? JSON.parse(raw) : []
    return Array.isArray(list) ? list : []
  } catch (e) {
    return []
  }
}

export function replaceLocalLeaveTypes (remoteList = []) {
  const next = (Array.isArray(remoteList) ? remoteList : []).map((x) => {
    if (typeof x === 'string') return { label: x, value: x }
    return {
      label: String(x.label || x.value || ''),
      value: String(x.value || x.label || '')
    }
  }).filter(x => x.value)
  try {
    setItem(LS_LEAVE_TYPES, JSON.stringify(next))
  } catch (e) {}
  return next
}

const DEFAULT_LEAVE_TYPES = [
  { label: '事假', value: '事假' },
  { label: '病假', value: '病假' },
  { label: '年假（0.0）', value: '年假（0.0）' },
  { label: '小时假', value: '小时假' },
  { label: '婚假（0.0）', value: '婚假（0.0）' },
  { label: '产假', value: '产假' },
  { label: '陪产假', value: '陪产假' },
  { label: '哺乳假', value: '哺乳假' },
  { label: '丧假', value: '丧假' }
]

export function getLeaveTypeOptions () {
  const local = listLocalLeaveTypes()
  return local.length ? local : DEFAULT_LEAVE_TYPES
}

function pad2 (n) {
  return String(n).padStart(2, '0')
}

function formatDateTime (dateKey, hm = REST_START_HM) {
  return `${dateKey} ${hm}`
}

function parseDateTime (dateTimeStr) {
  return new Date(String(dateTimeStr || '').replace(/-/g, '/'))
}

function formatDateTimeValue (d) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}

export function addHoursToDateTime (dateTimeStr, hours) {
  const d = parseDateTime(dateTimeStr)
  if (!Number.isFinite(d.getTime())) return dateTimeStr
  d.setTime(d.getTime() + Number(hours) * 3600 * 1000)
  return formatDateTimeValue(d)
}

function lunchWindowMs (dayDate) {
  const y = dayDate.getFullYear()
  const m = dayDate.getMonth()
  const day = dayDate.getDate()
  return {
    start: new Date(y, m, day, 12, 0, 0, 0).getTime(),
    end: new Date(y, m, day, 13, 30, 0, 0).getTime()
  }
}

/** Wall-clock hours between two `yyyy-MM-dd HH:mm` strings. */
export function durationHoursBetween (startTime, endTime) {
  const d1 = parseDateTime(startTime).getTime()
  const d2 = parseDateTime(endTime).getTime()
  if (!Number.isFinite(d1) || !Number.isFinite(d2) || d2 < d1) return 0
  return Math.round(((d2 - d1) / 3600000) * 100) / 100
}

/** Overlap hours with 12:00–13:30 lunch across the range. */
export function lunchOverlapHours (startTime, endTime) {
  const t0 = parseDateTime(startTime).getTime()
  const t1 = parseDateTime(endTime).getTime()
  if (!Number.isFinite(t0) || !Number.isFinite(t1) || t1 <= t0) return 0
  let overlap = 0
  const cur = new Date(t0)
  cur.setHours(0, 0, 0, 0)
  const last = new Date(t1)
  last.setHours(0, 0, 0, 0)
  while (cur.getTime() <= last.getTime()) {
    const { start, end } = lunchWindowMs(cur)
    const a = Math.max(t0, start)
    const b = Math.min(t1, end)
    if (b > a) overlap += (b - a) / 3600000
    cur.setDate(cur.getDate() + 1)
  }
  return Math.round(overlap * 100) / 100
}

/**
 * Net work hours = wall clock − lunch overlap (12:00–13:30).
 * e.g. 08:30–12:00 → 3.5h；08:30–14:00 → 4h；08:30–18:00 → 8h
 */
export function workDurationHours (startTime, endTime) {
  const wall = durationHoursBetween(startTime, endTime)
  const lunch = lunchOverlapHours(startTime, endTime)
  return Math.max(0, Math.round((wall - lunch) * 100) / 100)
}

/**
 * Add net work hours from start, skipping lunch 12:00–13:30.
 * e.g. 08:30 + 3.5h → 12:00；+4h → 14:00；+8h → 18:00
 */
export function addWorkHours (startTime, workHours) {
  let remaining = Number(workHours) || 0
  const t = parseDateTime(startTime)
  if (!Number.isFinite(t.getTime()) || remaining <= 0) return startTime
  for (let i = 0; i < 10000 && remaining > 1e-9; i++) {
    const { start: ls, end: le } = lunchWindowMs(t)
    const now = t.getTime()
    if (now >= ls && now < le) {
      t.setTime(le)
      continue
    }
    if (now < ls) {
      const untilLunch = (ls - now) / 3600000
      if (remaining <= untilLunch + 1e-9) {
        t.setTime(now + remaining * 3600000)
        remaining = 0
        break
      }
      remaining -= untilLunch
      t.setTime(le)
      continue
    }
    t.setTime(now + remaining * 3600000)
    remaining = 0
  }
  return formatDateTimeValue(t)
}

/**
 * Overtime defaults (editable afterwards in UI):
 * - workday: start 18:00, end = start + otHours（晚间，无午休）
 * - rest day: start 08:30, end 按净工时推算（自动跳过 12:00–13:30）
 * - duration = 净工时（已扣午休）
 */
export function buildOvertimeDefaults (entry, auth = getWorkbenchAuth(), settings = getScheduleSettings()) {
  const date = entry.date
  const ot = Math.max(0, Number(entry.overtimeHours) || 0)
  const workday = isDiaryWorkday(date, settings)
  const isRest = !workday
  const startHm = isRest ? REST_START_HM : WORKDAY_START_HM
  const startTime = formatDateTime(date, startHm)
  const endTime = isRest
    ? addWorkHours(startTime, ot)
    : addHoursToDateTime(startTime, ot)
  const duration = workDurationHours(startTime, endTime)
  const reason = String(entry.content || entry.title || '').trim()
  const last = getLastDeptHead()
  const copyUsers = pickDefaultCopyUsers('ot')
  return {
    processKey: PROCESS_KEY_OT,
    sqr: auth.nickName || auth.account || '',
    startTime,
    endTime,
    duration,
    reason,
    step1_user: last?.id || '',
    step1_userName: last?.name || '',
    copyUser: formatCopyUserIds(copyUsers),
    copyUserName: formatCopyUserNames(copyUsers),
    copyUsers,
    overtimeHours: ot,
    isRest,
    lunchHours: lunchOverlapHours(startTime, endTime),
    defaultStartHm: startHm
  }
}

function isHourlyLeaveType (leaveType) {
  const t = String(leaveType || '')
  return t === '小时假' || t === '哺乳假'
}

/**
 * Leave defaults aligned with workbench leave-apply page types.
 * leaveType from entry or: &lt;4h → 小时假；else 事假（可改）
 */
export function buildLeaveDefaults (entry, auth = getWorkbenchAuth()) {
  const date = entry.date
  const hours = Math.max(0, Number(entry.leaveHours) || 0)
  // 请假事由优先；没有则像加班一样带日志正文/标题
  const reason = String(
    entry.leaveReason ||
    entry.content ||
    entry.title ||
    '请假'
  ).trim() || '请假'
  const last = pickDefaultDeptHead()
  const copyUsers = pickDefaultCopyUsers('leave')
  const leaveType = String(
    entry.leaveType ||
    (hours > 0 && hours < 4 ? '小时假' : '事假')
  )
  const base = {
    processKey: PROCESS_KEY_LEAVE,
    sqr: auth.nickName || auth.account || '',
    reason: hours ? `请假 ${hours}h\n${reason}` : reason,
    step1_user: last?.id || '',
    step1_userName: last?.name || '',
    copyUser: formatCopyUserIds(copyUsers),
    copyUserName: formatCopyUserNames(copyUsers),
    copyUsers,
    leaveHours: hours,
    leaveType
  }
  if (isHourlyLeaveType(leaveType)) {
    const startTime = formatDateTime(date, REST_START_HM)
    const endTime = addHoursToDateTime(startTime, hours || 1)
    return {
      ...base,
      startTime,
      endTime,
      startNoon: '',
      endNoon: '',
      duration: hours || 1
    }
  }
  if (hours >= 8) {
    return {
      ...base,
      startTime: date,
      endTime: date,
      startNoon: '1',
      endNoon: '2',
      duration: 1
    }
  }
  if (hours >= 4) {
    return {
      ...base,
      startTime: date,
      endTime: date,
      startNoon: '1',
      endNoon: '1',
      duration: 0.5
    }
  }
  // typed as day-leave but short hours → half day
  return {
    ...base,
    startTime: date,
    endTime: date,
    startNoon: '1',
    endNoon: '1',
    duration: 0.5
  }
}

/** Fetch remote users and 全量同步到本地. */
export async function fetchDeptUsers ({ persist = true } = {}) {
  const body = await workbenchRequest({
    url: `${BASE}/blade-user/listAll`,
    method: 'GET'
  }, { silentError: true })
  const list = (Array.isArray(body?.data) ? body.data : []).map(u => ({
    id: String(u.id),
    name: u.realName || u.name || u.account || String(u.id),
    account: u.account || '',
    deptName: u.deptName || ''
  }))
  if (persist) return replaceLocalDeptUsers(list)
  return list
}

/** Fetch leave types from workbench holidays API (请假页同款) and 全量同步. */
export async function fetchLeaveTypes ({ persist = true } = {}) {
  const body = await workbenchRequest({
    url: `${BASE}/powertwo-holidays/holidays/getHolidays`,
    method: 'GET'
  }, { silentError: true })
  const list = Array.isArray(body?.data) ? body.data : []
  if (persist) return replaceLocalLeaveTypes(list)
  return list
}

async function fetchProcessDefId (processKey) {
  const body = await workbenchRequest({
    url: `${BASE}/blade-workflow/process/processList?current=1&size=10&key=${encodeURIComponent(processKey)}`,
    method: 'GET'
  }, { silentError: true })
  const row = body?.data?.records?.[0]
  return row?.id ? String(row.id) : ''
}

async function fetchSendList (size = 50) {
  const body = await workbenchRequest({
    url: `${BASE}/blade-workflow/process/sendList?current=1&size=${size}`,
    method: 'GET'
  }, { silentError: true })
  return Array.isArray(body?.data?.records) ? body.data.records : []
}

export async function fetchProcessDetail (processInsId) {
  if (!processInsId) return null
  const body = await workbenchRequest({
    url: `${BASE}/blade-workflow/process/detail?processInsId=${encodeURIComponent(processInsId)}`,
    method: 'GET'
  }, { silentError: true })
  return body?.data || null
}

function dateFromVariables (vars = {}) {
  const st = String(vars.startTime || '')
  if (!st) return ''
  return st.slice(0, 10)
}

/**
 * Find existing overtime/leave process for a diary date; return processInstanceId + vars.
 */
export async function findExistingApproval (processKey, dateKey) {
  if (!dateKey || !processKey) return null
  const list = await fetchSendList(80)
  const candidates = list.filter(r => r.processDefinitionKey === processKey)
  for (const row of candidates) {
    const pid = row.processInstanceId
    if (!pid) continue
    // quick hint from createTime day (may differ from form startTime)
    let detail
    try {
      detail = await fetchProcessDetail(pid)
    } catch (e) {
      continue
    }
    const vars = detail?.process?.variables || detail?.variables || row.variables || {}
    const d = dateFromVariables(vars)
    if (d === dateKey) {
      return {
        processInstanceId: String(pid),
        processDefinitionKey: processKey,
        processIsFinished: detail?.process?.processIsFinished || row.processIsFinished || '',
        status: detail?.process?.status || row.status || '',
        variables: vars,
        raw: detail || row
      }
    }
  }
  return null
}

export async function findExistingOvertime (dateKey) {
  return findExistingApproval(PROCESS_KEY_OT, dateKey)
}

export async function findExistingLeave (dateKey) {
  return findExistingApproval(PROCESS_KEY_LEAVE, dateKey)
}

/** Prefer list match; else resolve local linked processInstanceId (含撤销后仍留在本地的 id). */
async function resolveExistingApproval (processKey, dateKey, localProcessId) {
  const fromList = await findExistingApproval(processKey, dateKey)
  if (fromList?.processInstanceId) return fromList
  const lid = String(localProcessId || '')
  if (!lid || lid.startsWith('mock-')) return null
  try {
    const detail = await fetchProcessDetail(lid)
    if (!detail) return null
    const proc = detail.process || detail
    const vars = proc.variables || detail.variables || {}
    const d = dateFromVariables(vars)
    if (dateKey && d && d !== dateKey) return null
    return {
      processInstanceId: lid,
      processDefinitionKey: proc.processDefinitionKey || processKey,
      processIsFinished: proc.processIsFinished || '',
      status: proc.status || '',
      variables: vars,
      raw: detail
    }
  } catch (e) {
    return null
  }
}

/**
 * Workbench startProcess body is a flat form clone:
 * { processId, sqr, startTime, endTime, duration, reason, step1_user, ... }
 */
function buildStartPayload (processDefId, form) {
  const durationNum = Number(form.duration)
  const copyUsers = Array.isArray(form.copyUsers)
    ? normalizeCopyUserList(form.copyUsers)
    : []
  const copyUser = form.copyUser != null
    ? String(form.copyUser)
    : formatCopyUserIds(copyUsers)
  const copyUserName = form.copyUserName != null
    ? String(form.copyUserName)
    : formatCopyUserNames(copyUsers)
  const payload = {
    processId: processDefId,
    sqr: form.sqr,
    startTime: form.startTime,
    endTime: form.endTime,
    // 以上传时长为准（净工时），勿用结束−开始墙钟时间覆盖
    duration: Number.isFinite(durationNum) ? Math.round(durationNum * 100) / 100 : form.duration,
    reason: form.reason,
    step1_user: form.step1_user,
    // always send（空字符串=明确不抄送，避免工作台回落到流程默认抄送人）
    copyUser,
    copyUserName
  }
  if (form.leaveType) {
    payload.leaveType = form.leaveType
    if (form.startNoon != null && form.startNoon !== '') {
      payload.startNoon = form.startNoon
    }
    if (form.endNoon != null && form.endNoon !== '') {
      payload.endNoon = form.endNoon
    }
  }
  return payload
}

function extractStartedProcessId (body) {
  const data = body?.data
  if (data == null) return ''
  if (typeof data === 'string' || typeof data === 'number') return String(data)
  return String(
    data.processInstanceId ||
    data.processInsId ||
    data.id ||
    body.processInstanceId ||
    ''
  )
}

/**
 * Start overtime/leave process on workbench.
 * REAL_START_PROCESS=false keeps a local mock for offline debug.
 */
export async function startApprovalProcess ({ processKey, form }) {
  if (form?.step1_user) {
    saveLastDeptHead({ id: form.step1_user, name: form.step1_userName })
  }
  const kind = processKey === PROCESS_KEY_LEAVE ? 'leave' : 'ot'
  if (Array.isArray(form?.copyUsers)) {
    saveLastCopyUsers(kind, form.copyUsers)
  } else if (form && Object.prototype.hasOwnProperty.call(form, 'copyUser')) {
    const ids = String(form.copyUser || '').split(/[,;\s]+/).filter(Boolean)
    const names = String(form.copyUserName || '').split(/[,;，]/).map(s => s.trim())
    saveLastCopyUsers(kind, ids.map((id, i) => ({
      id,
      name: names[i] || id
    })))
  }
  const processDefId = await fetchProcessDefId(processKey)
  if (!processDefId && REAL_START_PROCESS) {
    throw new Error(`未找到流程定义：${processKey}`)
  }
  const payload = buildStartPayload(processDefId || `${processKey}:mock`, form)

  if (!REAL_START_PROCESS) {
    const mockId = `mock-${processKey}-${Date.now()}`
    console.info('[ops-approval mock] startProcess (not sent)', payload)
    return {
      success: true,
      mock: true,
      processInstanceId: mockId,
      processDefinitionId: processDefId,
      payload,
      msg: '已模拟发起（未调用真实 startProcess）'
    }
  }

  const body = await workbenchRequest({
    url: `${BASE}/blade-workflow/process/startProcess`,
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    data: payload
  })
  const pid = extractStartedProcessId(body)
  // 发起成功但未带回 id 时，用日期回查关联
  let processInstanceId = pid
  if (!processInstanceId) {
    try {
      const hit = processKey === PROCESS_KEY_LEAVE
        ? await findExistingLeave(String(form.startTime || '').slice(0, 10))
        : await findExistingOvertime(String(form.startTime || '').slice(0, 10))
      processInstanceId = hit?.processInstanceId || ''
    } catch (e) {}
  }
  return {
    success: true,
    mock: false,
    processInstanceId: String(processInstanceId || ''),
    processDefinitionId: processDefId,
    payload,
    raw: body,
    msg: body?.msg || '已发起审批'
  }
}

/** Human-readable status for confirm dialog. */
export function describeApprovalStatus (existed) {
  if (!existed) return ''
  const fin = String(existed.processIsFinished || '')
  const st = String(existed.status || '')
  if (fin === 'finished' || fin === 'true') return '已办结'
  if (/withdraw|recall|撤销|撤回|terminate|终止|cancel|reject|驳回|deleted|删除/i.test(`${fin} ${st}`)) {
    return '已撤销/终止'
  }
  if (st === 'done' && fin && fin !== 'unfinished') return '已办理'
  if (fin === 'unfinished' || st === 'todo' || st === 'unfinished') return '进行中'
  if (st || fin) return st || fin
  return '进行中'
}

/** active = still running; closed = withdrawn/finished/terminated; missing = none. */
export function approvalLifecycle (existed) {
  if (!existed?.processInstanceId) return 'missing'
  const fin = String(existed.processIsFinished || '').toLowerCase()
  const st = String(existed.status || '').toLowerCase()
  if (fin === 'finished' || fin === 'true') return 'finished'
  if (/withdraw|recall|terminate|cancel|reject|deleted|撤销|撤回|终止|驳回|删除/.test(`${fin} ${st}`)) {
    return 'closed'
  }
  if (fin === 'unfinished' || !fin) return 'active'
  return 'closed'
}

/**
 * Starter withdraw, same payload as the workbench detail page:
 * POST /blade-workflow/process/withdrawTask { taskId, withdrawType: wf_withdraw_end }
 */
export async function withdrawApprovalProcess (processInsId) {
  const pid = String(processInsId || '')
  if (!pid || pid.startsWith('mock-')) {
    throw new Error('没有可撤销的审批')
  }
  const detail = await fetchProcessDetail(pid)
  const proc = detail?.process || detail || {}
  const fin = String(proc.processIsFinished || '')
  if (fin && fin !== 'unfinished') {
    return { alreadyClosed: true, processIsFinished: fin }
  }
  const taskId = proc.taskId
  if (!taskId) {
    throw new Error('撤销失败：工作台没有返回任务 id')
  }
  await workbenchRequest({
    url: `${BASE}/blade-workflow/process/withdrawTask`,
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    data: { taskId, withdrawType: 'wf_withdraw_end' }
  })
  const again = await fetchProcessDetail(pid)
  const nextFin = String(again?.process?.processIsFinished || '')
  if (nextFin === 'unfinished') {
    throw new Error('撤销后流程仍在进行中，请到工作台确认')
  }
  return { success: true, processIsFinished: nextFin || 'withdraw', taskId }
}

/**
 * @param {object} entry
 * @param {object} formOverrides
 * @param {{ force?: boolean }} [opts] force=true 跳过查重，直接重新发起
 */
export async function submitOvertimeApproval (entry, formOverrides = {}, opts = {}) {
  const form = { ...buildOvertimeDefaults(entry), ...formOverrides }
  if (!form.step1_user) {
    throw new Error('请先选择部门负责人')
  }
  if (!opts.force) {
    const existed = await resolveExistingApproval(
      PROCESS_KEY_OT,
      entry.date,
      entry.overtimeProcessId
    )
    if (existed?.processInstanceId) {
      return {
        success: true,
        existed: true,
        mock: false,
        processInstanceId: existed.processInstanceId,
        status: existed.processIsFinished || existed.status || 'linked',
        statusLabel: describeApprovalStatus(existed),
        variables: existed.variables || {},
        msg: `已存在加班审批，已关联 id ${existed.processInstanceId}`
      }
    }
  }
  return startApprovalProcess({ processKey: PROCESS_KEY_OT, form })
}

/**
 * @param {object} entry
 * @param {object} formOverrides
 * @param {{ force?: boolean }} [opts] force=true 跳过查重，直接重新发起
 */
export async function submitLeaveApproval (entry, formOverrides = {}, opts = {}) {
  const form = { ...buildLeaveDefaults(entry), ...formOverrides }
  if (!form.step1_user) {
    throw new Error('请先选择部门负责人')
  }
  if (!opts.force) {
    const existed = await resolveExistingApproval(
      PROCESS_KEY_LEAVE,
      entry.date,
      entry.leaveProcessId
    )
    if (existed?.processInstanceId) {
      return {
        success: true,
        existed: true,
        mock: false,
        processInstanceId: existed.processInstanceId,
        processIsFinished: existed.processIsFinished || '',
        status: existed.processIsFinished || existed.status || 'linked',
        statusLabel: describeApprovalStatus(existed),
        variables: existed.variables || {},
        msg: `已存在请假申请，已关联 id ${existed.processInstanceId}`
      }
    }
  }
  return startApprovalProcess({ processKey: PROCESS_KEY_LEAVE, form })
}

/**
 * After diary save: detect remote OT/leave and return patches for local entry.
 */
export async function reconcileDiaryApprovals (entry) {
  const patch = {}
  if (entry.overtime && Number(entry.overtimeHours) > 0) {
    if (!entry.overtimeProcessId || String(entry.overtimeProcessId).startsWith('mock-')) {
      try {
        const hit = await findExistingOvertime(entry.date)
        if (hit?.processInstanceId) {
          patch.overtimeProcessId = hit.processInstanceId
          patch.overtimeApplyStatus = hit.processIsFinished || hit.status || 'linked'
        }
      } catch (e) {
        console.debug('reconcile overtime failed', e)
      }
    }
  }
  if (entry.leave && Number(entry.leaveHours) > 0) {
    if (!entry.leaveProcessId || String(entry.leaveProcessId).startsWith('mock-')) {
      try {
        const hit = await findExistingLeave(entry.date)
        if (hit?.processInstanceId) {
          patch.leaveProcessId = hit.processInstanceId
          patch.leaveApplyStatus = hit.processIsFinished || hit.status || 'linked'
        }
      } catch (e) {
        console.debug('reconcile leave failed', e)
      }
    }
  }
  return patch
}

export {
  PROCESS_KEY_OT,
  PROCESS_KEY_LEAVE,
  REST_START_HM,
  WORKDAY_START_HM
}
