/**
 * Workbench (Blade) daily / project API client.
 * Auth: Basic + Blade-Auth bearer; 401 → re-login up to 3 times.
 */

import React from 'react'
import Modal from '../common/modal'
import { copy } from '../../common/clipboard'
import { message } from 'antd'
import { getItem, setItem } from '../../common/safe-local-storage'

let errorModalRef = null

const AUTH_LS_KEY = 'ops-workbench-auth'
const BASE = 'http://192.168.0.4:3002/workbench/api'
const BASIC = 'Basic c2FiZXI6c2FiZXJfc2VjcmV0'

const DEFAULT_AUTH = {
  tenantId: '000000',
  username: '17052956051',
  password: 'e10adc3949ba59abbe56e057f20f883e',
  accessToken: 'eyJ0eXAiOiJKV1QiLCJhbGciOiJIUzUxMiJ9.eyJpc3MiOiJpc3N1c2VyIiwiYXVkIjoiYXVkaWVuY2UiLCJ0ZW5hbnRfaWQiOiIwMDAwMDAiLCJyb2xlX25hbWUiOiJnenJ6LGphdmEiLCJwb3N0X2lkIjoiMTYyMjQyODAzNTc2OTA4NTk1MyIsInVzZXJfaWQiOiIxODkxNjUzODU1OTY3ODg3MzYyIiwicm9sZV9pZCI6IjE1NzQyOTI3OTUxNzc0MTQ2NTcsMTYyMjQzOTk0Mzg2NzkwNDAwMSIsInVzZXJfbmFtZSI6IjE3MDUyOTU2MDUxIiwibmlja19uYW1lIjoi5byg5LqR5Zu9IiwiZGV0YWlsIjp7InR5cGUiOiJ3ZWIifSwidG9rZW5fdHlwZSI6ImFjY2Vzc190b2tlbiIsImRlcHRfaWQiOiIxOTcyODU3NTIyNzkxOTI3ODA5IiwiYWNjb3VudCI6IjE3MDUyOTU2MDUxIiwiY2xpZW50X2lkIjoic2FiZXIiLCJleHAiOjE3OTE0NTc5MjgsIm5iZiI6MTc5MTQ1NDMyOH0.vzojD75q5q_GtYpbxc5AN8ch9Sn5qSIunGSDdN3iWP3irNliP8D3upSAFoIjqrMjfrkKC9WHBICy7gUuAYtQCg',
  refreshToken: '',
  userId: '1891653855967887362',
  deptId: '1972857522791927809',
  postId: '1622428035769085953',
  roleId: '1574292795177414657,1622439943867904001',
  nickName: '张云国',
  account: '17052956051'
}

export const DUTY_TYPE_OPTIONS = [
  { value: '4', label: '在岗' },
  { value: '1', label: '请假' },
  { value: '2', label: '调休' },
  { value: '3', label: '出差' }
]

export const WORK_TYPE_OPTIONS = [
  { value: '1', label: '计划内' },
  { value: '2', label: '计划外' }
]

export function dutyTypeLabel (code) {
  return DUTY_TYPE_OPTIONS.find(x => x.value === String(code))?.label || String(code || '')
}

export function workTypeLabel (code) {
  return WORK_TYPE_OPTIONS.find(x => x.value === String(code))?.label || String(code || '')
}

export function getWorkbenchAuth () {
  try {
    const raw = getItem(AUTH_LS_KEY)
    if (raw) {
      return { ...DEFAULT_AUTH, ...JSON.parse(raw) }
    }
  } catch (e) {}
  return { ...DEFAULT_AUTH }
}

export function saveWorkbenchAuth (partial = {}) {
  const next = { ...getWorkbenchAuth(), ...partial }
  try {
    setItem(AUTH_LS_KEY, JSON.stringify(next))
  } catch (e) {}
  return next
}

function formatErrorDetail (detail) {
  if (detail == null) return ''
  if (typeof detail === 'string') return detail
  try {
    return JSON.stringify(detail, null, 2)
  } catch (e) {
    return String(detail)
  }
}

/** Build a full debug dump: url / method / headers / params / body / response. */
export function buildWorkbenchErrorReport (body, options = {}) {
  const req = body?.request || body?.__request || {
    url: options.url,
    method: options.method || 'GET',
    timeout: options.timeout,
    headers: options.headers,
    params: options.params,
    data: options.data
  }
  return {
    summary: {
      msg: body?.msg || body?.message || '请求失败',
      code: body?.code,
      httpStatus: body?.__httpStatus ?? body?.status,
      networkError: !!body?.__networkError,
      timeout: !!body?.__timeout,
      errorCode: body?.errorCode || body?.errno,
      attempt: body?.__attempt
    },
    request: {
      url: req?.url,
      method: req?.method,
      timeout: req?.timeout,
      headers: req?.headers,
      params: req?.params ?? null,
      data: req?.data ?? null
    },
    response: body?.response || {
      status: body?.__httpStatus,
      data: body?.detail != null ? body.detail : (body?.data ?? null)
    },
    raw: body
  }
}

function showCopyableError (title, detail) {
  const text = formatErrorDetail(detail)
  try {
    errorModalRef?.destroy?.()
  } catch (e) {}
  errorModalRef = Modal.info({
    title: title || '请求失败',
    width: 720,
    content: React.createElement(
      'div',
      null,
      React.createElement(
        'pre',
        {
          style: {
            maxHeight: 420,
            overflow: 'auto',
            whiteSpace: 'pre-wrap',
            wordBreak: 'break-all',
            margin: '0 0 12px',
            fontSize: 12
          }
        },
        text
      ),
      React.createElement(
        'button',
        {
          type: 'button',
          className: 'custom-modal-ok-btn',
          onClick: () => {
            if (copy(text)) message.success('已复制报错内容')
          }
        },
        '复制报错'
      )
    )
  })
  return errorModalRef
}

async function rawRequest (options) {
  // Use main-process IPC — Worker postMessage cannot clone functions / some axios opts.
  const run = window.pre?.runGlobalAsync
  if (!run) {
    throw new Error('IPC 不可用，无法请求工作台接口')
  }
  return run('workbenchHttpRequest', {
    timeout: 60000,
    // 默认不重试：失败一次即可，用户打开对应页再手动重试
    retries: 0,
    ...options
  })
}

function isUnauthorized (body) {
  if (!body || typeof body !== 'object') return false
  const status = body.__httpStatus || body.status
  if (status === 401) return true
  if (body.code === 401) return true
  if (body.success === false && /未授权|unauthorized/i.test(String(body.msg || ''))) {
    return true
  }
  return false
}

export async function loginWorkbench () {
  const auth = getWorkbenchAuth()
  const qs = [
    `tenantId=${encodeURIComponent(auth.tenantId || '000000')}`,
    `username=${encodeURIComponent(auth.username)}`,
    `password=${encodeURIComponent(auth.password)}`,
    'grant_type=password',
    'scope=all',
    'type=account'
  ].join('&')
  const url = `${BASE}/blade-auth/oauth/token?${qs}`
  const body = await rawRequest({
    url,
    method: 'POST',
    headers: {
      Authorization: BASIC,
      'Content-Type': 'application/json'
    },
    data: {}
  })
  if (!body || body.error || body.access_token == null) {
    const err = new Error(
      body?.error_description ||
      body?.msg ||
      body?.error ||
      '登录失败'
    )
    err.detail = body
    throw err
  }
  saveWorkbenchAuth({
    accessToken: body.access_token,
    refreshToken: body.refresh_token || '',
    userId: String(body.user_id || auth.userId),
    deptId: String(body.dept_id || auth.deptId),
    postId: String(body.post_id || auth.postId),
    roleId: String(body.role_id || auth.roleId),
    nickName: body.nick_name || auth.nickName,
    account: body.account || auth.account
  })
  return body
}

/**
 * Authenticated request. On 401, re-login and retry (max 3 login attempts).
 */
export async function workbenchRequest (options, { silentError = false } = {}) {
  const loginErrors = []
  let loginTries = 0
  let auth = getWorkbenchAuth()

  if (!auth.accessToken) {
    try {
      loginTries++
      await loginWorkbench()
      auth = getWorkbenchAuth()
    } catch (e) {
      loginErrors.push(String(e.detail ? JSON.stringify(e.detail, null, 2) : (e.message || e)))
      const msg = `已经重试了 ${loginTries} 次登录失败了\n\n${loginErrors.join('\n---\n')}`
      if (!silentError) showCopyableError('登录失败', msg)
      throw new Error(msg)
    }
  }

  while (true) {
    auth = getWorkbenchAuth()
    const reqHeaders = {
      Authorization: BASIC,
      'Blade-Auth': `bearer ${auth.accessToken}`,
      ...(options.headers || {})
    }
    const reqOptions = {
      ...options,
      headers: reqHeaders
    }
    let body
    try {
      body = await rawRequest(reqOptions)
    } catch (e) {
      const report = buildWorkbenchErrorReport({
        msg: e.message || String(e),
        __networkError: true,
        __httpStatus: 0
      }, reqOptions)
      if (!silentError) showCopyableError('网络错误', report)
      const err = new Error(e.message || String(e))
      err.detail = report
      throw err
    }

    if (body && body.error && body.code == null && body.success == null) {
      const report = buildWorkbenchErrorReport({
        msg: body.error?.message || String(body.error),
        __networkError: true,
        __httpStatus: 0,
        rawError: body.error
      }, reqOptions)
      if (!silentError) showCopyableError('网络错误', report)
      const err = new Error(report.summary.msg)
      err.detail = report
      throw err
    }

    if (isUnauthorized(body)) {
      if (loginTries >= 3) {
        const report = buildWorkbenchErrorReport(body, reqOptions)
        const msg = `已经重试了 ${loginTries} 次登录失败了\n\n${loginErrors.concat([formatErrorDetail(report)]).join('\n---\n')}`
        if (!silentError) showCopyableError('登录失败', msg)
        throw new Error(msg)
      }
      try {
        loginTries++
        await loginWorkbench()
      } catch (e) {
        loginErrors.push(String(e.detail ? formatErrorDetail(e.detail) : (e.message || e)))
        if (loginTries >= 3) {
          const msg = `已经重试了 ${loginTries} 次登录失败了\n\n${loginErrors.join('\n---\n')}`
          if (!silentError) showCopyableError('登录失败', msg)
          throw new Error(msg)
        }
      }
      continue
    }

    if (body && typeof body === 'object' && body.success === false) {
      const report = buildWorkbenchErrorReport(body, reqOptions)
      const title = body.__timeout
        ? '连接超时'
        : (body.__networkError ? '网络错误' : '接口报错')
      if (!silentError) {
        showCopyableError(title, report)
      }
      const err = new Error(body.msg || '操作失败')
      err.detail = report
      throw err
    }

    return body
  }
}

export async function fetchProjectList () {
  const body = await workbenchRequest({
    url: `${BASE}/powertwo-project/project/list`,
    method: 'GET'
  })
  const list = Array.isArray(body?.data) ? body.data : []
  return list.map(p => ({
    id: String(p.id),
    name: p.projectName || p.name || String(p.id),
    code: p.projectCode || '',
    status: p.status,
    statusName: p.statusName || '',
    raw: p
  }))
}

export async function fetchDailyLists ({ dates = '', projectId = '', current = 1, size = 20, deptId = '', userId = '' } = {}) {
  const qs = new URLSearchParams({
    dates: dates || '',
    projectId: projectId || '',
    current: String(current),
    size: String(size),
    deptId: deptId || '',
    userId: userId || ''
  })
  const body = await workbenchRequest({
    url: `${BASE}/powertwo-daily/daily/lists?${qs}`,
    method: 'GET'
  })
  return body?.data || { records: [], total: 0 }
}

export function isValidRemoteDailyId (id) {
  if (id == null || id === '' || id === -1 || id === '-1') return false
  const s = String(id).trim()
  // workbench snowflake ids are long; reject local nanoid / placeholders
  return s.length > 8 && /^\d+$/.test(s)
}

/** Pull real snowflake id from lists history structure (parent id is often -1). */
export function extractRemoteDailyId (record) {
  if (!record || typeof record !== 'object') return undefined
  if (isValidRemoteDailyId(record.id)) return String(record.id)
  if (record.ids != null && String(record.ids).trim()) {
    for (const part of String(record.ids).split(/[,;\s]+/)) {
      if (isValidRemoteDailyId(part)) return String(part).trim()
    }
  }
  if (Array.isArray(record.dailyIds)) {
    for (const part of record.dailyIds) {
      if (isValidRemoteDailyId(part)) return String(part)
    }
  }
  for (const child of record.dailyVOList || []) {
    const id = extractRemoteDailyId(child)
    if (id) return id
  }
  return undefined
}

/** Flatten nested dailyVOList records for a date/project. */
export function flattenDailyRecords (pageData) {
  const out = []
  for (const row of pageData?.records || []) {
    if (Array.isArray(row.dailyVOList) && row.dailyVOList.length) {
      for (const c of row.dailyVOList) {
        const id = extractRemoteDailyId(c) || extractRemoteDailyId(row)
        out.push(id && !isValidRemoteDailyId(c.id) ? { ...c, id } : c)
      }
    } else if (row && (row.didYouWorkToday || row.projectId || row.ids)) {
      const id = extractRemoteDailyId(row)
      out.push(id && !isValidRemoteDailyId(row.id) ? { ...row, id } : row)
    }
  }
  return out
}

/**
 * Query workbench history for a local diary entry.
 * @returns {{ exists: boolean, remoteId?: string, sample?: object, records: object[] }}
 */
export async function findExistingDaily (entry) {
  if (!entry?.date) {
    return { exists: false, records: [] }
  }
  const page = await fetchDailyLists({
    dates: entry.date,
    projectId: entry.projectId || '',
    current: 1,
    size: 50
  })
  const records = flattenDailyRecords(page).filter(r => {
    const sameDay = String(r.startDate || r.dates || '').startsWith(entry.date)
    if (!sameDay) return false
    if (!entry.projectId) return true
    return String(r.projectId) === String(entry.projectId)
  })
  const sample = records[0]
  const remoteId = extractRemoteDailyId(sample)
  return {
    exists: records.length > 0,
    remoteId,
    sample,
    records
  }
}

export function buildDailyPayload (entry, auth = getWorkbenchAuth()) {
  const now = new Date()
  const pad = n => String(n).padStart(2, '0')
  const startDate = entry.date || `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
  const startDateTime = `${startDate} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`
  const dutyType = String(entry.dutyType || '4')
  const workType = String(entry.workType || '1')
  const projectId = String(entry.projectId || '')
  const projectName = entry.projectName || ''
  const manHour = Number(entry.manHour)
  const overworkHour = entry.overtime
    ? Number(entry.overtimeHours) || 0
    : 0
  // NOTE: Do NOT send id:-1. The workbench UI uses -1 as a client placeholder,
  // but MyBatis inserts it literally → Duplicate entry '-1' on PRIMARY once one exists.
  // Omit id for create; pass a real snowflake id only when updating.
  // Workbench list only shows status=2 / isDeleted=0.
  // Sending status:-1 / isDeleted:-1 returns success:true but never appears in 日志列表.
  const payload = {
    $type: dutyTypeLabel(dutyType),
    $workType: workTypeLabel(workType),
    startDateTime,
    startDate,
    type: dutyType,
    manHour: Number.isFinite(manHour) && manHour > 0 ? manHour : 8,
    overworkHour,
    projectId,
    workType,
    didYouWorkToday: String(entry.content || ''),
    theTomorrowProject: String(entry.tomorrowPlan || ''),
    remarks: String(entry.remarks || ''),
    $projectId: projectName,
    createUser: String(auth.userId),
    createDept: String(auth.deptId),
    updateUser: String(auth.userId),
    status: 2,
    isDeleted: 0,
    userId: String(auth.userId),
    username: auth.nickName || auth.account,
    workTypeName: workTypeLabel(workType),
    projectName
  }
  const remoteId = isValidRemoteDailyId(entry.remoteDailyId)
    ? entry.remoteDailyId
    : (isValidRemoteDailyId(entry.id) ? entry.id : undefined)
  if (isValidRemoteDailyId(remoteId)) {
    payload.id = remoteId
  }
  return payload
}

export async function submitDaily (entry) {
  const payload = buildDailyPayload(entry)
  // save = INSERT only; existing rows must hit /update or PRIMARY conflicts.
  const path = payload.id
    ? `${BASE}/powertwo-daily/daily/update`
    : `${BASE}/powertwo-daily/daily/save`
  const body = await workbenchRequest({
    url: path,
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    data: payload
  })
  // save often returns success with empty data even when list won't show it —
  // verify create by re-querying the day/project.
  if (!payload.id) {
    const page = await fetchDailyLists({
      dates: payload.startDate,
      projectId: payload.projectId,
      current: 1,
      size: 20
    })
    const hit = flattenDailyRecords(page).find(r =>
      String(r.projectId) === String(payload.projectId) &&
      String(r.startDate || '').startsWith(payload.startDate) &&
      String(r.didYouWorkToday || '').includes(String(payload.didYouWorkToday || '').slice(0, 20))
    ) || flattenDailyRecords(page).find(r =>
      String(r.projectId) === String(payload.projectId) &&
      String(r.startDate || '').startsWith(payload.startDate)
    )
    if (!hit) {
      const err = new Error('接口返回成功，但日志列表未出现该日报（请检查 status/日期/项目）')
      err.detail = { payload, response: body }
      showCopyableError('传输未生效', {
        msg: err.message,
        saveResponse: body,
        payload
      })
      throw err
    }
    body.__created = hit
    body.__remoteDailyId = extractRemoteDailyId(hit)
  } else {
    body.__remoteDailyId = String(payload.id)
  }
  return body
}

export { showCopyableError }
