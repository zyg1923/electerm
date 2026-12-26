/**
 * Ops diary / work log: calendar, CRUD, range+text search, import/export,
 * overtime markers, date-range events with reminders.
 */

import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  Button,
  Calendar,
  Checkbox,
  Dropdown,
  Input,
  InputNumber,
  Modal,
  Radio,
  Select,
  Space,
  Switch,
  Table,
  Tag,
  Tooltip,
  message
} from 'antd'
import { DownOutlined, QuestionCircleOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import 'dayjs/locale/zh-cn'
import { calendarLocaleSunday, ensureSundayWeekStart } from './ops-week-locale'
import { auto } from 'manate/react'
import { notification } from '../common/notification'
import CustomModal from '../common/modal'
import { copy } from '../../common/clipboard'
import { EnhancedInput, EnhancedTextArea } from './input-tools'
import { OpsDatePicker, OpsOtDateTimePicker, OpsRangePicker } from './ops-date-picker'
import { refsStatic } from '../common/ref'
import {
  enrichDateMeta,
  formatChineseDate,
  formatChineseDateShort,
  formatDateTime,
  getChineseWeekName,
  getLunarLabel,
  getRestInfo,
  getSolarTerm,
  toDateKey
} from './ops-diary-calendar'
import { getDayObservances } from './ops-diary-festivals'

function DiaryResizableTitle (props) {
  const { onResize, width, children, ...rest } = props
  if (!width || !onResize) {
    return <th {...rest}>{children}</th>
  }
  return (
    <th {...rest} style={{ ...(rest.style || {}), position: 'relative', width }}>
      {children}
      <span
        className='ops-diary-col-resize'
        onClick={(e) => e.stopPropagation()}
        onMouseDown={(e) => {
          e.preventDefault()
          e.stopPropagation()
          const startX = e.clientX
          const startW = width
          const move = (ev) => {
            onResize(Math.max(56, startW + ev.clientX - startX))
          }
          const up = () => {
            window.removeEventListener('mousemove', move)
            window.removeEventListener('mouseup', up)
            document.body.classList.remove('ops-diary-col-resizing')
          }
          document.body.classList.add('ops-diary-col-resizing')
          window.addEventListener('mousemove', move)
          window.addEventListener('mouseup', up)
        }}
      />
    </th>
  )
}

function diaryColWidth (widths, key, fallback) {
  return Number(widths?.[key]) > 0 ? Number(widths[key]) : fallback
}

function withDiaryColResize (columns, widths, setWidths) {
  return columns.map((col) => {
    const key = String(col.key || col.dataIndex || col.title || 'col')
    const width = diaryColWidth(widths, key, col.width || 120)
    return {
      ...col,
      key,
      width,
      onHeaderCell: () => ({
        width,
        onResize: (next) => setWidths(prev => ({ ...prev, [key]: next }))
      })
    }
  })
}

function diaryTableScrollX (columns, extra = 0) {
  return columns.reduce((n, col) => n + (Number(col.width) || 120), extra)
}

function renderDiaryDateCell (date) {
  const week = String(getChineseWeekName(date) || '').replace('星期', '周')
  const lunar = getLunarLabel(date)
  return (
    <div className='ops-diary-date-cell'>
      <div>{date}{week ? ` ${week}` : ''}</div>
      {lunar && lunar !== '-' ? <div className='ops-diary-date-lunar'>{lunar}</div> : null}
    </div>
  )
}
import {
  createTimedRemind,
  disableTimedRemind,
  formatRemindAt,
  listTimedReminds,
  parseRemindAt,
  removeTimedRemind,
  saveTimedRemind
} from './ops-diary-timed-remind'
import {
  OPS_DEFAULT_PAGE_SIZE,
  OPS_PAGE_SIZE_OPTIONS,
  opsTablePagination
} from './ops-pagination'
import {
  SCHEDULE_MODES,
  PERIOD_TYPES,
  entryIsUnapprovedOt,
  getBigSmallWeekKind,
  getScheduleRestInfo,
  getScheduleSettings,
  isDiaryWorkday,
  saveScheduleSettings,
  scheduleModeLabel
} from './ops-diary-schedule'

function opsSimplePagination (pageSize = OPS_DEFAULT_PAGE_SIZE) {
  return {
    pageSize,
    showSizeChanger: true,
    pageSizeOptions: OPS_PAGE_SIZE_OPTIONS,
    showQuickJumper: true,
    showTotal: (t) => `共 ${t} 条`
  }
}
import {
  applyDiaryImport,
  clampDiaryHours,
  createDiaryEntry,
  createDiaryEvent,
  entriesForDate,
  filterDiaryEntries,
  filterDiaryEvents,
  getPrevDayBusinessTrip,
  hasDiaryUploadableContent,
  listDiaryEntries,
  listDiaryEvents,
  migrateDiaryEntriesIfNeeded,
  removeDiaryEntry,
  removeDiaryEvent,
  saveDiaryEntry,
  saveDiaryEvent,
  upcomingEventsWithinDays,
  withMeta
} from './ops-diary'
import { syncDiaryEntryToWorkbench } from './ops-diary-sync'
import {
  LUNCH_END_HM,
  LUNCH_HOURS,
  LUNCH_START_HM,
  REAL_START_PROCESS,
  buildLeaveDefaults,
  buildOvertimeDefaults,
  fetchDeptUsers,
  fetchLeaveTypes,
  getLastDeptHead,
  getLeaveTypeOptions,
  listLocalDeptUsers,
  pickDefaultCopyUsers,
  pickDefaultDeptHead,
  describeApprovalStatus,
  approvalLifecycle,
  withdrawApprovalProcess,
  saveLastCopyUsers,
  saveLastDeptHead,
  submitLeaveApproval,
  submitOvertimeApproval,
  workDurationHours,
  addWorkHours,
  addHoursToDateTime,
  lunchOverlapHours
} from './ops-workbench-approval'
import {
  buildImportPlan,
  buildDiaryImportTsv,
  downloadBlob,
  exportDiaryBlob,
  exportDiaryImportBlob,
  exportDiaryTemplate,
  getDiaryImportFields,
  parseDiaryFile
} from './ops-diary-io'
import {
  diaryBrief,
  diaryFullText,
  formatRangeLabel,
  listDiaryInRange,
  listMonthAttendance,
  mondayOf,
  sumHours,
  weekRange
} from './ops-diary-report'
import {
  formatCheckinTime,
  formatNextCheckinLabel,
  formatNextCheckinShort,
  formatRemindDateTime,
  getCheckinSettings,
  getNextCheckinAt,
  getPastDueHint,
  saveCheckinSettings
} from './ops-diary-checkin'
import {
  DUTY_TYPE_OPTIONS,
  WORK_TYPE_OPTIONS,
  dutyTypeLabel,
  workTypeLabel,
  fetchProjectList,
  findExistingDaily,
  isValidRemoteDailyId
} from './ops-workbench-api'
import {
  listDiaryProjects,
  mergeRemoteProjects,
  pickDefaultProject,
  replaceRemoteProjects,
  removeDiaryProject,
  setLastProjectId,
  upsertDiaryProject
} from './ops-diary-projects'
import { getItemJSON, setItemJSON } from '../../common/safe-local-storage'

ensureSundayWeekStart()
dayjs.locale('zh-cn')

const EVENT_REMIND_KEY = 'ops-diary-event-remind'
/** 加班时长 ↔ 审批起止/时长 是否自动联动（持久化） */
const OT_AUTO_ADJUST_KEY = 'ops-diary-ot-auto-adjust'
const EVENT_MUTE_MS = 24 * 60 * 60 * 1000

const CHECKIN_HOUR_OPTIONS = Array.from({ length: 24 }, (_, i) => ({
  value: i,
  label: `${String(i).padStart(2, '0')} 时`
}))
const CHECKIN_MINUTE_OPTIONS = Array.from({ length: 60 }, (_, i) => ({
  value: i,
  label: `${String(i).padStart(2, '0')} 分`
}))

function popupToBody () {
  return document.body
}

const CHECKIN_DROPDOWN_STYLE = { zIndex: 11000 }

function previewCheckinRemind () {
  const host = refsStatic.get('ops-checkin-host')
  if (host?.preview) {
    host.preview()
    return
  }
  import('./ops-diary-checkin-host.jsx').then(mod => {
    mod.showCheckinRemindNotification?.(true)
  })
}

function RestTag ({ dateKey, schedule }) {
  const info = schedule
    ? getScheduleRestInfo(dateKey, schedule)
    : getRestInfo(dateKey)
  if (info.kind === 'holiday') return <Tag color='red'>休</Tag>
  if (info.kind === 'weekend') return <Tag color='orange'>休</Tag>
  if (info.kind === 'makeup') return <Tag color='blue'>班</Tag>
  return <Tag>班</Tag>
}

function DiaryPanelInner () {
  const all = listDiaryEntries()
  const allEvents = listDiaryEvents()
  const [selectedDate, setSelectedDate] = useState(() => toDateKey(new Date()))
  // 面板翻月/年只改视图，不改「当日日志」选中日
  const [panelDate, setPanelDate] = useState(() => dayjs())
  const [range, setRange] = useState(null)
  const [keyword, setKeyword] = useState('')
  const [editing, setEditing] = useState(null)
  const [importPlan, setImportPlan] = useState(null)
  const [editingEvent, setEditingEvent] = useState(null)
  const [eventKeyword, setEventKeyword] = useState('')
  const [eventRange, setEventRange] = useState(null)
  const [checkinSettings, setCheckinSettings] = useState(() => getCheckinSettings())
  const [checkinSettingOpen, setCheckinSettingOpen] = useState(false)
  const [projects, setProjects] = useState(() => listDiaryProjects())
  const [projectsLoading, setProjectsLoading] = useState(false)
  const [projectModalOpen, setProjectModalOpen] = useState(false)
  const [reportOpen, setReportOpen] = useState(false)
  const [reportMonth, setReportMonth] = useState(() => dayjs())
  const [reportRange, setReportRange] = useState(() => [dayjs().startOf('month'), dayjs().endOf('month')])
  const [reportFull, setReportFull] = useState(null)
  const [exportOpen, setExportOpen] = useState(false)
  const [exportSelectedIds, setExportSelectedIds] = useState([])
  /** week: Monday–Sunday around exportAnchor; custom: exportCustom range */
  const [exportMode, setExportMode] = useState('week')
  const [exportAnchor, setExportAnchor] = useState(() => dayjs())
  const [exportCustom, setExportCustom] = useState(null)
  const [reportColWidths, setReportColWidths] = useState({})
  const [exportColWidths, setExportColWidths] = useState({})
  const [editingProject, setEditingProject] = useState(null)
  const [transferringId, setTransferringId] = useState(null)
  const [deptUsers, setDeptUsers] = useState(() => listLocalDeptUsers())
  const [deptUsersLoading, setDeptUsersLoading] = useState(false)
  const [leaveTypes, setLeaveTypes] = useState(() => getLeaveTypeOptions())
  const [approvalLoading, setApprovalLoading] = useState('')
  const [deptHeadId, setDeptHeadId] = useState(() => pickDefaultDeptHead()?.id || '')
  /** 抄送人：加班 / 请假分开记忆；首次用内置默认，上次为空则保持空 */
  const [otCopyUserIds, setOtCopyUserIds] = useState(() =>
    pickDefaultCopyUsers('ot').map(u => u.id)
  )
  const [leaveCopyUserIds, setLeaveCopyUserIds] = useState(() =>
    pickDefaultCopyUsers('leave').map(u => u.id)
  )
  /** Editable overtime approval draft (defaults filled, user can change) */
  const [otForm, setOtForm] = useState(null)
  const otFormDirtyRef = useRef(false)
  const otFormRef = useRef(null)
  otFormRef.current = otForm
  /** 自动调整：加班小时 ↔ 起止/审批时长联动；关掉后互不影响 */
  const [otAutoAdjust, setOtAutoAdjust] = useState(() => {
    const v = getItemJSON(OT_AUTO_ADJUST_KEY, true)
    return v !== false
  })
  const otAutoAdjustRef = useRef(otAutoAdjust)
  otAutoAdjustRef.current = otAutoAdjust
  /**
   * 改起止后，InputNumber（时长/加班小时/工时）会回放旧值。
   * 用「待吞掉的回声值」一次性忽略，不靠短窗口赌时机。
   */
  const otEchoIgnoreRef = useRef({
    hours: null,
    duration: null,
    manHour: null,
    until: 0
  })
  const projectsLoadedRef = useRef(false)
  const projectsSyncingRef = useRef(false)
  const timedReminds = Array.isArray(window.store?.opsDiaryTimedReminds)
    ? window.store.opsDiaryTimedReminds
    : listTimedReminds()
  const [timedRemindOpen, setTimedRemindOpen] = useState(false)
  const [editingTimedRemind, setEditingTimedRemind] = useState(null)
  const [scheduleSettings, setScheduleSettings] = useState(() => getScheduleSettings())
  const [scheduleOpen, setScheduleOpen] = useState(false)
  const [tablePage, setTablePage] = useState(1)
  const [tablePageSize, setTablePageSize] = useState(OPS_DEFAULT_PAGE_SIZE)
  const [eventPage, setEventPage] = useState(1)
  const [eventPageSize, setEventPageSize] = useState(OPS_DEFAULT_PAGE_SIZE)
  const [calWidth, setCalWidth] = useState(() => {
    const w = Number(window.store?.opsUiState?.opsCenterLayout?.diaryCalWidth)
    return Number.isFinite(w) && w >= 280 ? w : 420
  })
  const fileRef = useRef(null)
  const calResizeRef = useRef(null)
  const calWidthRef = useRef(calWidth)
  calWidthRef.current = calWidth

  useEffect(() => {
    const onMove = (ev) => {
      const drag = calResizeRef.current
      if (!drag) return
      const next = Math.max(280, Math.min(720, drag.startW + (ev.clientX - drag.x)))
      setCalWidth(next)
    }
    const onUp = () => {
      if (!calResizeRef.current) return
      calResizeRef.current = null
      window.store?.setOpsCenterLayout?.({
        diaryCalWidth: Math.round(calWidthRef.current)
      })
    }
    document.addEventListener('mousemove', onMove)
    document.addEventListener('mouseup', onUp)
    return () => {
      document.removeEventListener('mousemove', onMove)
      document.removeEventListener('mouseup', onUp)
    }
  }, [])

  // 进入页面 / 定时刷新，保证能看到「下次提醒」具体时间
  useEffect(() => {
    const sync = () => setCheckinSettings(getCheckinSettings())
    sync()
    const t = setInterval(sync, 30000)
    return () => clearInterval(t)
  }, [])

  const meta = useMemo(() => enrichDateMeta(selectedDate), [selectedDate])
  const dayEntries = useMemo(() => entriesForDate(selectedDate), [all, selectedDate])

  const filtered = useMemo(() => {
    const from = range?.[0] ? range[0].format('YYYY-MM-DD') : ''
    const to = range?.[1] ? range[1].format('YYYY-MM-DD') : ''
    return filterDiaryEntries(all, { from, to, keyword }).map(withMeta)
  }, [all, range, keyword])

  useEffect(() => {
    setTablePage(1)
  }, [range, keyword, filtered.length])

  const countByDate = useMemo(() => {
    const m = new Map()
    for (const e of all) {
      m.set(e.date, (m.get(e.date) || 0) + 1)
    }
    return m
  }, [all])

  const entriesByDate = useMemo(() => {
    const m = new Map()
    for (const e of all) {
      if (!m.has(e.date)) m.set(e.date, [])
      m.get(e.date).push(e)
    }
    return m
  }, [all])

  const otByDate = useMemo(() => {
    const m = new Map()
    for (const e of all) {
      if (e.overtime) {
        const prev = m.get(e.date)
        m.set(e.date, {
          overtime: true,
          hours: (prev?.hours || 0) + (Number(e.overtimeHours) || 0)
        })
      }
    }
    return m
  }, [all])

  const leaveByDate = useMemo(() => {
    const m = new Map()
    for (const e of all) {
      if (e.leave) {
        const prev = m.get(e.date)
        m.set(e.date, {
          leave: true,
          hours: (prev?.hours || 0) + (Number(e.leaveHours) || 0)
        })
      }
    }
    return m
  }, [all])

  const compByDate = useMemo(() => {
    const m = new Map()
    for (const e of all) {
      if (e.compLeave) {
        const prev = m.get(e.date)
        m.set(e.date, {
          compLeave: true,
          hours: (prev?.hours || 0) + (Number(e.compLeaveHours) || 0)
        })
      }
    }
    return m
  }, [all])

  const tripByDate = useMemo(() => {
    const m = new Map()
    for (const e of all) {
      if (!e.businessTrip) continue
      const prev = m.get(e.date)
      const rest = !!getScheduleRestInfo(e.date, scheduleSettings).isRest
      // 免审：不加班，或工作日加班；休息日真实加班则不免审
      const exempt = !e.overtime || !rest
      m.set(e.date, {
        trip: true,
        exempt: prev ? (prev.exempt || exempt) : exempt,
        needOtApprove: prev
          ? (prev.needOtApprove || (!!e.overtime && rest))
          : (!!e.overtime && rest)
      })
    }
    return m
  }, [all, scheduleSettings])

  const eventList = useMemo(() => {
    const from = eventRange?.[0] ? eventRange[0].format('YYYY-MM-DD') : ''
    const to = eventRange?.[1] ? eventRange[1].format('YYYY-MM-DD') : ''
    return filterDiaryEvents(allEvents, { from, to, keyword: eventKeyword })
  }, [allEvents, eventRange, eventKeyword])

  useEffect(() => {
    setEventPage(1)
  }, [eventRange, eventKeyword, eventList.length])

  // 进入运维日志中心后，最近 7 天内的事件右下角弹窗提醒
  useEffect(() => {
    const due = upcomingEventsWithinDays(7)
    if (!due.length) return
    notification.warning({
      title: `近期事件提醒（${due.length}）`,
      duration: 0,
      placement: 'bottom-right',
      key: EVENT_REMIND_KEY,
      description: (
        <div className='ops-diary-event-remind-list'>
          {due.map(ev => (
            <div key={ev.id} className='ops-diary-event-remind-item'>
              <div className='ops-diary-event-remind-title'>
                {ev.title || '（无标题）'}
                <span className='ops-diary-event-remind-date'>
                  {formatChineseDateShort(ev.startDate)}
                  {ev.endDate && ev.endDate !== ev.startDate ? ` ~ ${formatChineseDateShort(ev.endDate)}` : ''}
                </span>
              </div>
              {ev.content ? <div className='ops-diary-event-remind-body'>{ev.content}</div> : null}
              <Space size='small' className='mg1t'>
                <Button
                  size='small'
                  type='primary'
                  onClick={() => {
                    jumpToDate(ev.startDate)
                    notification.destroy(EVENT_REMIND_KEY)
                  }}
                >
                  查看
                </Button>
                <Button
                  size='small'
                  onClick={() => {
                    saveDiaryEvent({ ...ev, mutedUntil: Date.now() + EVENT_MUTE_MS })
                    message.success(`「${ev.title || '事件'}」已暂时不提醒（24 小时）`)
                  }}
                >
                  暂时不提醒
                </Button>
                <Button
                  size='small'
                  onClick={() => {
                    saveDiaryEvent({ ...ev, remind: false })
                    message.success(`「${ev.title || '事件'}」已关闭提醒`)
                  }}
                >
                  不再提醒
                </Button>
              </Space>
            </div>
          ))}
        </div>
      )
    })
    return () => notification.destroy(EVENT_REMIND_KEY)
  }, [])

  // 旧数据补齐：调休字段 / 请假时长 / 休息日加班标记
  useEffect(() => {
    const r = migrateDiaryEntriesIfNeeded()
    if (r?.changed > 0) {
      message.info(`已刷新 ${r.changed} 条旧日志（调休/请假/加班标记）`, 3)
    }
  }, [])

  function applyDutyType (row, dutyType) {
    const t = String(dutyType || '4')
    return {
      ...row,
      dutyType: t,
      leave: t === '1',
      leaveHours: t === '1'
        ? (clampDiaryHours(row.leaveHours, 0) || 8)
        : 0,
      leaveType: t === '1'
        ? (row.leaveType || '事假')
        : (row.leaveType || ''),
      compLeave: t === '2',
      compLeaveHours: t === '2'
        ? (clampDiaryHours(row.compLeaveHours, 0) || 4)
        : 0,
      businessTrip: t === '3'
    }
  }

  /**
   * 出差加班审批规则：
   * - 出差 + 工作日加班 → 免审
   * - 出差 + 休息日/法定 且不加班（路上）→ 免审，只同步日志
   * - 出差 + 休息日/法定 + 真实加班 → 要审
   * - 非出差加班 → 要审（原逻辑）
   */
  function isTripRestDay (row) {
    if (!row?.date) return false
    return !!getScheduleRestInfo(row.date, scheduleSettings).isRest
  }

  /** 出差但不加班（如周六只赶路）→ 只同步日志 */
  function isTripSyncOnly (row) {
    return !!(row && row.businessTrip && !row.overtime)
  }

  /** 是否需要发起加班审批 */
  function needsOvertimeApproval (row) {
    if (!row?.overtime || !(Number(row.overtimeHours) > 0)) return false
    if (row.businessTrip) {
      // 出差：仅休息日（含法定）真实加班才要审
      return isTripRestDay(row)
    }
    return true
  }

  /** 需要加班审批但尚未发起（无真实 processId） */
  function isUnapprovedOt (row) {
    return entryIsUnapprovedOt(row, scheduleSettings)
  }

  /** 请假已填但尚未发起审批（无真实 processId） */
  function isUnapprovedLeave (row) {
    if (!row?.leave || !(Number(row.leaveHours) > 0)) return false
    const pid = String(row.leaveProcessId || '')
    return !pid || pid.startsWith('mock-')
  }

  /** 出差场景下的免审（路上不加班，或工作日加班） */
  function isTripOtExempt (row) {
    return !!(row && row.businessTrip && !needsOvertimeApproval(row))
  }

  function tripExemptTip (row) {
    if (!row?.businessTrip) return ''
    if (isTripSyncOnly(row)) {
      return '休息日出差且未加班（如只赶路）：只同步日志，免加班审批'
    }
    if (row.overtime && !isTripRestDay(row)) {
      return '工作日出差加班：免加班审批，同步日志即可'
    }
    if (row.overtime && isTripRestDay(row)) {
      return '休息日/法定假日出差且真实加班：需要发起加班审批'
    }
    return '出差'
  }

  /** 去掉历史自动写入的出差备注标记（备注留给用户手填） */
  function stripAutoTripRemark (remarks) {
    return String(remarks || '')
      .replace(/\n?【出差·免加班审批·仅同步日志】/g, '')
      .replace(/【出差·免加班审批·仅同步日志】\n?/g, '')
      .trim()
  }

  function applyBusinessTrip (row, businessTrip) {
    const on = !!businessTrip
    if (on) {
      let next = applyDutyType(row, '3')
      const rest = getScheduleRestInfo(row.date, scheduleSettings).isRest
      // 休息日出差：默认不算加班（可再手动打开）；未关联审批时清掉加班
      if (rest && !row.overtimeProcessId) {
        next = {
          ...next,
          overtime: false,
          overtimeHours: 0
        }
      }
      // 备注不自动写入；顺手清掉历史自动标记
      next.remarks = stripAutoTripRemark(next.remarks)
      return next
    }
    const t = String(row.dutyType || '4')
    // 关掉出差：若当前类型是出差则回到在岗，其它类型保持
    return {
      ...row,
      businessTrip: false,
      dutyType: t === '3' ? '4' : t
    }
  }

  /**
   * 工时 → 加班：工作日超出 8h；休息日整段工时记加班。
   * 尊重「是否加班=否」（出差休息日只同步日志时不会被强制打开）。
   */
  function applyManHourToOvertime (row, manHour) {
    const hours = clampDiaryHours(manHour, 8)
    const rest = getScheduleRestInfo(row.date, scheduleSettings).isRest
    const next = { ...row, manHour: hours }
    if (!row.overtime) {
      next.overtime = false
      next.overtimeHours = 0
      return next
    }
    if (rest) {
      next.overtime = true
      next.overtimeHours = hours > 0
        ? hours
        : (clampDiaryHours(row.overtimeHours, 0) || 8)
      return next
    }
    if (hours > 8) {
      next.overtimeHours = Math.round((hours - 8) * 100) / 100
    } else if (!(Number(row.overtimeHours) > 0)) {
      // 工作日已勾加班但尚未填时长：至少 1h，保证审批时间框能出来
      next.overtimeHours = 1
    }
    return next
  }

  /** 打开加班时的默认时长：休息日≈工时；工作日优先工时超出 8h，否则 1h（晚间加班） */
  function resolveDefaultOvertimeHours (entry) {
    const cur = clampDiaryHours(entry?.overtimeHours, 0)
    if (cur > 0) return cur
    const rest = getScheduleRestInfo(entry?.date, scheduleSettings).isRest
    if (rest) return clampDiaryHours(entry?.manHour, 0) || 8
    const excess = Math.max(
      0,
      Math.round((clampDiaryHours(entry?.manHour, 8) - 8) * 100) / 100
    )
    return excess > 0 ? excess : 1
  }

  function refreshCopyUserDefaults (list) {
    setOtCopyUserIds(pickDefaultCopyUsers('ot', list).map(u => u.id))
    setLeaveCopyUserIds(pickDefaultCopyUsers('leave', list).map(u => u.id))
  }

  function resolveCopyUsersFromIds (ids, list = deptUsers) {
    const arr = Array.isArray(list) ? list : []
    const fallback = [
      ...pickDefaultCopyUsers('ot', arr),
      ...pickDefaultCopyUsers('leave', arr)
    ]
    const out = []
    const seen = new Set()
    for (const raw of ids || []) {
      const id = String(raw || '').trim()
      if (!id || seen.has(id)) continue
      seen.add(id)
      const hit = arr.find(u => String(u.id) === id) ||
        fallback.find(u => String(u.id) === id)
      out.push({
        id,
        name: hit?.name || id
      })
    }
    return out
  }

  async function syncDeptUsersFromRemote ({ quiet = false } = {}) {
    setDeptUsersLoading(true)
    try {
      const list = await fetchDeptUsers({ persist: true })
      setDeptUsers(list)
      const head = pickDefaultDeptHead(list)
      if (head?.id) setDeptHeadId(head.id)
      refreshCopyUserDefaults(list)
      if (!quiet) message.success(`已全量同步 ${list.length} 名负责人/人员`)
      return list
    } catch (e) {
      message.warning(e.message || '同步部门人员失败')
      return listLocalDeptUsers()
    } finally {
      setDeptUsersLoading(false)
    }
  }

  async function ensureDeptUsers () {
    const local = listLocalDeptUsers()
    if (local.length) {
      setDeptUsers(local)
      if (!deptHeadId) {
        const head = pickDefaultDeptHead(local)
        if (head?.id) setDeptHeadId(head.id)
      }
      return local
    }
    return syncDeptUsersFromRemote({ quiet: true })
  }

  function deptUserSelectOptions (extraIds = []) {
    const map = new Map()
    for (const u of deptUsers) {
      map.set(String(u.id), {
        value: String(u.id),
        label: u.deptName ? `${u.name}（${u.deptName}）` : u.name
      })
    }
    // 默认抄送人 id 可能尚未出现在本地名单，补上姓名标签
    for (const kind of ['ot', 'leave']) {
      for (const u of pickDefaultCopyUsers(kind, deptUsers)) {
        if (!map.has(String(u.id))) {
          map.set(String(u.id), { value: String(u.id), label: u.name || u.id })
        }
      }
    }
    for (const id of extraIds || []) {
      const sid = String(id || '')
      if (sid && !map.has(sid)) {
        map.set(sid, { value: sid, label: sid })
      }
    }
    return [...map.values()]
  }

  async function syncLeaveTypesFromRemote ({ quiet = false } = {}) {
    try {
      const list = await fetchLeaveTypes({ persist: true })
      setLeaveTypes(getLeaveTypeOptions())
      if (!quiet) message.success(`已同步 ${list.length} 种请假类型`)
      return list
    } catch (e) {
      setLeaveTypes(getLeaveTypeOptions())
      return getLeaveTypeOptions()
    }
  }

  function syncOtFormFromEntry (entry, { force = false } = {}) {
    // 只要勾了加班就出审批时间框（工作日小时可能仍为 0，用默认时长撑起起止）
    if (!entry?.overtime) {
      setOtForm(null)
      otFormRef.current = null
      otFormDirtyRef.current = false
      return
    }
    // 用户已改过审批时间：绝不能用默认 08:30–18:00 盖回去（用 ref，避免闭包里 otForm 仍是 null）
    if (!force && otFormDirtyRef.current && otFormRef.current) return
    const hours = resolveDefaultOvertimeHours(entry)
    const d = buildOvertimeDefaults(
      { ...entry, overtimeHours: hours },
      undefined,
      scheduleSettings
    )
    const next = {
      startTime: d.startTime,
      endTime: d.endTime,
      duration: d.duration,
      reason: d.reason,
      isRest: d.isRest,
      lunchHours: d.lunchHours
    }
    otFormRef.current = next
    setOtForm(next)
    if (force) otFormDirtyRef.current = false
  }

  /** 登记「即将回放的旧值」，时长/工时框 onChange 撞上就吞掉 */
  function armOtNumberEchoSkip ({ hours, duration, manHour } = {}) {
    const cur = otEchoIgnoreRef.current
    otEchoIgnoreRef.current = {
      hours: hours != null ? hours : cur.hours,
      duration: duration != null ? duration : cur.duration,
      manHour: manHour != null ? manHour : cur.manHour,
      until: Date.now() + 1200
    }
  }

  function consumeOtEcho (kind, value) {
    const g = otEchoIgnoreRef.current
    if (!g || Date.now() > g.until) {
      if (g && Date.now() > g.until) {
        otEchoIgnoreRef.current = { hours: null, duration: null, manHour: null, until: 0 }
      }
      return false
    }
    if (value == null || value === '') return true
    const target = g[kind]
    // 只吞登记过的旧值（可多次）；用户改成别的数放行
    if (target != null && Math.abs(Number(target) - Number(value)) < 0.001) return true
    return false
  }

  /**
   * 改加班小时 / 审批时长：末次为准。
   * 自动调整开启时：同步起止与另一侧时长；关闭时只改对应字段。
   */
  function applyLinkedOtHours (hours, {
    startTime: startOverride,
    markDirty = true,
    entry,
    source = 'hours' // 'hours' | 'duration'
  } = {}) {
    const src = entry || editing
    if (!src) return
    // InputNumber 输入中会短暂给 null，忽略以免把表单拆掉/冲回 8
    if (hours == null || hours === '') return
    const echoKind = source === 'duration' ? 'duration' : 'hours'
    if (consumeOtEcho(echoKind, hours)) return
    const h = clampDiaryHours(hours, 0)
    const curDur = Number(otFormRef.current?.duration)
    const curHours = clampDiaryHours(src.overtimeHours, 0)
    // 与当前一致 → 回声，绝不重算起止
    if (source === 'duration' && Number.isFinite(curDur) && Math.abs(curDur - h) < 0.001) return
    if (source === 'hours' && Math.abs(curHours - h) < 0.001) return
    const rest = getScheduleRestInfo(src.date, scheduleSettings).isRest
    const auto = otAutoAdjustRef.current !== false

    if (!auto) {
      if (source === 'duration') {
        if (markDirty) otFormDirtyRef.current = true
        setOtForm(prev => {
          const next = prev
            ? { ...prev, duration: h }
            : { duration: h, startTime: '', endTime: '', reason: '', isRest: rest, lunchHours: 0 }
          otFormRef.current = next
          return next
        })
        return
      }
      setEditing({
        ...src,
        overtime: true,
        overtimeHours: h
      })
      return
    }

    const nextEditing = {
      ...src,
      overtime: true,
      overtimeHours: h,
      ...(rest ? { manHour: h > 0 ? h : (src.manHour || 0) } : {})
    }
    armOtNumberEchoSkip({
      hours: curHours,
      duration: Number.isFinite(curDur) ? curDur : null,
      manHour: clampDiaryHours(src.manHour, 0)
    })
    setEditing(nextEditing)
    const base = otFormRef.current || buildOvertimeDefaults(nextEditing, undefined, scheduleSettings)
    const startTime = startOverride || base.startTime
    const endTime = rest
      ? addWorkHours(startTime, h)
      : addHoursToDateTime(startTime, h)
    if (markDirty) otFormDirtyRef.current = true
    const nextForm = {
      ...base,
      startTime,
      endTime,
      duration: h,
      isRest: rest,
      lunchHours: lunchOverlapHours(startTime, endTime)
    }
    otFormRef.current = nextForm
    setOtForm(nextForm)
  }

  /** 改开始/结束：末次为准；自动调整开启时回写加班时长 */
  function applyLinkedOtRange (patch) {
    if (!editing) return
    const prev = otFormRef.current || otForm
    if (!prev) return
    const rest = getScheduleRestInfo(editing.date, scheduleSettings).isRest
    const auto = otAutoAdjustRef.current !== false
    const next = { ...prev, ...patch }
    const onlyStart = Object.prototype.hasOwnProperty.call(patch, 'startTime') &&
      !Object.prototype.hasOwnProperty.call(patch, 'endTime')
    const onlyEnd = Object.prototype.hasOwnProperty.call(patch, 'endTime') &&
      !Object.prototype.hasOwnProperty.call(patch, 'startTime')

    // 先登记旧时长/工时，再改 state——后面 InputNumber 回放旧值会被吞掉
    armOtNumberEchoSkip({
      hours: clampDiaryHours(editing.overtimeHours, 0),
      duration: Number(prev.duration) || 0,
      manHour: clampDiaryHours(editing.manHour, 0)
    })

    if (!auto) {
      otFormDirtyRef.current = true
      if (next.startTime && next.endTime) {
        next.duration = workDurationHours(next.startTime, next.endTime)
        next.lunchHours = lunchOverlapHours(next.startTime, next.endTime)
      }
      otFormRef.current = next
      setOtForm(next)
      return
    }

    // 只改开始或只改结束：都固定另一端，按时段重算时长
    // （改开始若保时长重算结束，用户会感觉「开始变了结果不变」）
    if ((onlyStart || onlyEnd || (next.startTime && next.endTime)) &&
        next.startTime && next.endTime) {
      next.duration = workDurationHours(next.startTime, next.endTime)
    }
    next.lunchHours = lunchOverlapHours(next.startTime, next.endTime)
    otFormDirtyRef.current = true
    otFormRef.current = next
    setOtForm(next)
    setEditing(ed => ({
      ...(ed || editing),
      overtime: true,
      overtimeHours: next.duration,
      // 休息日工时与加班时长对齐；回声由 armOtNumberEchoSkip 吞掉
      ...(rest ? { manHour: next.duration > 0 ? next.duration : (ed || editing).manHour } : {})
    }))
  }

  function commitOtEndTime (d) {
    if (!d) return
    applyLinkedOtRange({ endTime: d.format('YYYY-MM-DD HH:mm') })
  }

  function commitOtStartTime (d) {
    if (!d) return
    applyLinkedOtRange({ startTime: d.format('YYYY-MM-DD HH:mm') })
  }

  function setOtAutoAdjustPersist (checked) {
    const on = !!checked
    setOtAutoAdjust(on)
    otAutoAdjustRef.current = on
    setItemJSON(OT_AUTO_ADJUST_KEY, on)
  }

  function applyApprovalResult (entry, r, kind) {
    const patch = kind === 'ot'
      ? {
          overtimeProcessId: r.processInstanceId || entry.overtimeProcessId,
          overtimeApplyStatus: r.existed
            ? (r.status || 'linked')
            : (r.mock ? 'mock' : 'submitted')
        }
      : {
          leaveProcessId: r.processInstanceId || entry.leaveProcessId,
          leaveApplyStatus: r.existed
            ? (r.status || 'linked')
            : (r.mock ? 'mock' : 'submitted')
        }
    const patched = saveDiaryEntry(createDiaryEntry({
      ...entry,
      ...patch,
      id: entry.id,
      createdAt: entry.createdAt,
      updatedAt: entry.updatedAt
    }))
    setEditing(prev => (prev?.id === patched.id ? { ...prev, ...patched } : prev))
    return patched
  }

  /** 已存在审批 → 确认是否重新发起（Enter 确认 / Esc 取消） */
  function confirmReissueApproval ({ kind, label, existed, hint, onConfirm }) {
    const vars = existed.variables || {}
    const statusLabel = existed.statusLabel || describeApprovalStatus(existed) || '已存在'
    const lines = [
      `状态：${statusLabel}`,
      `流程 id：${existed.processInstanceId}`,
      vars.startTime ? `开始：${vars.startTime}` : '',
      vars.endTime ? `结束：${vars.endTime}` : '',
      vars.duration != null && vars.duration !== '' ? `时长：${vars.duration}` : '',
      vars.leaveType ? `类型：${vars.leaveType}` : '',
      vars.reason ? `事由：${String(vars.reason).slice(0, 120)}` : ''
    ].filter(Boolean)
    CustomModal.confirm({
      title: hint ? `${label}有冲突` : `已检测到${label}`,
      enterConfirm: true,
      okText: '重新发起',
      cancelText: '取消',
      width: 560,
      content: React.createElement(
        'div',
        null,
        React.createElement(
          'div',
          { style: { marginBottom: 8 } },
          hint || `当天已有${label}（含已办结/可能已撤销的记录）。是否用当前填写内容重新发起？`
        ),
        React.createElement(
          'pre',
          {
            style: {
              maxHeight: 220,
              overflow: 'auto',
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-word',
              fontSize: 12,
              margin: '0 0 8px',
              opacity: 0.9
            }
          },
          lines.join('\n')
        ),
        React.createElement(
          'div',
          { style: { fontSize: 12, opacity: 0.75 } },
          'Esc 取消/关闭 · Enter 确认重新发起'
        )
      ),
      onOk: () => onConfirm()
    })
  }

  /**
   * 发起加班审批。
   * useOtForm：编辑弹窗内用当前审批时间草稿；卡片/一键审核用默认起止。
   * @returns {'ok'|'skip'|'fail'|'need-head'|'need-form'}
   */
  async function runOvertimeApproval (entry, {
    useOtForm = false,
    quiet = false,
    manageLoading = true
  } = {}) {
    if (!entry?.overtime || !(Number(entry.overtimeHours) > 0)) {
      if (!quiet) message.warning('请先填写加班时长')
      return 'fail'
    }
    if (!needsOvertimeApproval(entry)) {
      if (!quiet) {
        message.info(
          entry.businessTrip
            ? (isTripRestDay(entry)
                ? '当前为出差休息日但未记加班，无需审批'
                : '工作日出差加班免审批，同步日志即可')
            : '当前无需发起加班审批'
        )
      }
      return 'skip'
    }
    if (entry.overtimeProcessId && !String(entry.overtimeProcessId).startsWith('mock-')) {
      if (!quiet) message.info('该条加班审批已发起')
      return 'skip'
    }
    const head = deptUsers.find(u => String(u.id) === String(deptHeadId)) || getLastDeptHead()
    if (!head?.id && !deptHeadId) {
      if (!quiet) message.warning('请先选择部门负责人（打开任意加班日志编辑一次即可记住）')
      await ensureDeptUsers()
      return 'need-head'
    }
    const step1_user = String(deptHeadId || head.id)
    const step1_userName = head?.name || getLastDeptHead()?.name || ''
    saveLastDeptHead({ id: step1_user, name: step1_userName })
    // 卡片一键审核绝不能误用其它条目的 otForm
    const draft = (useOtForm && otForm && editing?.id === entry.id)
      ? otForm
      : buildOvertimeDefaults(entry, undefined, scheduleSettings)
    if (!draft.startTime || !draft.endTime) {
      if (!quiet) message.warning('请填写加班开始/结束时间')
      return 'need-form'
    }
    // 以上传时长为准：优先用表单里的时长，其次按起止扣午休重算
    const duration = Number(draft.duration) > 0
      ? Math.round(Number(draft.duration) * 100) / 100
      : workDurationHours(draft.startTime, draft.endTime)
    if (duration <= 0) {
      if (!quiet) message.warning('结束时间应晚于开始时间，或填写有效时长')
      return 'need-form'
    }
    const copyUsers = resolveCopyUsersFromIds(otCopyUserIds, deptUsers)
    saveLastCopyUsers('ot', copyUsers)
    const overrides = {
      step1_user,
      step1_userName,
      startTime: draft.startTime,
      endTime: draft.endTime,
      duration,
      reason: draft.reason || buildOvertimeDefaults(entry).reason,
      copyUsers,
      copyUser: copyUsers.map(u => u.id).join(','),
      copyUserName: copyUsers.map(u => u.name).join(',')
    }

    const doSubmit = async (force = false) => {
      if (manageLoading) setApprovalLoading(entry.id || 'ot')
      try {
        const r = await submitOvertimeApproval(entry, overrides, { force })
        if (r.existed && !force) {
          applyApprovalResult(entry, r, 'ot')
          confirmReissueApproval({
            kind: 'ot',
            label: '加班审批',
            existed: r,
            onConfirm: () => doSubmit(true)
          })
          return 'ok'
        }
        applyApprovalResult(entry, r, 'ot')
        if (!quiet) {
          message.success(
            force
              ? `已重新发起加班审批${r.processInstanceId ? `（id ${r.processInstanceId}）` : ''}，时长 ${duration}h`
              : `${r.msg || '已发起加班审批'}（时长 ${duration}h）`
          )
        }
        return 'ok'
      } catch (e) {
        if (!quiet && e?.message) message.warning(e.message)
        return 'fail'
      } finally {
        if (manageLoading) setApprovalLoading('')
      }
    }

    return doSubmit(false)
  }

  /** 当前日历面板所在月的起止（翻月只看 panelDate） */
  function currentPanelMonthRange () {
    const base = panelDate || dayjs()
    return {
      from: base.startOf('month').format('YYYY-MM-DD'),
      to: base.endOf('month').format('YYYY-MM-DD'),
      label: base.format('YYYY年M月')
    }
  }

  function entriesInPanelMonth (list = all) {
    const { from, to } = currentPanelMonthRange()
    return (list || []).filter(e => e?.date && e.date >= from && e.date <= to)
  }

  /** 一键传输：仅当前月、已写未同步的条目 */
  async function batchTransferMonthEntries (entries) {
    const { label } = currentPanelMonthRange()
    const list = (entries || []).filter(e => !e.transferred && hasDiaryUploadableContent(e))
    if (!list.length) {
      message.info(`${label}没有需要传输的日报`)
      return { ok: 0, fail: 0 }
    }
    setTransferringId('batch')
    let ok = 0
    let fail = 0
    try {
      for (const e of list) {
        const live = listDiaryEntries().find(x => x.id === e.id) || e
        try {
          await syncDiaryEntryToWorkbench(live)
          ok += 1
        } catch (err) {
          fail += 1
          console.debug('month batch transfer failed', live?.date, err)
        }
      }
      if (ok && !fail) {
        message.success(`${label}一键传输完成：已同步 ${ok} 条`)
      } else if (ok || fail) {
        message.warning(`${label}一键传输结束：成功 ${ok}，失败 ${fail}`)
      } else {
        message.info(`${label}一键传输：无成功条目`)
      }
    } finally {
      setTransferringId(null)
    }
    return { ok, fail }
  }

  /**
   * 一键审核：仅当前月「未审核」的加班 + 请假，逐条发起。
   * 同一天既请假又加班会各发一次（两条独立流程）。
   */
  async function batchApproveUnapprovedOt (entries) {
    const { label } = currentPanelMonthRange()
    const otList = (entries || []).filter(e => isUnapprovedOt(e))
    const leaveList = entriesInPanelMonth(all).filter(e => isUnapprovedLeave(e))
    if (!otList.length && !leaveList.length) {
      message.info(`${label}没有需要发起的加班/请假审批`)
      return
    }
    await ensureDeptUsers()
    const head = deptUsers.find(u => String(u.id) === String(deptHeadId)) || getLastDeptHead()
    if (!head?.id && !deptHeadId) {
      message.warning('请先选择部门负责人（打开任意加班/请假日志编辑并选负责人后即可一键审核）')
      return
    }
    setApprovalLoading('ot-batch')
    const stat = {
      ot: { ok: 0, skip: 0, fail: 0 },
      leave: { ok: 0, skip: 0, fail: 0 }
    }
    const count = (kind, r) => {
      if (r === 'ok') stat[kind].ok += 1
      else if (r === 'skip') stat[kind].skip += 1
      else stat[kind].fail += 1
    }
    try {
      for (const e of otList) {
        const live = listDiaryEntries().find(x => x.id === e.id) || e
        count('ot', await runOvertimeApproval(live, { quiet: true, manageLoading: false }))
      }
      for (const e of leaveList) {
        const live = listDiaryEntries().find(x => x.id === e.id) || e
        count('leave', await runLeaveApproval(live, { quiet: true, manageLoading: false }))
      }
      const ok = stat.ot.ok + stat.leave.ok
      const fail = stat.ot.fail + stat.leave.fail
      const skip = stat.ot.skip + stat.leave.skip
      const detail = `加班 ${stat.ot.ok}、请假 ${stat.leave.ok}`
      if (ok && !fail) {
        message.success(`${label}一键审核完成：已发起 ${detail}`)
      } else if (ok || fail) {
        message.warning(`${label}一键审核结束：成功（${detail}），跳过 ${skip}，失败 ${fail}`)
      } else {
        message.info(`${label}一键审核：跳过 ${skip} 条`)
      }
    } finally {
      setApprovalLoading('')
    }
  }

  /**
   * 发起请假审批。
   * quiet：批量场景不弹提示；已存在同日请假申请时只关联，不自动撤销、不弹确认。
   * 手动发起时：已撤销/已办结先提醒冲突；仍在进行中则先撤销再重新发起。
   * @returns {'ok'|'skip'|'fail'|'need-head'}
   */
  async function runLeaveApproval (entry, {
    quiet = false,
    manageLoading = true
  } = {}) {
    if (!entry?.leave || !(Number(entry.leaveHours) > 0)) {
      if (!quiet) message.warning('请先填写请假时长')
      return 'fail'
    }
    const head = deptUsers.find(u => String(u.id) === String(deptHeadId)) || pickDefaultDeptHead()
    if (!head?.id && !deptHeadId) {
      if (!quiet) message.warning('请先选择部门负责人')
      await ensureDeptUsers()
      return 'need-head'
    }
    const step1_user = String(deptHeadId || head.id)
    const step1_userName = head?.name || getLastDeptHead()?.name || ''
    saveLastDeptHead({ id: step1_user, name: step1_userName })
    const copyUsers = resolveCopyUsersFromIds(leaveCopyUserIds, deptUsers)
    saveLastCopyUsers('leave', copyUsers)
    const overrides = {
      step1_user,
      step1_userName,
      leaveType: entry.leaveType || '事假',
      copyUsers,
      copyUser: copyUsers.map(u => u.id).join(','),
      copyUserName: copyUsers.map(u => u.name).join(',')
    }

    const doSubmit = async (force = false) => {
      if (manageLoading) setApprovalLoading('leave')
      try {
        const r = await submitLeaveApproval(entry, overrides, { force })
        if (r.existed && !force) {
          applyApprovalResult(entry, r, 'leave')
          if (quiet) return 'skip'
          const life = approvalLifecycle(r)
          if (life === 'active') {
            const withdrawn = await withdrawApprovalProcess(r.processInstanceId)
            if (withdrawn?.alreadyClosed) {
              confirmReissueApproval({
                kind: 'leave',
                label: '请假申请',
                existed: r,
                hint: '原请假申请已经结束或撤销，和这次重新发起冲突。是否用当前填写内容重新发起？',
                onConfirm: () => doSubmit(true)
              })
              return 'ok'
            }
            message.info('原请假申请还在审批中，已帮你撤销，正在重新发起')
            return doSubmit(true)
          }
          confirmReissueApproval({
            kind: 'leave',
            label: '请假申请',
            existed: r,
            hint: life === 'finished'
              ? '当天已有办结的请假申请，和这次重新发起冲突。是否用当前填写内容重新发起？'
              : '原请假申请已撤销或已结束，和这次重新发起冲突。是否用当前填写内容重新发起？',
            onConfirm: () => doSubmit(true)
          })
          return 'ok'
        }
        applyApprovalResult(entry, r, 'leave')
        if (!quiet) {
          message.success(
            force
              ? `已重新发起请假申请${r.processInstanceId ? `（id ${r.processInstanceId}）` : ''}`
              : (r.msg || '已发起请假申请')
          )
        }
        return 'ok'
      } catch (e) {
        if (!quiet && e?.message) message.warning(e.message)
        return 'fail'
      } finally {
        if (manageLoading) setApprovalLoading('')
      }
    }

    return doSubmit(false)
  }

  function refreshProjects () {
    setProjects(listDiaryProjects())
  }

  async function syncProjectsFromRemote ({ quiet = false, force = false, full = true } = {}) {
    if (projectsSyncingRef.current) return listDiaryProjects()
    if (!force && projectsLoadedRef.current && listDiaryProjects().length) {
      const local = listDiaryProjects()
      setProjects(local)
      return local
    }
    projectsSyncingRef.current = true
    setProjectsLoading(true)
    try {
      const remote = await fetchProjectList()
      const next = full
        ? replaceRemoteProjects(remote)
        : mergeRemoteProjects(remote)
      setProjects(next)
      projectsLoadedRef.current = true
      if (!quiet) {
        message.success(full
          ? `已全量同步 ${remote.length} 个项目`
          : `已合并同步 ${remote.length} 个项目`)
      }
      return next
    } catch (e) {
      // Avoid reopen-loop: do not auto-retry until user clicks 重新同步
      projectsLoadedRef.current = true
      if (!quiet) message.warning(e.message || '同步项目失败，已使用本地列表')
      return listDiaryProjects()
    } finally {
      projectsSyncingRef.current = false
      setProjectsLoading(false)
    }
  }

  /** Ensure project dropdown has remote list (GET /project/list). */
  async function ensureProjectsLoaded () {
    if (projectsSyncingRef.current) return projects
    if (projectsLoadedRef.current) {
      const local = listDiaryProjects()
      if (local.length) setProjects(local)
      return local.length ? local : projects
    }
    return syncProjectsFromRemote({ quiet: true })
  }

  function openNewForDate (dateKey, { skipSaveGuard = false } = {}) {
    // 旧草稿保存失败时丢掉，绝不拦住新建（否则点按钮像没反应）
    if (!skipSaveGuard && editing) {
      if (!saveEditingAndClose({ quiet: true })) discardEditing()
    }
    const date = String(dateKey || selectedDate)
    if (date !== selectedDate) {
      setSelectedDate(date)
      setPanelDate(dayjs(date))
    }
    otFormDirtyRef.current = false
    setOtForm(null)
    const base = createDiaryEntry({ date })
    const rest = getScheduleRestInfo(date, scheduleSettings).isRest
    // 是否出差：默认继承上一天（旧数据无字段视为否）
    const prevTrip = getPrevDayBusinessTrip(date)
    base.businessTrip = prevTrip
    // 休息日：默认加班 8h；若继承为出差则默认「未加班」（只赶路常见）——免审只同步
    // 若实际加班再手动打开「是否加班」，休息日出差加班才需要审批
    if (rest) {
      base.manHour = 8
      if (prevTrip) {
        base.overtime = false
        base.overtimeHours = 0
      } else {
        base.overtime = true
        base.overtimeHours = 8
      }
    }
    const def = pickDefaultProject(listDiaryProjects())
    base.projectId = def.projectId
    base.projectName = def.projectName
    const initial = applyDutyType(base, prevTrip ? '3' : (base.dutyType || '4'))
    setEditing(initial)
    ensureProjectsLoaded().then((list) => {
      const nextDef = pickDefaultProject(list || listDiaryProjects())
      setEditing(prev => {
        if (!prev) return prev
        // Keep user choice if they already picked; otherwise apply default
        if (prev.projectId) {
          const still = (list || []).find(p => String(p.id) === String(prev.projectId))
          if (still) return prev
        }
        return {
          ...prev,
          projectId: nextDef.projectId,
          projectName: nextDef.projectName
        }
      })
    })
    ensureDeptUsers()
    syncLeaveTypesFromRemote({ quiet: true })
  }

  function openNew () {
    openNewForDate(selectedDate)
  }

  function openEditForDate (row, dateKey, { skipSaveGuard = false } = {}) {
    // 另有草稿且保存失败：丢掉后继续打开目标条，避免「点编辑没反应」
    if (!skipSaveGuard && editing && editing.id !== row?.id) {
      if (!saveEditingAndClose({ quiet: true })) discardEditing()
    }
    if (dateKey && String(dateKey) !== selectedDate) {
      setSelectedDate(String(dateKey))
      setPanelDate(dayjs(dateKey))
    }
    otFormDirtyRef.current = false
    setOtForm(null)
    // 旧数据无 businessTrip → 否；已勾选出差则以出差类型打开
    const businessTrip = !!row.businessTrip
    const dutyType = businessTrip
      ? '3'
      : (row.dutyType === '3'
          ? '4'
          : (row.dutyType || (row.leave ? '1' : (row.compLeave ? '2' : '4'))))
    let projectId = String(row.projectId || '')
    let projectName = String(row.projectName || '')
    // 快速填写旧路径可能没写项目：打开时补默认，否则日历不标「未传输」
    if (!projectId) {
      const def = pickDefaultProject(listDiaryProjects())
      projectId = def.projectId || ''
      projectName = def.projectName || ''
    }
    const overtime = !!row.overtime
    let overtimeHours = clampDiaryHours(row.overtimeHours, 0)
    if (overtime && overtimeHours <= 0) {
      overtimeHours = resolveDefaultOvertimeHours({
        ...row,
        overtime: true,
        overtimeHours: 0
      })
    }
    let source = row
    // 已落盘条目缺项目：补上并写回，日历「未传输」才能亮
    if (projectId && !row.projectId && row.id) {
      const patched = saveDiaryEntry(createDiaryEntry({
        ...row,
        projectId,
        projectName
      }))
      if (patched && !patched._persistFailed) source = patched
    }
    setEditing(applyDutyType({
      ...source,
      dutyType,
      workType: source.workType || '1',
      projectId,
      projectName,
      remarks: stripAutoTripRemark(source.remarks || ''),
      tomorrowPlan: source.tomorrowPlan || '',
      manHour: source.manHour != null ? source.manHour : 8,
      leave: !!source.leave,
      leaveHours: clampDiaryHours(source.leaveHours, source.leave ? 8 : 0),
      leaveType: source.leaveType || (source.leave ? '事假' : ''),
      // 与加班事由一致：没填过就带日志正文，可再改
      leaveReason: source.leave
        ? (source.leaveReason || String(source.content || source.title || '').trim())
        : '',
      overtime,
      overtimeHours,
      compLeave: !!source.compLeave,
      compLeaveHours: clampDiaryHours(source.compLeaveHours, source.compLeave ? 4 : 0),
      businessTrip
    }, dutyType))
    ensureProjectsLoaded().then((list) => {
      if (projectId) return
      const nextDef = pickDefaultProject(list || listDiaryProjects())
      if (!nextDef.projectId) return
      setEditing(prev => {
        if (!prev || prev.projectId) return prev
        return {
          ...prev,
          projectId: nextDef.projectId,
          projectName: nextDef.projectName
        }
      })
      if (source.id) {
        saveDiaryEntry(createDiaryEntry({
          ...source,
          projectId: nextDef.projectId,
          projectName: nextDef.projectName
        }))
      }
    })
    ensureDeptUsers()
    if (row.leave) syncLeaveTypesFromRemote({ quiet: true })
  }

  function openEdit (row) {
    openEditForDate(row)
  }

  // 全局打卡提醒点「快速写日志」：与「新建/编辑」同路径（默认项目等），避免无 projectId 导致日历不标「未传输」
  const quickWriteReq = window.store?.opsDiaryQuickWriteRequest
  useEffect(() => {
    if (!quickWriteReq?.date) return
    const date = String(quickWriteReq.date)
    window.store.opsDiaryQuickWriteRequest = null
    setCheckinSettings(getCheckinSettings())
    const existing = listDiaryEntries()
      .filter(e => e.date === date)
      .sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0))[0]
    if (existing) {
      openEditForDate(existing, date)
    } else {
      openNewForDate(date)
    }
  }, [quickWriteReq?.id])

  // 加班审批时间：打开条目 / 切换加班开关 / 改日期时带默认。
  // 不依赖 overtimeHours——时长改动走 applyLinkedOtHours，避免把用户改数冲回 8h。
  useEffect(() => {
    if (!editing) {
      setOtForm(null)
      otFormDirtyRef.current = false
      return
    }
    syncOtFormFromEntry(editing)
  }, [
    editing?.id,
    editing?.date,
    editing?.overtime,
    scheduleSettings
  ])

  /** Normalize + persist current editor; returns saved entry or null. */
  function persistEditing () {
    if (!editing) return null
    if (!editing.date) {
      message.warning('请选择日期')
      return null
    }
    if (!String(editing.title || '').trim() && !String(editing.content || '').trim()) {
      message.warning('请填写标题或内容')
      return null
    }
    const draftOt = otFormRef.current
    let otHours = clampDiaryHours(editing.overtimeHours, 0)
    // 审批时长草稿优先（末次改时长以 otForm 为准）
    if (editing.overtime && draftOt && draftOt.duration != null && draftOt.duration !== '') {
      otHours = clampDiaryHours(draftOt.duration, otHours)
    }
    let next = {
      ...editing,
      overtime: !!editing.overtime,
      overtimeHours: otHours,
      businessTrip: !!editing.businessTrip,
      dutyType: String(editing.dutyType || '4'),
      workType: String(editing.workType || '1'),
      projectId: String(editing.projectId || ''),
      projectName: String(editing.projectName || ''),
      remarks: stripAutoTripRemark(editing.remarks || ''),
      tomorrowPlan: String(editing.tomorrowPlan || ''),
      manHour: clampDiaryHours(editing.manHour, 8)
    }
    // 出差开关与类型互相同步
    if (next.businessTrip) {
      next = applyDutyType(next, '3')
    } else if (String(next.dutyType) === '3') {
      next = applyDutyType(next, '4')
    } else {
      next = applyDutyType(next, next.dutyType)
    }
    if (next.overtime === undefined && enrichDateMeta(next.date).isRest) {
      next.overtime = true
    }
    if (next.leave && next.leaveHours <= 0) {
      next.leaveHours = 8
    }
    if (next.compLeave && next.compLeaveHours <= 0) {
      next.compLeaveHours = 4
    }
    if (!next.overtime) next.overtimeHours = 0
    if (!next.leave) next.leaveHours = 0
    if (!next.compLeave) next.compLeaveHours = 0
    // 仅「自动调整」时用工时反推加班；关掉后保留用户手填时长，避免又被盖回 8h
    if (otAutoAdjustRef.current !== false) {
      next = applyManHourToOvertime(next, next.manHour)
    }
    if (next.projectId) setLastProjectId(next.projectId)
    // content / project / date change after sync → need re-transfer
    const prev = listDiaryEntries().find(x => x.id === next.id)
    const dateChanged = prev && String(prev.date || '') !== String(next.date || '')
    const projectChanged = prev && String(prev.projectId || '') !== String(next.projectId || '')
    if (
      prev?.transferred &&
      (
        String(prev.content || '') !== String(next.content || '') ||
        projectChanged ||
        dateChanged ||
        String(prev.tomorrowPlan || '') !== String(next.tomorrowPlan || '') ||
        String(prev.remarks || '') !== String(next.remarks || '')
      )
    ) {
      next.transferred = false
    }
    // 改日期/项目后必须丢掉旧 remoteDailyId，否则会与原日期新日志共用一个远程 id
    if (dateChanged || projectChanged) {
      next.remoteDailyId = ''
      next.transferred = false
      next.transferredAt = 0
    }
    return saveDiaryEntry(createDiaryEntry(next))
  }

  function discardEditing () {
    setEditing(null)
    setOtForm(null)
    otFormDirtyRef.current = false
  }

  /** 保存并关闭；失败返回 false（弹窗保持打开） */
  function saveEditingAndClose ({ quiet = false } = {}) {
    if (!editing) return true
    const saved = persistEditing()
    if (!saved) return false
    if (saved._persistFailed) {
      message.error('保存失败：未能写入本地数据库，请重试')
      return false
    }
    setEditing(null)
    setOtForm(null)
    otFormDirtyRef.current = false
    if (!quiet) message.success('已保存')
    return true
  }

  function onSave () {
    saveEditingAndClose({ quiet: false })
  }

  /**
   * 右上角 X / 点遮罩：有内容 → 自动保存再关；
   * 标题和内容都空（空白新建）→ 直接关闭，不再弹「请填写标题或内容」卡住。
   */
  function onDismissEditor () {
    if (!editing) return
    const empty = !String(editing.title || '').trim() &&
      !String(editing.content || '').trim()
    if (empty) {
      discardEditing()
      return
    }
    saveEditingAndClose({ quiet: true })
  }

  async function onSaveAndSync () {
    const saved = persistEditing()
    if (!saved) return
    if (saved._persistFailed) {
      message.error('保存失败：未能写入本地数据库，请重试')
      return
    }
    setEditing(saved)
    message.success(
      isTripOtExempt(saved)
        ? '已保存（出差·免加班审批），正在同步日志…'
        : '已保存，正在同步…'
    )
    await transferDiaryEntry(saved)
    // 冲突确认弹窗若弹出，仍可继续；无冲突时关闭编辑框
    const live = listDiaryEntries().find(x => x.id === saved.id)
    if (live?.transferred) {
      setEditing(null)
    }
  }

  async function transferDiaryEntry (entry) {
    if (!entry) return
    if (!entry.projectId) {
      message.warning('请先选择项目后再传输日志')
      return
    }
    if (!String(entry.content || '').trim() || String(entry.content).trim() === '（待补充）') {
      message.warning('请先填写日志内容')
      return
    }
    setTransferringId(entry.id)
    try {
      // Query workbench history structure (lists → dailyVOList / ids) for remote id
      const found = await findExistingDaily(entry)
      const projectName = entry.projectName || entry.projectId
      const knownId = isValidRemoteDailyId(entry.remoteDailyId)
        ? String(entry.remoteDailyId)
        : found.remoteId
      const doSubmit = async (remoteDailyId) => {
        const rid = await syncDiaryEntryToWorkbench({
          ...entry,
          remoteDailyId: remoteDailyId || entry.remoteDailyId
        })
        message.success(
          remoteDailyId
            ? `已更新「${projectName}」日报${rid ? `（id ${rid}）` : ''}`
            : `已传输「${projectName}」日报${rid ? `（id ${rid}）` : ''}`
        )
        return rid
      }
      if (found.exists) {
        const remoteId = knownId || found.remoteId
        const sample = found.sample || {}
        const contentPreview = String(sample.didYouWorkToday || '').trim() || '（无内容）'
        CustomModal.confirm({
          title: '该项目今日已有日报',
          enterConfirm: true,
          okText: remoteId ? '覆盖更新' : '仍要传递',
          cancelText: '取消',
          width: 640,
          content: React.createElement(
            'div',
            null,
            React.createElement(
              'div',
              { style: { marginBottom: 8 } },
              `「${projectName}」已经有日报了${remoteId ? `（id ${remoteId}）` : ''}，内容是：`
            ),
            React.createElement(
              'pre',
              {
                style: {
                  maxHeight: 240,
                  overflow: 'auto',
                  whiteSpace: 'pre-wrap',
                  wordBreak: 'break-word',
                  fontSize: 12,
                  margin: '0 0 8px',
                  opacity: 0.9
                }
              },
              contentPreview
            ),
            React.createElement('div', null, '是否还要传递日报？（Esc 取消 · Enter 确认）')
          ),
          onOk: () => doSubmit(remoteId)
        })
      } else {
        await doSubmit(knownId)
      }
    } catch (e) {
      // errors already surfaced by workbenchRequest / sync helper
      if (e?.message && !e.detail) message.warning(e.message)
    } finally {
      setTransferringId(null)
    }
  }

  function onExport (format) {
    const list = filtered.length ? filtered : all
    if (!list.length) return message.warning('没有可导出的日志')
    const { blob, filename } = exportDiaryBlob(list, format)
    downloadBlob(blob, filename)
    message.success(`已导出 ${filename}`)
  }

  function onExportTemplate () {
    const { blob, filename } = exportDiaryTemplate()
    downloadBlob(blob, filename)
    message.success(`已下载导入模板 ${filename}`)
  }

  async function onImportFile (file) {
    try {
      const { entries } = await parseDiaryFile(file)
      const plan = buildImportPlan(entries, listDiaryEntries())
      setImportPlan(plan)
    } catch (err) {
      message.error(String(err?.message || err))
    }
    return false
  }

  function applyImport () {
    if (!importPlan?.length) return
    const decisions = importPlan.map(p => ({
      incoming: p.incoming,
      existingId: p.existing?.id,
      action: p.action
    }))
    const r = applyDiaryImport(decisions)
    setImportPlan(null)
    message.success(`导入完成：新增 ${r.added}，替换 ${r.replaced}，跳过 ${r.skipped}`)
  }

  function setAllImportAction (action) {
    setImportPlan(prev => (prev || []).map(p => {
      if (!p.existing && action === 'replace') {
        return { ...p, action: 'add' }
      }
      if (!p.existing && action === 'skip') {
        return { ...p, action: 'skip' }
      }
      return { ...p, action }
    }))
  }

  function openNewEvent () {
    setEditingEvent(createDiaryEvent({ startDate: selectedDate, endDate: selectedDate }))
  }

  function openEditEvent (ev) {
    setEditingEvent({ ...ev })
  }

  function onSaveEvent () {
    if (!editingEvent) return
    if (!String(editingEvent.title || '').trim() && !String(editingEvent.content || '').trim()) {
      return message.warning('请填写事件标题或内容')
    }
    saveDiaryEvent(editingEvent)
    setEditingEvent(null)
    message.success('事件已保存')
  }

  function onRemoveEvent (id) {
    Modal.confirm({
      title: '删除该事件？',
      onOk: () => {
        removeDiaryEvent(id)
        message.success('已删除')
      }
    })
  }

  function jumpToDate (dateKey) {
    setSelectedDate(dateKey)
    setPanelDate(dayjs(dateKey))
  }

  const renderCalendarHeader = ({ value }) => {
    // 只改 panelDate；不要调 header 的 onChange——antd 会当成 select，把 selectedDate 一并改掉
    const jumpPanel = (next) => {
      setPanelDate(next)
    }
    const goMonth = delta => {
      jumpPanel(value.clone().add(delta, 'month'))
    }
    const year = value.year()
    const month = value.month()
    const yearOptions = []
    for (let y = year - 40; y <= year + 40; y++) {
      yearOptions.push({ value: y, label: `${y}年` })
    }
    const monthOptions = Array.from({ length: 12 }, (_, i) => ({
      value: i,
      label: `${i + 1}月`
    }))
    return (
      <div className='ops-diary-cal-header'>
        <div className='ops-diary-cal-header-date'>
          <Select
            size='small'
            style={{ width: 96 }}
            value={year}
            options={yearOptions}
            popupMatchSelectWidth={false}
            listHeight={240}
            onChange={y => jumpPanel(value.year(y))}
          />
          <Select
            size='small'
            style={{ width: 76 }}
            value={month}
            options={monthOptions}
            popupMatchSelectWidth={false}
            onChange={m => jumpPanel(value.month(m))}
          />
          <span className='ops-diary-cal-header-full'>
            {formatChineseDate(selectedDate)}
            {getSolarTerm(selectedDate) ? ` · ${getSolarTerm(selectedDate)}` : ''}
          </span>
        </div>
        <div className='ops-diary-cal-header-nav'>
          <Button size='small' title='上一月' onClick={() => goMonth(-1)}>‹</Button>
          <Button
            size='small'
            title='回到今天'
            onClick={() => {
              const t = dayjs()
              setSelectedDate(t.format('YYYY-MM-DD'))
              jumpPanel(t)
            }}
          >
            今天
          </Button>
          <Button size='small' title='下一月' onClick={() => goMonth(1)}>›</Button>
        </div>
      </div>
    )
  }

  const cellRender = (current, info) => {
    if (info?.type && info.type !== 'date') {
      return info.originNode
    }
    const key = current.format('YYYY-MM-DD')
    const rest = getScheduleRestInfo(key, scheduleSettings)
    const dayEntries = entriesByDate.get(key) || []
    const ot = otByDate.get(key)
    const lv = leaveByDate.get(key)
    const cl = compByDate.get(key)
    const trip = tripByDate.get(key)
    const n = countByDate.get(key) || 0
    const missing = scheduleSettings.enabled &&
      scheduleSettings.markMissing !== false &&
      key <= toDateKey(new Date()) &&
      isDiaryWorkday(key, scheduleSettings) &&
      !dayEntries.length
    const unsyncedCount = (scheduleSettings.enabled && scheduleSettings.markUnsynced !== false)
      ? dayEntries.filter(e => !e.transferred && hasDiaryUploadableContent(e)).length
      : 0
    const unsynced = !missing && unsyncedCount > 0
    const unapprovedOtCount = dayEntries.filter(e => isUnapprovedOt(e)).length
    const unapprovedLeaveCount = dayEntries.filter(e => isUnapprovedLeave(e)).length
    const unapprovedCount = unapprovedOtCount + unapprovedLeaveCount
    const unapproved = !missing && unapprovedCount > 0
    const unapprovedLabel = unapprovedLeaveCount && !unapprovedOtCount ? '未审批' : '未审核'
    const observances = getDayObservances(key, getSolarTerm)
    const observeLabel = observances[0] || ''
    const observeTitle = observances.length ? observances.join(' · ') : ''
    const lunarFull = getLunarLabel(key)
    // 初一显示「八月初一」，其余日子只显示「初二」等，避免格子过挤
    const lunarShort = /初一$/.test(lunarFull)
      ? lunarFull
      : (lunarFull.replace(/^.*?月/, '') || lunarFull)
    const isSelected = key === selectedDate
    const weekKind = rest.weekKind
    return (
      <div
        className={
          'ops-diary-cell' +
          (isSelected ? ' is-selected' : '') +
          (missing ? ' is-missing' : '') +
          (unsynced ? ' is-unsynced' : '') +
          (unapproved && !unsynced ? ' is-unapproved' : '')
        }
      >
        <div className='ops-diary-cell-top'>
          <span className={'ops-diary-cell-rest' + (rest.isRest ? ' is-rest' : '')}>
            {rest.label}
          </span>
          {weekKind
            ? (
              <span
                className='ops-diary-cell-weekkind'
                title={weekKind === 'big' ? '大周' : '小周'}
              >
                {weekKind === 'big' ? '大' : '小'}
              </span>
              )
            : null}
          {ot
            ? (
              <span
                className={'ops-diary-cell-ot' + (unapproved ? ' is-unapproved' : '')}
                title={
                  unapproved
                    ? `加班${ot.hours ? ` ${ot.hours} 小时` : ''}，尚未发起审批`
                    : (ot.hours ? `加班 ${ot.hours} 小时` : '加班')
                }
              >
                {ot.hours ? `加${ot.hours}h` : '加班'}
                {unapproved ? '·未审' : ''}
              </span>
              )
            : null}
          {lv
            ? <span className='ops-diary-cell-leave' title={lv.hours ? `请假 ${lv.hours} 小时` : '请假'}>{lv.hours ? `假${lv.hours}h` : '假'}</span>
            : null}
          {cl
            ? <span className='ops-diary-cell-comp' title={cl.hours ? `调休 ${cl.hours} 小时` : '调休'}>{cl.hours ? `调${cl.hours}h` : '调休'}</span>
            : null}
          {trip
            ? (
              <span
                className='ops-diary-cell-trip'
                title={trip.needOtApprove
                  ? '出差·休息日真实加班（需加班审批）'
                  : trip.exempt
                    ? '出差·免加班审批（工作日加班或休息日未加班）'
                    : '出差'}
              >
                {trip.needOtApprove ? '差审' : '差'}
              </span>
              )
            : null}
          {n > 1 ? <span className='ops-diary-cell-count' title={`${n} 条日志`}>{n}</span> : null}
        </div>
        {observeLabel
          ? <div className='ops-diary-cell-term' title={observeTitle}>{observeLabel}</div>
          : null}
        <div className='ops-diary-cell-lunar' title={lunarFull}>{lunarShort}</div>
        {missing
          ? (
            <div className='ops-diary-cell-miss' title='应写日报但尚未填写'>
              缺日报
            </div>
            )
          : unsynced
            ? (
              <div className='ops-diary-cell-unsynced' title={`${unsyncedCount} 条已写但未传输到工作台`}>
                未传输{unsyncedCount > 1 ? `×${unsyncedCount}` : ''}
              </div>
              )
            : unapproved
              ? (
                <div
                  className='ops-diary-cell-unapproved'
                  title={`${unapprovedOtCount ? `${unapprovedOtCount} 条加班尚未发起审批` : ''}${unapprovedOtCount && unapprovedLeaveCount ? '；' : ''}${unapprovedLeaveCount ? `${unapprovedLeaveCount} 条请假尚未发起审批` : ''}`}
                >
                  {unapprovedLabel}{unapprovedCount > 1 ? `×${unapprovedCount}` : ''}
                </div>
                )
            : (
              <div className='ops-diary-cell-body'>
                {dayEntries.slice(0, 1).map(e => {
                  const title = String(e.title || '').trim()
                  if (!title) return null
                  return (
                    <div key={e.id} className='ops-diary-cell-summary' title={title}>
                      {title}
                    </div>
                  )
                })}
              </div>
              )}
      </div>
    )
  }

  return (
    <div className='ops-diary-panel'>
      <Space wrap className='mg1b'>
        <Button type='primary' onClick={openNew}>新建日志</Button>
        <Button
          onClick={() => {
            const month = panelDate || dayjs()
            setReportMonth(month)
            setReportRange([month.startOf('month'), month.endOf('month')])
            setReportFull(null)
            setReportOpen(true)
          }}
        >
          请假 加班报告
        </Button>
        <Button
          onClick={() => {
            setExportMode('week')
            setExportAnchor(dayjs())
            setExportCustom(null)
            setExportSelectedIds([])
            setExportOpen(true)
          }}
        >
          导出日报
        </Button>
        {(() => {
          const month = currentPanelMonthRange()
          const monthList = entriesInPanelMonth(all)
          const unsyncedList = monthList.filter(e => !e.transferred && hasDiaryUploadableContent(e))
          const unapprovedList = monthList.filter(e => isUnapprovedOt(e))
          const unapprovedLeaveCount = monthList.filter(e => isUnapprovedLeave(e)).length
          const unapprovedTotal = unapprovedList.length + unapprovedLeaveCount
          if (!unsyncedList.length && !unapprovedTotal) return null
          return (
            <>
              {unsyncedList.length
                ? (
                  <Button
                    type='primary'
                    ghost
                    loading={transferringId === 'batch'}
                    disabled={approvalLoading === 'ot-batch'}
                    onClick={() => batchTransferMonthEntries(unsyncedList)}
                    title={`仅 ${month.label}：传输已写未同步的日报`}
                  >
                    一键传输（{month.label}·{unsyncedList.length}）
                  </Button>
                  )
                : null}
              {unapprovedTotal
                ? (
                  <Button
                    danger
                    loading={approvalLoading === 'ot-batch'}
                    disabled={transferringId === 'batch'}
                    onClick={() => batchApproveUnapprovedOt(unapprovedList)}
                    title={`仅 ${month.label}：未审核加班 ${unapprovedList.length} 条（按默认起止）+ 未审核请假 ${unapprovedLeaveCount} 条。待审：${[
                      ...unapprovedList.map(e => `${e.date} 加班`),
                      ...monthList.filter(e => isUnapprovedLeave(e)).map(e => `${e.date} 请假`)
                    ].join('、') || '无'}`}
                  >
                    一键审核（{month.label}·{unapprovedTotal}条）
                  </Button>
                  )
                : null}
            </>
          )
        })()}
        <Button
          onClick={() => {
            refreshProjects()
            setProjectModalOpen(true)
            ensureProjectsLoaded()
          }}
        >
          项目维护
        </Button>
        <Dropdown
          trigger={['click']}
          dropdownRender={() => {
            const fields = getDiaryImportFields()
            return (
              <div
                className='ops-diary-import-template-dropdown'
                onClick={e => e.stopPropagation()}
                onMouseDown={e => e.stopPropagation()}
              >
                <div className='font12 mg1b' style={{ opacity: 0.75 }}>
                  列定义来自当前日志模型（内存生成，字段变更后自动更新）
                </div>
                <Table
                  size='small'
                  pagination={false}
                  rowKey='key'
                  scroll={{ y: 320 }}
                  dataSource={fields}
                  columns={[
                    {
                      title: '列名',
                      dataIndex: 'header',
                      width: 140,
                      render: (t, r) => (
                        <span>
                          {t}
                          {r.required ? <Tag color='red' className='mg1l'>必填</Tag> : null}
                        </span>
                      )
                    },
                    {
                      title: '示例',
                      dataIndex: 'example',
                      width: 120,
                      ellipsis: true,
                      render: v => (v === '' || v == null ? '-' : String(v))
                    },
                    {
                      title: '说明',
                      dataIndex: 'desc',
                      ellipsis: true
                    }
                  ]}
                />
                <div className='mg1t' style={{ textAlign: 'right' }}>
                  <Button type='primary' size='small' onClick={onExportTemplate}>
                    下载 Excel 模板
                  </Button>
                </div>
              </div>
            )
          }}
        >
          <Button>
            导入模板 <DownOutlined />
          </Button>
        </Dropdown>
        <Button onClick={() => fileRef.current?.click()}>导入</Button>
        <Space size='small' wrap={false} className='ops-diary-checkin-toolbar'>
          <Button
            onClick={() => setCheckinSettingOpen(true)}
            title={
              checkinSettings.enabled
                ? formatNextCheckinLabel(checkinSettings)
                : '打卡提醒已关闭'
            }
          >
            打卡提醒 {formatNextCheckinShort(checkinSettings)}
          </Button>
          <Button onClick={previewCheckinRemind}>预览提醒</Button>
          <Button
            onClick={() => {
              setEditingTimedRemind(null)
              setTimedRemindOpen(true)
            }}
          >
            定时提醒
          </Button>
          <Button
            onClick={() => {
              setScheduleSettings(getScheduleSettings())
              setScheduleOpen(true)
            }}
            title={`日报：${scheduleModeLabel(scheduleSettings.mode)}`}
          >
            日报提醒 {scheduleSettings.enabled ? scheduleModeLabel(scheduleSettings.mode) : '关'}
          </Button>
        </Space>
        <input
          ref={fileRef}
          type='file'
          accept='.csv,.xlsx,.xls,.txt,.log,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv,text/plain'
          style={{ display: 'none' }}
          onChange={e => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f) onImportFile(f)
          }}
        />
        <Select
          style={{ width: 130 }}
          placeholder='导出格式'
          options={[
            { value: 'xlsx', label: '导出 xlsx' },
            { value: 'xls', label: '导出 xls' },
            { value: 'csv', label: '导出 csv' }
          ]}
          onChange={v => onExport(v)}
        />
      </Space>

      <div className='ops-diary-layout'>
        <div className='ops-diary-cal' style={{ flexBasis: calWidth, width: calWidth }}>
          <Calendar
            className='ops-diary-calendar'
            fullscreen={false}
            locale={calendarLocaleSunday}
            headerRender={renderCalendarHeader}
            value={panelDate}
            onSelect={(d, info) => {
              // 翻月/年/自定义头：只挪面板；真正点「日」才改 selectedDate
              if (info?.source && info.source !== 'date') {
                setPanelDate(d)
                return
              }
              // 编辑中点其它天 → 先自动保存；失败则丢掉草稿，仍切换日期（避免选中日与面板脱节又弹回）
              if (editing && !saveEditingAndClose({ quiet: true })) {
                discardEditing()
              }
              setSelectedDate(d.format('YYYY-MM-DD'))
              setPanelDate(d)
            }}
            onPanelChange={(d) => setPanelDate(d)}
            cellRender={cellRender}
          />
          <div className='ops-diary-meta mg1t'>
            <div><b>阳历</b>：{meta.solar}</div>
            <div><b>阴历</b>：{meta.lunar}</div>
            {(meta.observances && meta.observances.length)
              ? <div><b>节日/节气</b>：{meta.observances.join(' · ')}</div>
              : null}
            <div>
              <b>休息</b>：<RestTag dateKey={selectedDate} schedule={scheduleSettings} />
              {getScheduleRestInfo(selectedDate, scheduleSettings).kind === 'makeup' ? '（调休上班）' : ''}
              {getScheduleRestInfo(selectedDate, scheduleSettings).kind === 'holiday' ? '（节假日）' : ''}
              {scheduleSettings.mode === 'bigSmall'
                ? `（${getBigSmallWeekKind(selectedDate, scheduleSettings) === 'big' ? '大周' : '小周'}）`
                : ''}
            </div>
            <div className='ops-diary-meta-date'>{formatChineseDate(selectedDate)}</div>
          </div>
        </div>
        <div
          className='ops-diary-split'
          title='拖动调整左右宽度'
          onMouseDown={(ev) => {
            if (ev.button !== 0) return
            ev.preventDefault()
            calResizeRef.current = { x: ev.clientX, startW: calWidth }
          }}
        />

        <div className='ops-diary-side'>
          <div className='pd1b bold'>当日日志（{formatChineseDateShort(selectedDate)}）</div>
          {!dayEntries.length
            ? <div className='ops-diary-empty'>当天暂无日志，可点「新建日志」</div>
            : dayEntries.map(e => (
              <div key={e.id} className='ops-diary-card'>
                {(e.title || e.overtime || e.leave || e.compLeave || e.businessTrip)
                  ? (
                    <div className='ops-diary-card-title'>
                      {e.title || ''}
                      {e.overtime
                        ? <Tag className='ops-diary-card-ot' color='volcano'>加班{Number(e.overtimeHours) ? ` ${e.overtimeHours}h` : ''}</Tag>
                        : null}
                      {e.leave
                        ? <Tag className='ops-diary-card-leave' color='purple'>请假{Number(e.leaveHours) ? ` ${e.leaveHours}h` : ''}</Tag>
                        : null}
                      {e.compLeave
                        ? <Tag className='ops-diary-card-comp' color='blue'>调休{Number(e.compLeaveHours) ? ` ${e.compLeaveHours}h` : ''}</Tag>
                        : null}
                      {e.businessTrip
                        ? (
                          <Tag
                            className='ops-diary-card-trip'
                            color={needsOvertimeApproval(e) ? 'orange' : 'gold'}
                            title={tripExemptTip(e)}
                          >
                            {needsOvertimeApproval(e)
                              ? '出差·需审'
                              : (isTripOtExempt(e) ? '出差·免审' : '出差')}
                          </Tag>
                          )
                        : null}
                    </div>
                    )
                  : null}
                <div className='ops-diary-card-body'>{e.content || ''}</div>
                <div className='ops-diary-card-foot font12'>
                  新建 {formatDateTime(e.createdAt)} · 编辑 {formatDateTime(e.updatedAt)}
                </div>
                <div className='ops-diary-card-meta font12 mg1t'>
                  {e.projectName ? <Tag>{e.projectName}</Tag> : null}
                  {e.dutyType ? <Tag color='cyan'>{dutyTypeLabel(e.dutyType)}</Tag> : null}
                  {e.workType ? <Tag color='geekblue'>{workTypeLabel(e.workType)}</Tag> : null}
                  {e.transferred
                    ? (
                      <Tag color='green' title={e.remoteDailyId ? `远程 id ${e.remoteDailyId}` : ''}>
                        已同步{e.remoteDailyId ? ` · ${String(e.remoteDailyId).slice(-6)}` : ''}
                      </Tag>
                      )
                    : <Tag color='orange'>未同步</Tag>}
                  {e.overtimeProcessId
                    ? (
                      <Tag color='volcano' title={e.overtimeProcessId}>
                        加班审批{e.overtimeApplyStatus === 'mock' ? '·模拟' : ''} · {String(e.overtimeProcessId).slice(-6)}
                      </Tag>
                      )
                    : (isUnapprovedOt(e)
                        ? <Tag color='orange' title='加班需审批但尚未发起'>未审核</Tag>
                        : null)}
                  {e.leaveProcessId && !String(e.leaveProcessId).startsWith('mock-')
                    ? (
                      <Tag color='purple' title={e.leaveProcessId}>
                        请假审批{e.leaveApplyStatus === 'mock' ? '·模拟' : ''} · {String(e.leaveProcessId).slice(-6)}
                      </Tag>
                      )
                    : (isUnapprovedLeave(e)
                        ? <Tag color='orange' title='请假需审批但尚未发起'>未审批</Tag>
                        : null)}
                </div>
                {e.remarks
                  ? <div className='ops-diary-card-body font12' style={{ opacity: 0.8 }}>备注：{e.remarks}</div>
                  : null}
                {e.tomorrowPlan
                  ? <div className='ops-diary-card-body font12' style={{ opacity: 0.8 }}>明日计划：{e.tomorrowPlan}</div>
                  : null}
                <Space size='small' className='mg1t' wrap>
                  <Button size='small' onClick={() => openEdit(e)}>编辑</Button>
                  <Button
                    size='small'
                    type='primary'
                    loading={transferringId === e.id}
                    onClick={() => transferDiaryEntry(e)}
                  >
                    {e.transferred ? '更新传输' : '传输日志'}
                  </Button>
                  {isUnapprovedOt(e)
                    ? (
                      <Button
                        size='small'
                        danger
                        loading={approvalLoading === e.id || approvalLoading === 'ot-batch'}
                        onClick={() => runOvertimeApproval(e)}
                        title='按默认加班起止时间一键发起审批'
                      >
                        一键审核
                      </Button>
                      )
                    : null}
                  {isUnapprovedLeave(e)
                    ? (
                      <Button
                        size='small'
                        danger
                        loading={approvalLoading === 'leave' || approvalLoading === 'ot-batch'}
                        onClick={() => runLeaveApproval(e)}
                        title='按默认请假起止时间发起请假申请'
                      >
                        请假申请
                      </Button>
                      )
                    : null}
                  <Button
                    size='small'
                    danger
                    onClick={() => {
                      Modal.confirm({
                        title: '删除这条日志？',
                        onOk: () => {
                          removeDiaryEntry(e.id)
                          message.success('已删除')
                        }
                      })
                    }}
                  >
                    删除
                  </Button>
                  <Button
                    size='small'
                    onClick={() => {
                      const text = [e.title, e.content].filter(Boolean).join('\n')
                      if (!copy(text || '')) {
                        message.warning('没有可复制的内容')
                      }
                    }}
                  >
                    复制
                  </Button>
                </Space>
              </div>
            ))}
        </div>
      </div>

      <div className='ops-diary-section-head mg1t'>
        <span className='pd1b bold'>查询结果（{filtered.length}）</span>
      </div>
      <Space wrap className='mg1b'>
        <OpsRangePicker
          value={range}
          onChange={setRange}
          allowClear
          placeholder={['开始日期', '结束日期']}
        />
        <Input.Search
          style={{ width: 240 }}
          allowClear
          placeholder='标题/内容关键词'
          value={keyword}
          onChange={e => setKeyword(e.target.value)}
        />
      </Space>
      <Table
        size='small'
        rowKey='id'
        pagination={opsTablePagination({
          page: tablePage,
          pageSize: tablePageSize,
          setPage: setTablePage,
          setPageSize: setTablePageSize,
          total: filtered.length
        })}
        dataSource={filtered}
        columns={[
          {
            title: '日期',
            dataIndex: 'date',
            width: 110,
            render: (v) => <a onClick={() => jumpToDate(v)}>{v}</a>
          },
          {
            title: '阳历',
            width: 180,
            ellipsis: true,
            render: (_, r) => r.solar
          },
          { title: '阴历', dataIndex: 'lunar', width: 110 },
          {
            title: '休息',
            width: 70,
            render: (_, r) => <RestTag dateKey={r.date} schedule={scheduleSettings} />
          },
          {
            title: '加班',
            width: 90,
            render: (_, r) => (r.overtime
              ? <Tag color='volcano'>加班{Number(r.overtimeHours) ? ` ${r.overtimeHours}h` : ''}</Tag>
              : <span className='font12' style={{ opacity: 0.5 }}>—</span>)
          },
          {
            title: '请假',
            width: 90,
            render: (_, r) => (r.leave
              ? <Tag color='purple'>请假{Number(r.leaveHours) ? ` ${r.leaveHours}h` : ''}</Tag>
              : <span className='font12' style={{ opacity: 0.5 }}>—</span>)
          },
          {
            title: '调休',
            width: 90,
            render: (_, r) => (r.compLeave
              ? <Tag color='blue'>调休{Number(r.compLeaveHours) ? ` ${r.compLeaveHours}h` : ''}</Tag>
              : <span className='font12' style={{ opacity: 0.5 }}>—</span>)
          },
          { title: '标题', dataIndex: 'title', ellipsis: true },
          {
            title: '内容',
            dataIndex: 'content',
            ellipsis: true,
            render: (v) => (v || '').slice(0, 80)
          },
          {
            title: '新建时间',
            width: 160,
            render: (_, r) => formatDateTime(r.createdAt)
          },
          {
            title: '编辑时间',
            width: 160,
            render: (_, r) => formatDateTime(r.updatedAt)
          },
          {
            title: '传输',
            width: 120,
            render: (_, r) => (r.transferred
              ? (
                <Tag color='green' title={r.remoteDailyId || ''}>
                  已同步{r.remoteDailyId ? ` ${String(r.remoteDailyId).slice(-6)}` : ''}
                </Tag>
                )
              : <Tag color='orange'>未同步</Tag>)
          },
          {
            title: '审批',
            width: 160,
            render: (_, r) => {
              const leaveReal = r.leaveProcessId && !String(r.leaveProcessId).startsWith('mock-')
              const tags = []
              if (r.overtimeProcessId) {
                tags.push(
                  <Tag key='ot' color='volcano' title={r.overtimeProcessId}>
                    加班已发起{r.overtimeApplyStatus === 'mock' ? '·模拟' : ''}
                  </Tag>
                )
              } else if (isUnapprovedOt(r)) {
                tags.push(<Tag key='ot-wait' color='orange'>未审核</Tag>)
              }
              if (leaveReal) {
                tags.push(
                  <Tag key='lv' color='purple' title={r.leaveProcessId}>
                    请假已发起{r.leaveApplyStatus === 'mock' ? '·模拟' : ''}
                  </Tag>
                )
              } else if (isUnapprovedLeave(r)) {
                tags.push(<Tag key='lv-wait' color='orange'>未审批</Tag>)
              }
              if (!tags.length) {
                return <span className='font12' style={{ opacity: 0.5 }}>—</span>
              }
              return <Space size={4} wrap>{tags}</Space>
            }
          },
          {
            title: '操作',
            width: 320,
            render: (_, r) => (
              <Space wrap>
                <Button
                  size='small'
                  onClick={() => {
                    jumpToDate(r.date)
                    openEdit(r)
                  }}
                >
                  编辑
                </Button>
                <Button
                  size='small'
                  type='primary'
                  loading={transferringId === r.id}
                  onClick={() => transferDiaryEntry(r)}
                >
                  {r.transferred ? '更新传输' : '传输日志'}
                </Button>
                {isUnapprovedOt(r)
                  ? (
                    <Button
                      size='small'
                      danger
                      loading={approvalLoading === r.id || approvalLoading === 'ot-batch'}
                      onClick={() => runOvertimeApproval(r)}
                    >
                      一键审核
                    </Button>
                    )
                  : null}
                <Button
                  size='small'
                  onClick={() => jumpToDate(r.date)}
                >
                  跳转
                </Button>
                <Button
                  size='small'
                  danger
                  onClick={() => {
                    removeDiaryEntry(r.id)
                    message.success('已删除')
                  }}
                >
                  删除
                </Button>
              </Space>
            )
          }
        ]}
      />

      <div className='ops-diary-section-head mg1t'>
        <span className='pd1b bold'>事件（{eventList.length}）</span>
        <Button size='small' type='primary' onClick={openNewEvent}>新增事件</Button>
      </div>
      <Space wrap className='mg1b'>
        <OpsRangePicker
          value={eventRange}
          onChange={setEventRange}
          allowClear
          placeholder={['开始日期', '结束日期']}
        />
        <Input.Search
          style={{ width: 240 }}
          allowClear
          placeholder='标题/内容关键词'
          value={eventKeyword}
          onChange={e => setEventKeyword(e.target.value)}
        />
      </Space>
      <Table
        size='small'
        rowKey='id'
        pagination={opsTablePagination({
          page: eventPage,
          pageSize: eventPageSize,
          setPage: setEventPage,
          setPageSize: setEventPageSize,
          total: eventList.length
        })}
        dataSource={eventList}
        columns={[
          {
            title: '开始日期',
            dataIndex: 'startDate',
            width: 110,
            render: (v) => <a onClick={() => jumpToDate(v)}>{v}</a>
          },
          {
            title: '结束日期',
            dataIndex: 'endDate',
            width: 110,
            render: (v) => (v ? <a onClick={() => jumpToDate(v)}>{v}</a> : '—')
          },
          { title: '标题', dataIndex: 'title', ellipsis: true },
          {
            title: '内容',
            dataIndex: 'content',
            ellipsis: true,
            render: (v) => (v || '').slice(0, 60)
          },
          {
            title: '提醒',
            width: 100,
            render: (_, r) => {
              if (r.remind === false) return <Tag>不提醒</Tag>
              if (r.mutedUntil && r.mutedUntil > Date.now()) return <Tag color='orange'>暂不提醒</Tag>
              return <Tag color='green'>提醒中</Tag>
            }
          },
          {
            title: '操作',
            width: 200,
            render: (_, r) => (
              <Space>
                <Button size='small' onClick={() => jumpToDate(r.startDate)}>跳转</Button>
                <Button size='small' onClick={() => openEditEvent(r)}>编辑</Button>
                <Button size='small' danger onClick={() => onRemoveEvent(r.id)}>删除</Button>
              </Space>
            )
          }
        ]}
      />

      <Modal
        open={!!editing}
        title={editing?.id && all.some(x => x.id === editing.id) ? '编辑日志' : '新建日志'}
        // 点遮罩 / 右上角 X / 失焦离开 → 自动保存；只有「取消」回退
        onCancel={onDismissEditor}
        onOk={onSave}
        okText='保存'
        cancelText='取消'
        width={720}
        destroyOnClose
        maskClosable
        footer={() => (
          <Space wrap>
            <Button onClick={discardEditing}>取消</Button>
            <Button
              loading={transferringId === editing?.id}
              onClick={async () => {
                if (!editing) return
                const next = persistEditing()
                if (!next) return
                setEditing(next)
                await transferDiaryEntry(next)
              }}
            >
              传输日志
            </Button>
            <Button
              type='primary'
              ghost
              loading={transferringId === editing?.id}
              onClick={onSaveAndSync}
            >
              保存并同步
            </Button>
            <Button type='primary' onClick={onSave}>保存</Button>
          </Space>
        )}
      >
        {editing
          ? (
            <>
              <div className='pd1b font12'>日期</div>
              <OpsDatePicker
                className='mg1b'
                style={{ width: '100%' }}
                value={editing.date ? dayjs(editing.date) : null}
                onChange={(d) => {
                  const date = d ? d.format('YYYY-MM-DD') : selectedDate
                  const dateChanged = String(editing.date || '') !== String(date || '')
                  setEditing({
                    ...editing,
                    date,
                    // 改日期后清空远程关联，避免跨日共用同一日志 id
                    ...(dateChanged
                      ? { remoteDailyId: '', transferred: false, transferredAt: 0 }
                      : {})
                  })
                }}
              />
              {editing.date
                ? (
                  <div className='mg1b font12'>
                    阳历 {enrichDateMeta(editing.date).solar}
                    {(() => {
                      const m = enrichDateMeta(editing.date)
                      const obs = (m.observances || []).join(' · ')
                      return obs ? ` · ${obs}` : ''
                    })()}
                    {' · '}阴历 {enrichDateMeta(editing.date).lunar} ·
                    <RestTag dateKey={editing.date} schedule={scheduleSettings} />
                  </div>
                  )
                : null}
              <div className='pd1b font12'>项目</div>
              <Select
                className='mg1b'
                style={{ width: '100%' }}
                showSearch
                allowClear
                loading={projectsLoading}
                placeholder={projectsLoading ? '正在加载项目…' : '选择项目'}
                optionFilterProp='label'
                value={editing.projectId || undefined}
                options={projects.map(p => ({
                  value: p.id,
                  label: p.code ? `${p.name}（${p.code}）` : p.name
                }))}
                onOpenChange={(open) => {
                  if (open) ensureProjectsLoaded()
                }}
                onChange={(v) => {
                  const p = projects.find(x => String(x.id) === String(v))
                  if (v) setLastProjectId(v)
                  setEditing({
                    ...editing,
                    projectId: v || '',
                    projectName: p?.name || ''
                  })
                }}
                notFoundContent={projectsLoading ? '加载中…' : '暂无项目，可点下方同步'}
                dropdownRender={(menu) => (
                  <div>
                    {menu}
                    <div style={{ padding: 8, borderTop: '1px solid rgba(255,255,255,0.08)' }}>
                      <Button
                        size='small'
                        type='link'
                        loading={projectsLoading}
                        onClick={() => syncProjectsFromRemote({ quiet: false, force: true, full: true })}
                      >
                        全量同步项目列表
                      </Button>
                      <Button
                        size='small'
                        type='link'
                        onClick={() => {
                          refreshProjects()
                          setProjectModalOpen(true)
                        }}
                      >
                        项目维护
                      </Button>
                    </div>
                  </div>
                )}
              />
              <div className='pd1b font12'>类型（默认在岗）</div>
              <Radio.Group
                className='mg1b'
                value={String(editing.dutyType || '4')}
                onChange={e => setEditing(applyDutyType(editing, e.target.value))}
                options={DUTY_TYPE_OPTIONS}
              />
              <div className='pd1b font12'>计划类型（默认计划内）</div>
              <Radio.Group
                className='mg1b'
                value={String(editing.workType || '1')}
                onChange={e => setEditing({ ...editing, workType: e.target.value })}
                options={WORK_TYPE_OPTIONS}
              />
              <div className='pd1b font12'>工时（小时）</div>
              <InputNumber
                className='mg1b'
                min={0}
                step={0.5}
                precision={1}
                style={{ width: '100%' }}
                value={clampDiaryHours(editing.manHour, 8)}
                onChange={v => {
                  // 休息日改结束时间会同步 manHour，这里回放旧工时会经 applyLinkedOtHours 把 23:00 打回 18:00
                  if (consumeOtEcho('manHour', v)) return
                  if (v == null || v === '') return
                  if (otAutoAdjustRef.current === false) {
                    setEditing({ ...editing, manHour: clampDiaryHours(v, 8) })
                    return
                  }
                  const next = applyManHourToOvertime(editing, v)
                  if (next.overtime && Number(next.overtimeHours) > 0) {
                    applyLinkedOtHours(next.overtimeHours, {
                      markDirty: false,
                      entry: next,
                      source: 'hours'
                    })
                  } else {
                    setEditing(next)
                    if (!next.overtime) setOtForm(null)
                  }
                }}
              />
              {(() => {
                const rest = getScheduleRestInfo(editing.date, scheduleSettings).isRest
                const mh = clampDiaryHours(editing.manHour, 8)
                if (rest && mh > 0) {
                  return (
                    <div className='font12 mg1b' style={{ opacity: 0.75 }}>
                      休息日工时 {mh}h → 记为加班 {mh}h
                    </div>
                  )
                }
                if (!rest && mh > 8) {
                  return (
                    <div className='font12 mg1b' style={{ opacity: 0.75 }}>
                      工作日工时 {mh}h → 加班 {Math.round((mh - 8) * 100) / 100}h
                    </div>
                  )
                }
                return null
              })()}
              <div className='pd1b font12'>标题</div>
              <EnhancedInput
                className='mg1b'
                value={editing.title}
                onChange={e => setEditing({ ...editing, title: e.target.value })}
                placeholder='标题'
              />
              <div className='pd1b font12'>内容（今日工作）</div>
              <EnhancedTextArea
                rows={8}
                value={editing.content}
                onChange={e => setEditing({ ...editing, content: e.target.value })}
                placeholder='日志内容 / 今日工作'
              />
              <div className='pd1b font12 mg1t'>备注</div>
              <EnhancedTextArea
                className='mg1b'
                rows={2}
                value={editing.remarks || ''}
                onChange={e => setEditing({ ...editing, remarks: e.target.value })}
                placeholder='备注'
              />
              <div className='pd1b font12'>明日计划</div>
              <EnhancedTextArea
                className='mg1b'
                rows={3}
                value={editing.tomorrowPlan || ''}
                onChange={e => setEditing({ ...editing, tomorrowPlan: e.target.value })}
                placeholder='明日计划'
              />
              <div className='ops-diary-edit-flags mg1t'>
                <div className='ops-diary-edit-flag-row'>
                  <span className='ops-diary-edit-flag-label'>是否出差</span>
                  <Radio.Group
                    value={!!editing.businessTrip}
                    onChange={e => setEditing(applyBusinessTrip(editing, e.target.value))}
                    options={[
                      { value: true, label: '是' },
                      { value: false, label: '否' }
                    ]}
                  />
                  {editing.businessTrip
                    ? (
                      <Tooltip
                        title={
                          isTripRestDay(editing)
                            ? (editing.overtime
                                ? '休息日/法定假出差且加班：需要加班审批'
                                : '休息日出差未加班（如只赶路）：只同步日志，免审')
                            : (editing.overtime
                                ? '工作日出差加班：免加班审批'
                                : '工作日出差：同步日志即可')
                        }
                      >
                        <QuestionCircleOutlined className='ops-diary-edit-tip-icon' />
                      </Tooltip>
                      )
                    : null}
                </div>
                <div className='ops-diary-edit-flag-row'>
                  <span className='ops-diary-edit-flag-label'>是否加班</span>
                  <Radio.Group
                    value={!!editing.overtime}
                    onChange={e => {
                      const overtime = e.target.value
                      const rest = getScheduleRestInfo(editing.date, scheduleSettings).isRest
                      let overtimeHours = 0
                      if (overtime) {
                        // 工作日/休息日都给默认时长，否则审批时间框不会出现
                        overtimeHours = resolveDefaultOvertimeHours({
                          ...editing,
                          overtime: true
                        })
                      }
                      const next = {
                        ...editing,
                        overtime,
                        overtimeHours,
                        ...(rest && overtime && overtimeHours > 0
                          ? { manHour: overtimeHours }
                          : {})
                      }
                      setEditing(next)
                      otFormDirtyRef.current = false
                      if (overtime) {
                        syncOtFormFromEntry(next, { force: true })
                      } else {
                        setOtForm(null)
                        otFormRef.current = null
                      }
                    }}
                    options={[
                      { value: true, label: '是' },
                      { value: false, label: '否' }
                    ]}
                  />
                  {editing.overtime
                    ? (
                      <>
                        <Checkbox
                          className='mg1l'
                          checked={otAutoAdjust !== false}
                          onChange={e => setOtAutoAdjustPersist(e.target.checked)}
                        >
                          自动调整
                        </Checkbox>
                        <Tooltip
                          title={
                            getScheduleRestInfo(editing.date, scheduleSettings).isRest
                              ? (otAutoAdjust !== false
                                  ? '休息日默认 8h；改起止→重算时长；改时长→重算结束'
                                  : '已关闭自动调整，各字段独立')
                              : (otAutoAdjust !== false
                                  ? '改起止→重算时长；改时长→重算结束'
                                  : '已关闭自动调整')
                          }
                        >
                          <QuestionCircleOutlined className='ops-diary-edit-tip-icon' />
                        </Tooltip>
                      </>
                      )
                    : null}
                </div>
                {editing.overtime && otForm
                  ? (
                    <div className='ops-diary-ot-panel'>
                      <div className='ops-diary-ot-panel-head'>
                        <span className='ops-diary-ot-panel-title'>审批时间</span>
                        <Tooltip
                          title={
                            otForm.isRest
                              ? `休息日默认 08:30 起；时长扣午休 ${LUNCH_START_HM}–${LUNCH_END_HM}（${LUNCH_HOURS}h）`
                              : '工作日默认 18:00 起（晚间加班，无午休）'
                          }
                        >
                          <QuestionCircleOutlined className='ops-diary-edit-tip-icon' />
                        </Tooltip>
                        {editing.overtimeProcessId
                          ? <Tag className='mg1l' color='blue' title={editing.overtimeProcessId}>已关联</Tag>
                          : (needsOvertimeApproval(editing)
                              ? <Tag className='mg1l' color='orange'>未审核</Tag>
                              : <Tag className='mg1l' color='gold' title={tripExemptTip(editing)}>免审</Tag>)}
                        <Button
                          size='small'
                          type='link'
                          className='ops-diary-ot-reset'
                          onClick={() => {
                            otFormDirtyRef.current = false
                            syncOtFormFromEntry(editing, { force: true })
                          }}
                        >
                          恢复默认
                        </Button>
                      </div>
                      <div className='ops-diary-ot-time-grid'>
                        <div className='ops-diary-ot-time-field'>
                          <div className='ops-diary-ot-time-label'>开始</div>
                          <OpsOtDateTimePicker
                            style={{ width: '100%' }}
                            valueStr={otForm.startTime}
                            onCommit={commitOtStartTime}
                          />
                        </div>
                        <div className='ops-diary-ot-time-field'>
                          <div className='ops-diary-ot-time-label'>结束</div>
                          <OpsOtDateTimePicker
                            style={{ width: '100%' }}
                            valueStr={otForm.endTime}
                            onCommit={commitOtEndTime}
                          />
                        </div>
                        <div className='ops-diary-ot-time-field ops-diary-ot-duration'>
                          <div
                            className='ops-diary-ot-time-label'
                            title={`净工时=区间时长−与午休 ${LUNCH_START_HM}–${LUNCH_END_HM} 重叠`}
                          >
                            时长（小时）
                          </div>
                          <InputNumber
                            style={{ width: '100%' }}
                            min={0}
                            step={0.5}
                            precision={1}
                            value={otForm.duration}
                            addonAfter='小时'
                            onChange={(v) => {
                              if (consumeOtEcho('duration', v)) return
                              applyLinkedOtHours(v, {
                                startTime: otFormRef.current?.startTime || otForm.startTime,
                                source: 'duration'
                              })
                            }}
                          />
                        </div>
                      </div>
                      <div className='ops-diary-ot-reason'>
                        <div className='ops-diary-ot-time-label'>加班事由</div>
                        <EnhancedTextArea
                          rows={2}
                          value={otForm.reason || ''}
                          onChange={(e) => {
                            otFormDirtyRef.current = true
                            setOtForm({ ...otForm, reason: e.target.value })
                          }}
                          placeholder='加班事由'
                        />
                      </div>
                    </div>
                    )
                  : null}
                <div className='ops-diary-edit-flag-row'>
                  <span className='ops-diary-edit-flag-label'>是否请假</span>
                  <Radio.Group
                    value={!!editing.leave}
                    onChange={e => {
                      const leave = e.target.value
                      setEditing({
                        ...editing,
                        leave,
                        leaveHours: leave
                          ? (clampDiaryHours(editing.leaveHours, 0) || 8)
                          : 0,
                        leaveType: leave
                          ? (editing.leaveType || '事假')
                          : '',
                        leaveReason: leave
                          ? (editing.leaveReason || String(editing.content || editing.title || '').trim())
                          : '',
                        dutyType: leave ? '1' : (editing.dutyType === '1' ? '4' : editing.dutyType)
                      })
                      if (leave) syncLeaveTypesFromRemote({ quiet: true })
                    }}
                    options={[
                      { value: true, label: '是' },
                      { value: false, label: '否' }
                    ]}
                  />
                  {editing.leave
                    ? (
                      <InputNumber
                        className='mg1l'
                        min={0}
                        step={0.5}
                        precision={1}
                        style={{ width: 140 }}
                        value={clampDiaryHours(editing.leaveHours, 8)}
                        onChange={v => setEditing({
                          ...editing,
                          leaveHours: clampDiaryHours(v, 0)
                        })}
                        addonAfter='小时'
                        placeholder='请假时长'
                      />
                      )
                    : null}
                  {editing.leave
                    ? (
                      <div className='mg1t'>
                        <div className='pd1b font12'>请假类型（与工作台请假页一致）</div>
                        <Select
                          className='mg1b'
                          style={{ width: '100%' }}
                          showSearch
                          optionFilterProp='label'
                          placeholder='选择请假类型'
                          value={editing.leaveType || '事假'}
                          options={(leaveTypes.length ? leaveTypes : getLeaveTypeOptions()).map(t => ({
                            value: t.value,
                            label: t.label
                          }))}
                          onOpenChange={(open) => {
                            if (open) syncLeaveTypesFromRemote({ quiet: true })
                          }}
                          onChange={(v) => setEditing({
                            ...editing,
                            leaveType: v || '事假'
                          })}
                          dropdownRender={(menu) => (
                            <div>
                              {menu}
                              <div style={{ padding: 8, borderTop: '1px solid rgba(255,255,255,0.08)' }}>
                                <Button
                                  size='small'
                                  type='link'
                                  onClick={() => syncLeaveTypesFromRemote({ quiet: false })}
                                >
                                  全量同步请假类型
                                </Button>
                              </div>
                            </div>
                          )}
                        />
                        <div className='ops-diary-ot-reason mg1b'>
                          <div className='ops-diary-ot-time-label'>请假事由</div>
                          <EnhancedTextArea
                            rows={2}
                            value={editing.leaveReason || ''}
                            onChange={(e) => setEditing({
                              ...editing,
                              leaveReason: e.target.value
                            })}
                            placeholder='请假事由（空则审批时用日志正文）'
                          />
                        </div>
                        {Number(editing.leaveHours) > 0
                          ? (
                            <div className='font12' style={{ opacity: 0.8 }}>
                              审批默认：{(() => {
                                const d = buildLeaveDefaults(editing)
                                return `${d.leaveType} ${d.startTime} ~ ${d.endTime}${d.duration != null ? ` · ${d.duration}${String(d.leaveType).includes('小时') || d.leaveType === '哺乳假' ? 'h' : '天'}` : ''}`
                              })()}
                              {editing.leaveProcessId && !String(editing.leaveProcessId).startsWith('mock-')
                                ? <Tag className='mg1l' color='purple' title={editing.leaveProcessId}>请假已关联</Tag>
                                : <Tag className='mg1l' color='orange'>未审批</Tag>}
                            </div>
                            )
                          : null}
                      </div>
                      )
                    : null}
                </div>
                {(editing.overtime && Number(editing.overtimeHours) > 0) || (editing.leave && Number(editing.leaveHours) > 0)
                  ? (
                    <div className='mg1b'>
                      <div className='pd1b font12'>部门负责人（本地记忆，同项目）</div>
                      <Select
                        className='mg1b'
                        style={{ width: '100%' }}
                        showSearch
                        allowClear
                        loading={deptUsersLoading}
                        placeholder='选择部门负责人'
                        optionFilterProp='label'
                        value={deptHeadId || undefined}
                        options={deptUserSelectOptions([deptHeadId])}
                        onOpenChange={(open) => { if (open) ensureDeptUsers() }}
                        onChange={(v) => {
                          setDeptHeadId(v || '')
                          const u = deptUsers.find(x => String(x.id) === String(v))
                          if (u) saveLastDeptHead(u)
                        }}
                        notFoundContent={deptUsersLoading ? '加载中…' : '暂无人员，可全量同步'}
                        dropdownRender={(menu) => (
                          <div>
                            {menu}
                            <div style={{ padding: 8, borderTop: '1px solid rgba(255,255,255,0.08)' }}>
                              <Button
                                size='small'
                                type='link'
                                loading={deptUsersLoading}
                                onClick={() => syncDeptUsersFromRemote({ quiet: false })}
                              >
                                全量同步负责人列表
                              </Button>
                            </div>
                          </div>
                        )}
                      />
                      {editing.overtime && Number(editing.overtimeHours) > 0
                        ? (
                          <>
                            <div className='pd1b font12'>
                              加班抄送人（默认尤爽；上次为准，清空后下次仍空）
                            </div>
                            <Select
                              className='mg1b'
                              mode='multiple'
                              style={{ width: '100%' }}
                              showSearch
                              allowClear
                              loading={deptUsersLoading}
                              placeholder='选择加班抄送人（可空）'
                              optionFilterProp='label'
                              value={otCopyUserIds}
                              options={deptUserSelectOptions(otCopyUserIds)}
                              onOpenChange={(open) => { if (open) ensureDeptUsers() }}
                              onChange={(ids) => {
                                const next = Array.isArray(ids) ? ids.map(String) : []
                                setOtCopyUserIds(next)
                                saveLastCopyUsers('ot', resolveCopyUsersFromIds(next, deptUsers))
                              }}
                              notFoundContent={deptUsersLoading ? '加载中…' : '暂无人员，可全量同步'}
                            />
                          </>
                          )
                        : null}
                      {editing.leave && Number(editing.leaveHours) > 0
                        ? (
                          <>
                            <div className='pd1b font12'>
                              请假抄送人（默认王桂荣/林毅/尤爽；上次为准，清空后下次仍空）
                            </div>
                            <Select
                              className='mg1b'
                              mode='multiple'
                              style={{ width: '100%' }}
                              showSearch
                              allowClear
                              loading={deptUsersLoading}
                              placeholder='选择请假抄送人（可空）'
                              optionFilterProp='label'
                              value={leaveCopyUserIds}
                              options={deptUserSelectOptions(leaveCopyUserIds)}
                              onOpenChange={(open) => { if (open) ensureDeptUsers() }}
                              onChange={(ids) => {
                                const next = Array.isArray(ids) ? ids.map(String) : []
                                setLeaveCopyUserIds(next)
                                saveLastCopyUsers('leave', resolveCopyUsersFromIds(next, deptUsers))
                              }}
                              notFoundContent={deptUsersLoading ? '加载中…' : '暂无人员，可全量同步'}
                            />
                          </>
                          )
                        : null}
                      <Space wrap>
                        {editing.overtime && Number(editing.overtimeHours) > 0
                          ? (
                            needsOvertimeApproval(editing)
                              ? (
                                <Button
                                  size='small'
                                  type='primary'
                                  loading={approvalLoading === editing.id || approvalLoading === 'ot'}
                                  onClick={() => runOvertimeApproval(editing, { useOtForm: true })}
                                >
                                  {REAL_START_PROCESS ? '发起加班审批' : '模拟发起加班审批'}
                                </Button>
                                )
                              : (
                                <Tag color='gold' title={tripExemptTip(editing)}>
                                  出差加班免审（同步日志即可）
                                </Tag>
                                )
                            )
                          : null}
                        {editing.leave && Number(editing.leaveHours) > 0
                          ? (
                            <Button
                              size='small'
                              loading={approvalLoading === 'leave'}
                              onClick={() => runLeaveApproval(editing)}
                            >
                              {REAL_START_PROCESS ? '发起请假申请' : '模拟发起请假申请'}
                            </Button>
                            )
                          : null}
                      </Space>
                      {REAL_START_PROCESS
                        ? (
                          <div className='font12 mg1t' style={{ opacity: 0.7 }}>
                            将调用工作台真实发起；若当天已有同类型审批会直接关联 id
                          </div>
                          )
                        : (
                          <div className='font12 mg1t' style={{ color: '#d48806' }}>
                            当前为模拟发起：不会调用真实 startProcess
                          </div>
                          )}
                    </div>
                    )
                  : null}
                <div className='ops-diary-edit-flag-row'>
                  <span className='ops-diary-edit-flag-label'>是否调休</span>
                  <Radio.Group
                    value={!!editing.compLeave}
                    onChange={e => {
                      const compLeave = e.target.value
                      setEditing({
                        ...editing,
                        compLeave,
                        compLeaveHours: compLeave
                          ? (clampDiaryHours(editing.compLeaveHours, 0) || 4)
                          : 0
                      })
                    }}
                    options={[
                      { value: true, label: '是' },
                      { value: false, label: '否' }
                    ]}
                  />
                  {editing.compLeave
                    ? (
                      <InputNumber
                        className='mg1l'
                        min={0}
                        step={0.5}
                        precision={1}
                        style={{ width: 140 }}
                        value={clampDiaryHours(editing.compLeaveHours, 4)}
                        onChange={v => setEditing({
                          ...editing,
                          compLeaveHours: clampDiaryHours(v, 0)
                        })}
                        addonAfter='小时'
                        placeholder='调休时长'
                      />
                      )
                    : null}
                </div>
              </div>
              {editing.createdAt
                ? (
                  <div className='mg1t font12' style={{ opacity: 0.7 }}>
                    新建时间 {formatDateTime(editing.createdAt)}
                    {editing.updatedAt ? ` · 编辑时间 ${formatDateTime(editing.updatedAt)}` : ''}
                  </div>
                  )
                : null}
            </>
            )
          : null}
      </Modal>

      <Modal
        open={!!importPlan}
        title='导入确认：选择替换 / 跳过 / 新增'
        onCancel={() => setImportPlan(null)}
        onOk={applyImport}
        okText='确认导入'
        cancelText='取消'
        width={900}
        destroyOnClose
      >
        <Space className='mg1b' wrap>
          <Button size='small' onClick={() => setAllImportAction('replace')}>冲突全部替换</Button>
          <Button size='small' onClick={() => setAllImportAction('skip')}>冲突全部跳过</Button>
          <Button size='small' onClick={() => setAllImportAction('add')}>全部当作新增</Button>
          <span className='font12' style={{ opacity: 0.7 }}>
            有冲突时可单独勾选「替换」；选「跳过」则不导入该行；无冲突默认「新增」
          </span>
        </Space>
        <Table
          size='small'
          rowKey='key'
          pagination={opsSimplePagination()}
          dataSource={importPlan || []}
          columns={[
            { title: '日期', width: 110, render: (_, r) => r.incoming.date },
            { title: '导入标题', ellipsis: true, render: (_, r) => r.incoming.title || '（无）' },
            {
              title: '是否加班',
              width: 120,
              render: (_, r) => (
                <Radio.Group
                  size='small'
                  value={!!r.incoming.overtime}
                  onChange={e => {
                    const overtime = e.target.value
                    setImportPlan(prev => prev.map(p =>
                      p.key === r.key
                        ? {
                            ...p,
                            incoming: {
                              ...p.incoming,
                              overtime,
                              overtimeHours: overtime
                                ? clampDiaryHours(p.incoming.overtimeHours, 0)
                                : 0
                            }
                          }
                        : p
                    ))
                  }}
                  options={[
                    { value: true, label: '是' },
                    { value: false, label: '否' }
                  ]}
                />
              )
            },
            {
              title: '加班时长(小时)',
              width: 130,
              render: (_, r) => (
                <InputNumber
                  size='small'
                  min={0}
                  step={0.5}
                  precision={1}
                  style={{ width: 110 }}
                  disabled={!r.incoming.overtime}
                  value={clampDiaryHours(r.incoming.overtimeHours, 0)}
                  onChange={v => {
                    setImportPlan(prev => prev.map(p =>
                      p.key === r.key
                        ? { ...p, incoming: { ...p.incoming, overtimeHours: clampDiaryHours(v, 0) } }
                        : p
                    ))
                  }}
                />
              )
            },
            {
              title: '是否请假',
              width: 120,
              render: (_, r) => (
                <Radio.Group
                  size='small'
                  value={!!r.incoming.leave}
                  onChange={e => {
                    const leave = e.target.value
                    setImportPlan(prev => prev.map(p =>
                      p.key === r.key
                        ? {
                            ...p,
                            incoming: {
                              ...p.incoming,
                              leave,
                              leaveHours: leave
                                ? (clampDiaryHours(p.incoming.leaveHours, 0) || 8)
                                : 0
                            }
                          }
                        : p
                    ))
                  }}
                  options={[
                    { value: true, label: '是' },
                    { value: false, label: '否' }
                  ]}
                />
              )
            },
            {
              title: '请假时长(小时)',
              width: 130,
              render: (_, r) => (
                <InputNumber
                  size='small'
                  min={0}
                  step={0.5}
                  precision={1}
                  style={{ width: 110 }}
                  disabled={!r.incoming.leave}
                  value={clampDiaryHours(r.incoming.leaveHours, r.incoming.leave ? 8 : 0)}
                  onChange={v => {
                    setImportPlan(prev => prev.map(p =>
                      p.key === r.key
                        ? { ...p, incoming: { ...p.incoming, leaveHours: clampDiaryHours(v, 0) } }
                        : p
                    ))
                  }}
                />
              )
            },
            {
              title: '是否调休',
              width: 120,
              render: (_, r) => (
                <Radio.Group
                  size='small'
                  value={!!r.incoming.compLeave}
                  onChange={e => {
                    const compLeave = e.target.value
                    setImportPlan(prev => prev.map(p =>
                      p.key === r.key
                        ? {
                            ...p,
                            incoming: {
                              ...p.incoming,
                              compLeave,
                              compLeaveHours: compLeave
                                ? (clampDiaryHours(p.incoming.compLeaveHours, 0) || 4)
                                : 0
                            }
                          }
                        : p
                    ))
                  }}
                  options={[
                    { value: true, label: '是' },
                    { value: false, label: '否' }
                  ]}
                />
              )
            },
            {
              title: '调休时长(小时)',
              width: 130,
              render: (_, r) => (
                <InputNumber
                  size='small'
                  min={0}
                  step={0.5}
                  precision={1}
                  style={{ width: 110 }}
                  disabled={!r.incoming.compLeave}
                  value={clampDiaryHours(r.incoming.compLeaveHours, r.incoming.compLeave ? 4 : 0)}
                  onChange={v => {
                    setImportPlan(prev => prev.map(p =>
                      p.key === r.key
                        ? { ...p, incoming: { ...p.incoming, compLeaveHours: clampDiaryHours(v, 0) } }
                        : p
                    ))
                  }}
                />
              )
            },
            {
              title: '已有记录',
              ellipsis: true,
              render: (_, r) => (r.existing
                ? `${r.existing.title || '（无）'} [${r.matchType}]`
                : <Tag>无冲突</Tag>)
            },
            {
              title: '动作',
              width: 200,
              render: (_, r) => (
                <Select
                  size='small'
                  style={{ width: 160 }}
                  value={r.action}
                  onChange={v => {
                    setImportPlan(prev => prev.map(p =>
                      p.key === r.key ? { ...p, action: v } : p
                    ))
                  }}
                  options={[
                    ...(r.existing ? [{ value: 'replace', label: '替换已有' }] : []),
                    { value: 'add', label: '新增一条' },
                    { value: 'skip', label: '跳过不导入' }
                  ]}
                />
              )
            },
            {
              title: '替换?',
              width: 70,
              render: (_, r) => (
                <Checkbox
                  disabled={!r.existing}
                  checked={r.action === 'replace'}
                  onChange={e => {
                    const action = e.target.checked ? 'replace' : 'skip'
                    setImportPlan(prev => prev.map(p =>
                      p.key === r.key ? { ...p, action } : p
                    ))
                  }}
                />
              )
            }
          ]}
        />
      </Modal>

      <Modal
        open={!!editingEvent}
        title={editingEvent?.id && allEvents.some(x => x.id === editingEvent.id) ? '编辑事件' : '新增事件'}
        onCancel={() => setEditingEvent(null)}
        onOk={onSaveEvent}
        okText='保存'
        cancelText='取消'
        width={560}
        destroyOnClose
      >
        {editingEvent
          ? (
            <>
              <div className='pd1b font12'>事件区间</div>
              <OpsRangePicker
                className='mg1b'
                style={{ width: '100%' }}
                value={[dayjs(editingEvent.startDate), dayjs(editingEvent.endDate)]}
                onChange={(ds) => {
                  if (!ds || !ds.length) {
                    setEditingEvent({
                      ...editingEvent,
                      startDate: selectedDate,
                      endDate: selectedDate
                    })
                    return
                  }
                  setEditingEvent({
                    ...editingEvent,
                    startDate: ds[0].format('YYYY-MM-DD'),
                    endDate: (ds[1] || ds[0]).format('YYYY-MM-DD')
                  })
                }}
              />
              <div className='pd1b font12'>标题</div>
              <EnhancedInput
                className='mg1b'
                value={editingEvent.title}
                onChange={e => setEditingEvent({ ...editingEvent, title: e.target.value })}
                placeholder='事件标题'
              />
              <div className='pd1b font12'>内容</div>
              <EnhancedTextArea
                rows={4}
                value={editingEvent.content}
                onChange={e => setEditingEvent({ ...editingEvent, content: e.target.value })}
                placeholder='事件内容（可选）'
              />
              <div className='mg1t'>
                <Checkbox
                  checked={editingEvent.remind !== false}
                  onChange={e => setEditingEvent({
                    ...editingEvent,
                    remind: e.target.checked,
                    mutedUntil: e.target.checked ? editingEvent.mutedUntil : 0
                  })}
                >
                  启用提醒（最近 7 天内的活动事件会在进入运维日志时弹窗提醒）
                </Checkbox>
              </div>
            </>
            )
          : null}
      </Modal>

      <Modal
        open={checkinSettingOpen}
        title='打卡日志提醒设置'
        onCancel={() => setCheckinSettingOpen(false)}
        onOk={() => {
          const next = saveCheckinSettings({
            enabled: checkinSettings.enabled,
            hour: checkinSettings.hour,
            minute: checkinSettings.minute,
            snoozeUntil: 0,
            lastFiredDate: ''
          })
          setCheckinSettings(next)
          setCheckinSettingOpen(false)
          message.success(
            next.enabled
              ? `已按最新设置：每天 ${formatCheckinTime(next)} 提醒`
              : '已关闭打卡提醒'
          )
        }}
        okText='保存'
        cancelText='取消'
        width={420}
        destroyOnClose
      >
        <div className='mg1b'>
          <span className='pd1r'>启用打卡提醒</span>
          <Switch
            checked={!!checkinSettings.enabled}
            onChange={v => setCheckinSettings(s => ({ ...s, enabled: v }))}
          />
        </div>
        <div className='mg1b font12' style={{ opacity: 0.75 }}>
          到点后右下角弹出提醒，可快速写日志，或选择稍后 / 自定义时间再提醒。
        </div>
        <div className='pd1b font12'>每天提醒时间（当前 {formatCheckinTime(checkinSettings)}）</div>
        <Space>
          <Select
            style={{ width: 100 }}
            value={checkinSettings.hour}
            options={CHECKIN_HOUR_OPTIONS}
            getPopupContainer={popupToBody}
            classNames={{ popup: { root: 'ops-diary-checkin-select-dropdown' } }}
            dropdownStyle={CHECKIN_DROPDOWN_STYLE}
            listHeight={220}
            onChange={hour => setCheckinSettings(s => ({ ...s, hour: Number(hour) || 0 }))}
          />
          <Select
            style={{ width: 100 }}
            value={checkinSettings.minute}
            options={CHECKIN_MINUTE_OPTIONS}
            getPopupContainer={popupToBody}
            classNames={{ popup: { root: 'ops-diary-checkin-select-dropdown' } }}
            dropdownStyle={CHECKIN_DROPDOWN_STYLE}
            listHeight={220}
            onChange={minute => setCheckinSettings(s => ({ ...s, minute: Number(minute) || 0 }))}
          />
        </Space>
        <div
          className='mg1t font12'
          style={{
            padding: '8px 10px',
            borderRadius: 6,
            background: 'rgba(22, 119, 255, 0.12)',
            color: 'var(--text)'
          }}
        >
          <div><b>下次提醒时间</b></div>
          <div style={{ marginTop: 4, fontSize: 15, fontWeight: 600 }}>
            {checkinSettings.enabled
              ? (formatRemindDateTime(getNextCheckinAt(checkinSettings)) || '—')
              : '已关闭'}
          </div>
          {checkinSettings.enabled && checkinSettings.snoozeUntil > Date.now()
            ? <div className='mg1t' style={{ opacity: 0.75 }}>（稍后提醒生效中，到点后按此时间弹出）</div>
            : null}
        </div>
        {getPastDueHint(checkinSettings)
          ? (
            <div className='mg1t font12' style={{ color: '#faad14' }}>
              {getPastDueHint(checkinSettings)}
            </div>
            )
          : null}
        <div className='mg1t font12' style={{ opacity: 0.75 }}>
          预览文案使用每天 {formatCheckinTime(checkinSettings)}；下次实际弹出以「下次提醒时间」为准。
        </div>
        <div className='mg1t'>
          <Button size='small' onClick={previewCheckinRemind}>立即预览弹窗</Button>
        </div>
      </Modal>

      <Modal
        open={projectModalOpen}
        title='项目维护'
        onCancel={() => {
          setProjectModalOpen(false)
          setEditingProject(null)
        }}
        footer={null}
        width={720}
        destroyOnClose
      >
        <Space className='mg1b' wrap>
          <Button type='primary' onClick={() => syncProjectsFromRemote({ force: true, full: true })}>
            全量同步项目
          </Button>
          <Button
            onClick={() => setEditingProject({ id: '', name: '', code: '' })}
          >
            新增本地项目
          </Button>
        </Space>
        {editingProject
          ? (
            <Space className='mg1b' wrap align='start'>
              <Input
                style={{ width: 200 }}
                placeholder='项目名称'
                value={editingProject.name}
                onChange={e => setEditingProject({ ...editingProject, name: e.target.value })}
              />
              <Input
                style={{ width: 160 }}
                placeholder='项目编号（可选）'
                value={editingProject.code}
                onChange={e => setEditingProject({ ...editingProject, code: e.target.value })}
              />
              <Input
                style={{ width: 200 }}
                placeholder='项目 ID（远程必填）'
                value={editingProject.id}
                onChange={e => setEditingProject({ ...editingProject, id: e.target.value })}
              />
              <Button
                type='primary'
                onClick={() => {
                  if (!String(editingProject.name || '').trim()) {
                    return message.warning('请填写项目名称')
                  }
                  upsertDiaryProject(editingProject)
                  refreshProjects()
                  setEditingProject(null)
                  message.success('项目已保存')
                }}
              >
                保存项目
              </Button>
              <Button onClick={() => setEditingProject(null)}>取消</Button>
            </Space>
            )
          : null}
        <Table
          size='small'
          rowKey='id'
          pagination={opsSimplePagination()}
          dataSource={projects}
          columns={[
            { title: '名称', dataIndex: 'name', ellipsis: true },
            { title: '编号', dataIndex: 'code', width: 140 },
            { title: 'ID', dataIndex: 'id', width: 180, ellipsis: true },
            {
              title: '来源',
              width: 80,
              render: (_, r) => (r.fromRemote ? '远程' : '本地')
            },
            {
              title: '操作',
              width: 140,
              render: (_, r) => (
                <Space>
                  <Button size='small' onClick={() => setEditingProject({ ...r })}>编辑</Button>
                  <Button
                    size='small'
                    danger
                    onClick={() => {
                      removeDiaryProject(r.id)
                      refreshProjects()
                    }}
                  >
                    删除
                  </Button>
                </Space>
              )
            }
          ]}
        />
      </Modal>

      <Modal
        open={scheduleOpen}
        title='日报提醒'
        onCancel={() => setScheduleOpen(false)}
        onOk={() => {
          const next = saveScheduleSettings(scheduleSettings)
          setScheduleSettings(next)
          setScheduleOpen(false)
          message.success('日报提醒已保存')
        }}
        okText='保存'
        cancelText='取消'
        width={640}
        destroyOnClose
      >
        <div className='mg1b'>
          <span className='font12 pd1r'>启用</span>
          <Switch
            checked={!!scheduleSettings.enabled}
            onChange={v => setScheduleSettings(s => ({ ...s, enabled: v }))}
          />
          <span className='font12 mg1l pd1r'>日历标记缺日报</span>
          <Switch
            checked={scheduleSettings.markMissing !== false}
            onChange={v => setScheduleSettings(s => ({ ...s, markMissing: v }))}
          />
          <span className='font12 mg1l pd1r'>日历标记未传输</span>
          <Switch
            checked={scheduleSettings.markUnsynced !== false}
            onChange={v => setScheduleSettings(s => ({ ...s, markUnsynced: v }))}
          />
        </div>
        <div className='pd1b font12'>作息类型</div>
        <Radio.Group
          className='mg1b'
          value={scheduleSettings.mode || 'double'}
          onChange={e => setScheduleSettings(s => ({ ...s, mode: e.target.value }))}
          options={SCHEDULE_MODES}
        />
        {scheduleSettings.mode === 'single'
          ? (
            <div className='mg1b'>
              <span className='font12 pd1r'>单休日</span>
              <Select
                style={{ width: 120 }}
                value={Number(scheduleSettings.singleOffDay) || 0}
                options={[
                  { value: 0, label: '周日' },
                  { value: 6, label: '周六' },
                  { value: 1, label: '周一' },
                  { value: 5, label: '周五' }
                ]}
                onChange={v => setScheduleSettings(s => ({ ...s, singleOffDay: v }))}
              />
            </div>
            )
          : null}
        {scheduleSettings.mode === 'bigSmall'
          ? (
            <div className='mg1b'>
              <div className='pd1b font12'>大周锚点（选某一「大周」的周一）</div>
              <OpsDatePicker
                className='mg1b'
                style={{ width: '100%' }}
                value={scheduleSettings.bigWeekAnchor
                  ? dayjs(scheduleSettings.bigWeekAnchor)
                  : null}
                onChange={(d) => setScheduleSettings(s => ({
                  ...s,
                  bigWeekAnchor: d ? d.format('YYYY-MM-DD') : '2026-01-05'
                }))}
              />
              <div>
                <span className='font12 pd1r'>大周周六上班</span>
                <Switch
                  checked={scheduleSettings.bigWeekWorksSaturday !== false}
                  onChange={v => setScheduleSettings(s => ({
                    ...s,
                    bigWeekWorksSaturday: v
                  }))}
                />
                <span className='font12 mg1l' style={{ opacity: 0.7 }}>
                  小周仍为双休；法定调休/节假日优先
                </span>
              </div>
            </div>
            )
          : null}
        <div className='pd1b bold mg1t'>日报状态提醒（每日）</div>
        <div className='font12 mg1b' style={{ opacity: 0.7 }}>
          每天到点只弹一种状态（优先级：没有写日报 → 没有同步 → 没有审批）。与打卡/周期提醒共用右下角同一通知框；打卡优先。
        </div>
        {(() => {
          const cfg = scheduleSettings.unsyncedDailyRemind || { enabled: true, hour: 18, minute: 0 }
          return (
            <div className='mg1b' style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <Switch
                checked={cfg.enabled !== false}
                onChange={v => setScheduleSettings(s => ({
                  ...s,
                  unsyncedDailyRemind: { ...cfg, enabled: v }
                }))}
              />
              <span className='font12'>启用</span>
              <Select
                style={{ width: 88 }}
                value={Number(cfg.hour) || 18}
                options={Array.from({ length: 24 }, (_, i) => ({ value: i, label: `${String(i).padStart(2, '0')} 时` }))}
                onChange={v => setScheduleSettings(s => ({
                  ...s,
                  unsyncedDailyRemind: { ...cfg, hour: v }
                }))}
              />
              <Select
                style={{ width: 88 }}
                value={Number(cfg.minute) || 0}
                options={Array.from({ length: 60 }, (_, i) => ({ value: i, label: `${String(i).padStart(2, '0')} 分` }))}
                onChange={v => setScheduleSettings(s => ({
                  ...s,
                  unsyncedDailyRemind: { ...cfg, minute: v }
                }))}
              />
            </div>
          )
        })()}
        <div className='pd1b bold mg1t'>周期最后一天汇总提醒</div>
        <div className='font12 mg1b' style={{ opacity: 0.7 }}>
          在周期最后一天的设定时间弹出；同样只显示一种状态（没有写日报 → 没有同步 → 没有审批）
        </div>
        {PERIOD_TYPES.map(({ value, label }) => {
          const cfg = scheduleSettings.periodRemind?.[value] || {
            enabled: false,
            hour: 18,
            minute: 0
          }
          return (
            <div key={value} className='mg1b' style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <Switch
                checked={!!cfg.enabled}
                onChange={v => setScheduleSettings(s => ({
                  ...s,
                  periodRemind: {
                    ...s.periodRemind,
                    [value]: { ...cfg, enabled: v }
                  }
                }))}
              />
              <span style={{ width: 56 }}>{label}</span>
              <Select
                size='small'
                style={{ width: 90 }}
                disabled={!cfg.enabled}
                value={Number(cfg.hour) || 0}
                options={CHECKIN_HOUR_OPTIONS}
                onChange={hour => setScheduleSettings(s => ({
                  ...s,
                  periodRemind: {
                    ...s.periodRemind,
                    [value]: { ...cfg, hour }
                  }
                }))}
              />
              <Select
                size='small'
                style={{ width: 90 }}
                disabled={!cfg.enabled}
                value={Number(cfg.minute) || 0}
                options={CHECKIN_MINUTE_OPTIONS}
                onChange={minute => setScheduleSettings(s => ({
                  ...s,
                  periodRemind: {
                    ...s.periodRemind,
                    [value]: { ...cfg, minute }
                  }
                }))}
              />
            </div>
          )
        })}
      </Modal>

      <Modal
        open={timedRemindOpen}
        title='定时提醒'
        onCancel={() => {
          setTimedRemindOpen(false)
          setEditingTimedRemind(null)
        }}
        footer={null}
        width={720}
        destroyOnClose
      >
        <Space className='mg1b' wrap>
          <Button
            type='primary'
            onClick={() => setEditingTimedRemind(createTimedRemind({
              remindAt: Date.now() + 60 * 60 * 1000,
              content: '',
              title: '定时提醒'
            }))}
          >
            新增提醒
          </Button>
        </Space>
        {editingTimedRemind
          ? (
            <div className='mg1b' style={{ padding: 12, border: '1px solid rgba(255,255,255,0.08)', borderRadius: 8 }}>
              <div className='pd1b font12'>提醒时间</div>
              <OpsDatePicker
                className='mg1b'
                style={{ width: '100%' }}
                showTime
                format='YYYY-MM-DD HH:mm:ss'
                value={editingTimedRemind.remindAt
                  ? dayjs(editingTimedRemind.remindAt)
                  : null}
                onChange={(d) => setEditingTimedRemind({
                  ...editingTimedRemind,
                  remindAt: d ? d.valueOf() : Date.now()
                })}
              />
              <div className='pd1b font12'>标题</div>
              <Input
                className='mg1b'
                value={editingTimedRemind.title || ''}
                onChange={e => setEditingTimedRemind({
                  ...editingTimedRemind,
                  title: e.target.value
                })}
                placeholder='定时提醒'
              />
              <div className='pd1b font12'>提醒内容</div>
              <EnhancedTextArea
                className='mg1b'
                rows={4}
                value={editingTimedRemind.content || ''}
                onChange={e => setEditingTimedRemind({
                  ...editingTimedRemind,
                  content: e.target.value
                })}
                placeholder='例如：开会 / 交报告 / xxx'
              />
              <Space>
                <Button
                  type='primary'
                  onClick={() => {
                    const at = parseRemindAt(editingTimedRemind.remindAt)
                    if (!at) return message.warning('请选择提醒时间')
                    if (!String(editingTimedRemind.content || '').trim() &&
                      !String(editingTimedRemind.title || '').trim()) {
                      return message.warning('请填写提醒内容')
                    }
                    saveTimedRemind({
                      ...editingTimedRemind,
                      remindAt: at,
                      enabled: true,
                      muteDate: '',
                      lastFiredKey: ''
                    })
                    setEditingTimedRemind(null)
                    message.success('提醒已保存')
                  }}
                >
                  保存提醒
                </Button>
                <Button onClick={() => setEditingTimedRemind(null)}>取消</Button>
              </Space>
            </div>
            )
          : null}
        <Table
          size='small'
          rowKey='id'
          pagination={opsSimplePagination()}
          dataSource={timedReminds.slice().sort((a, b) => (a.remindAt || 0) - (b.remindAt || 0))}
          columns={[
            {
              title: '提醒时间',
              width: 170,
              render: (_, r) => formatRemindAt(r.remindAt) || '-'
            },
            {
              title: '标题',
              dataIndex: 'title',
              width: 120,
              ellipsis: true
            },
            {
              title: '内容',
              dataIndex: 'content',
              ellipsis: true,
              render: (v) => (v || '').slice(0, 40)
            },
            {
              title: '状态',
              width: 100,
              render: (_, r) => {
                if (r.enabled === false) return <Tag>已关闭</Tag>
                if (r.muteDate === toDateKey(new Date())) return <Tag color='orange'>今日不提醒</Tag>
                if (r.remindAt && r.remindAt > Date.now()) return <Tag color='green'>待提醒</Tag>
                return <Tag color='blue'>已到点</Tag>
              }
            },
            {
              title: '操作',
              width: 200,
              render: (_, r) => (
                <Space wrap>
                  <Button size='small' onClick={() => setEditingTimedRemind({ ...r })}>编辑</Button>
                  <Button
                    size='small'
                    onClick={() => {
                      disableTimedRemind(r.id)
                      message.success('已关闭')
                    }}
                  >
                    关闭
                  </Button>
                  <Button
                    size='small'
                    danger
                    onClick={() => {
                      removeTimedRemind(r.id)
                      message.success('已删除')
                    }}
                  >
                    删除
                  </Button>
                </Space>
              )
            }
          ]}
        />
      </Modal>

      <Modal
        open={reportOpen}
        title='请假 加班报告'
        width={920}
        footer={null}
        onCancel={() => setReportOpen(false)}
      >
        {(() => {
          const month = reportMonth || dayjs()
          const range = reportRange?.[0] && reportRange?.[1]
            ? reportRange
            : [month.startOf('month'), month.endOf('month')]
          const from = range[0].format('YYYY-MM-DD')
          const to = range[1].format('YYYY-MM-DD')
          const rows = listMonthAttendance(all, from, to)
          const otRows = rows.filter(e => e.overtime && Number(e.overtimeHours) > 0)
          const leaveRows = rows.filter(e => e.leave && Number(e.leaveHours) > 0)
          const jumpReportMonth = (next) => {
            setReportMonth(next)
            setReportRange([next.startOf('month'), next.endOf('month')])
          }
          return (
            <>
              <Space wrap className='mg1b'>
                <Button size='small' onClick={() => jumpReportMonth(month.subtract(1, 'month'))}>上一月</Button>
                <span className='bold'>{month.format('YYYY年M月')}</span>
                <Button size='small' onClick={() => jumpReportMonth(month.add(1, 'month'))}>下一月</Button>
                <Button size='small' onClick={() => jumpReportMonth(dayjs())}>本月</Button>
                <OpsRangePicker
                  value={range}
                  allowClear={false}
                  onChange={(v) => {
                    if (!v?.[0] || !v?.[1]) return
                    setReportRange(v)
                    setReportMonth(v[0])
                  }}
                />
              </Space>
              <div className='mg1b font12'>
                {from} ~ {to}
                {' · '}
                加班 {otRows.length} 条 · {sumHours(otRows, 'overtimeHours')} 小时
                {' · '}
                请假 {leaveRows.length} 条 · {sumHours(leaveRows, 'leaveHours')} 小时
              </div>
              {(() => {
                const reportColumns = withDiaryColResize([
                  {
                    title: '日期',
                    key: 'date',
                    dataIndex: 'date',
                    width: 148,
                    render: (v) => renderDiaryDateCell(v)
                  },
                  {
                    title: '日报',
                    key: 'content',
                    dataIndex: 'content',
                    width: 160,
                    ellipsis: true,
                    render: (_, r) => (
                      <Button
                        type='link'
                        size='small'
                        className='ops-diary-report-brief'
                        title={diaryFullText(r)}
                        onClick={() => setReportFull(r)}
                      >
                        {diaryBrief(r, 36)}
                      </Button>
                    )
                  },
                  {
                    title: '加班(小时)',
                    key: 'ot',
                    width: 100,
                    render: (_, r) => (
                      r.overtime && Number(r.overtimeHours) > 0
                        ? <span className='ops-diary-report-hours'>{Number(r.overtimeHours)}</span>
                        : '—'
                    )
                  },
                  {
                    title: '请假(小时)',
                    key: 'leave',
                    width: 110,
                    render: (_, r) => (
                      r.leave && Number(r.leaveHours) > 0
                        ? (
                          <span className='ops-diary-report-hours'>
                            {Number(r.leaveHours)}
                            {r.leaveType ? ` · ${r.leaveType}` : ''}
                          </span>
                          )
                        : '—'
                    )
                  },
                  {
                    title: '审批',
                    key: 'approval',
                    width: 150,
                    render: (_, r) => {
                      const bits = []
                      if (r.overtime && Number(r.overtimeHours) > 0) {
                        bits.push(isUnapprovedOt(r) ? '加班未审' : (r.overtimeProcessId ? '加班已审' : '加班免审'))
                      }
                      if (r.leave && Number(r.leaveHours) > 0) {
                        bits.push(isUnapprovedLeave(r) ? '请假未审' : '请假已审')
                      }
                      return bits.join(' · ') || '—'
                    }
                  },
                  {
                    title: '',
                    key: 'actions',
                    width: 120,
                    render: (_, r) => (
                      <Space size={4}>
                        <Button size='small' onClick={() => setReportFull(r)}>全文</Button>
                        <Button
                          size='small'
                          onClick={() => {
                            setReportOpen(false)
                            jumpToDate(r.date)
                          }}
                        >
                          定位
                        </Button>
                      </Space>
                    )
                  }
                ], reportColWidths, setReportColWidths)
                return (
                  <Table
                    key={`${from}-${to}`}
                    size='small'
                    rowKey='id'
                    pagination={false}
                    tableLayout='fixed'
                    scroll={{ x: diaryTableScrollX(reportColumns), y: 420 }}
                    dataSource={rows}
                    locale={{ emptyText: '这个区间没有加班或请假日报' }}
                    components={{ header: { cell: DiaryResizableTitle } }}
                    columns={reportColumns}
                  />
                )
              })()}
            </>
          )
        })()}
      </Modal>

      <Modal
        open={exportOpen}
        title='导出日报'
        width={980}
        footer={null}
        onCancel={() => setExportOpen(false)}
      >
        {(() => {
          const week = weekRange(exportAnchor)
          const customReady = exportMode === 'custom' && exportCustom?.[0] && exportCustom?.[1]
          const from = customReady ? exportCustom[0].format('YYYY-MM-DD') : week.from
          const to = customReady ? exportCustom[1].format('YYYY-MM-DD') : week.to
          const list = listDiaryInRange(all, from, to)
          const picked = exportSelectedIds.length
            ? list.filter(e => exportSelectedIds.includes(e.id))
            : list
          const tsv = picked.length ? buildDiaryImportTsv(picked) : ''
          const exportCount = picked.length
          const rangeValue = customReady
            ? exportCustom
            : [dayjs(week.from), dayjs(week.to)]
          const changeExportRange = (nextMode, nextAnchor, nextCustom) => {
            setExportMode(nextMode)
            if (nextAnchor) setExportAnchor(nextAnchor)
            setExportCustom(nextCustom)
            setExportSelectedIds([])
          }
          const applyExportDates = (v) => {
            const start = v?.[0] ? dayjs(v[0]) : null
            const end = v?.[1] ? dayjs(v[1]) : null
            if (!start?.isValid?.() || !end?.isValid?.()) return
            const nextFrom = start.format('YYYY-MM-DD')
            const nextTo = end.format('YYYY-MM-DD')
            if (nextFrom === from && nextTo === to && exportMode === 'custom') return
            changeExportRange('custom', null, [start.startOf('day'), end.startOf('day')])
          }
          return (
            <>
              <Space wrap className='mg1b'>
                <Button
                  size='small'
                  onClick={() => {
                    if (customReady) {
                      changeExportRange('custom', null, [
                        exportCustom[0].subtract(7, 'day'),
                        exportCustom[1].subtract(7, 'day')
                      ])
                      return
                    }
                    changeExportRange('week', mondayOf(exportAnchor).subtract(7, 'day'), null)
                  }}
                >
                  上一周
                </Button>
                <span className='bold'>{formatRangeLabel(from, to)}</span>
                <Button
                  size='small'
                  onClick={() => {
                    if (customReady) {
                      changeExportRange('custom', null, [
                        exportCustom[0].add(7, 'day'),
                        exportCustom[1].add(7, 'day')
                      ])
                      return
                    }
                    changeExportRange('week', mondayOf(exportAnchor).add(7, 'day'), null)
                  }}
                >
                  下一周
                </Button>
                <Button
                  size='small'
                  onClick={() => changeExportRange('week', dayjs(), null)}
                >
                  本周
                </Button>
              </Space>
              <div className='mg1b'>
                <OpsRangePicker
                  value={rangeValue}
                  allowClear={false}
                  onChange={applyExportDates}
                />
              </div>
              {(() => {
                const exportColumns = withDiaryColResize([
                  {
                    title: '日期',
                    key: 'date',
                    dataIndex: 'date',
                    width: 148,
                    render: (v) => renderDiaryDateCell(v)
                  },
                  {
                    title: '项目',
                    key: 'project',
                    width: 140,
                    ellipsis: true,
                    render: (_, r) => (
                      <span className='ops-diary-export-project' title={r.projectName || ''}>
                        {r.projectName || '—'}
                      </span>
                    )
                  },
                  {
                    title: '日报',
                    key: 'content',
                    width: 280,
                    ellipsis: true,
                    render: (_, r) => (
                      <span title={diaryFullText(r)}>{diaryBrief(r, 80)}</span>
                    )
                  },
                  {
                    title: '加班',
                    key: 'ot',
                    width: 72,
                    render: (_, r) => (r.overtime && Number(r.overtimeHours) > 0 ? `${Number(r.overtimeHours)}h` : '—')
                  },
                  {
                    title: '请假',
                    key: 'leave',
                    width: 72,
                    render: (_, r) => (r.leave && Number(r.leaveHours) > 0 ? `${Number(r.leaveHours)}h` : '—')
                  },
                  {
                    title: '',
                    key: 'actions',
                    width: 120,
                    render: (_, r) => (
                      <Space size={4}>
                        <Button size='small' onClick={() => setReportFull(r)}>查看</Button>
                        <Button
                          size='small'
                          onClick={() => {
                            setExportOpen(false)
                            jumpToDate(r.date)
                          }}
                        >
                          定位
                        </Button>
                      </Space>
                    )
                  }
                ], exportColWidths, setExportColWidths)
                return (
                  <Table
                    key={`${from}-${to}`}
                    size='small'
                    rowKey='id'
                    pagination={false}
                    tableLayout='fixed'
                    scroll={{ x: diaryTableScrollX(exportColumns, 48), y: 360 }}
                    dataSource={list}
                    locale={{ emptyText: '该区间没有日报' }}
                    components={{ header: { cell: DiaryResizableTitle } }}
                    rowSelection={{
                      selectedRowKeys: exportSelectedIds,
                      onChange: (keys) => setExportSelectedIds(keys)
                    }}
                    columns={exportColumns}
                  />
                )
              })()}
              <Space className='mg1t'>
                <Button
                  type='primary'
                  disabled={!tsv}
                  onClick={() => copy(tsv)}
                >
                  复制{exportSelectedIds.length ? `已选 ${exportCount} 条` : `全部 ${exportCount} 条`}
                </Button>
                <Button
                  disabled={!picked.length}
                  onClick={() => {
                    const filename = `日报-${from}-${to}.xlsx`
                    const { blob } = exportDiaryImportBlob(picked, filename)
                    downloadBlob(blob, filename)
                    message.success(`已导出 ${filename}`)
                  }}
                >
                  下载 xlsx
                </Button>
              </Space>
            </>
          )
        })()}
      </Modal>

      <Modal
        open={!!reportFull}
        title={reportFull ? `${reportFull.date} 日报全文` : '日报全文'}
        footer={null}
        width={680}
        onCancel={() => setReportFull(null)}
      >
        <div className='ops-diary-report-full allow-select'>
          {reportFull ? diaryFullText(reportFull) : ''}
        </div>
      </Modal>
    </div>
  )
}

export default auto(DiaryPanelInner)
