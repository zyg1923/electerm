/**
 * Period-end / unsynced-daily diary reminders.
 * Share one bottom-right toast slot with check-in (ops-diary-remind-queue).
 */

import { useEffect, useState } from 'react'
import { Button, Space } from 'antd'
import { notification } from '../common/notification'
import { isStandaloneOpsWindow } from '../../common/standalone-ops'
import { listDiaryEntries } from './ops-diary'
import {
  getScheduleSettings,
  listDuePeriodReminds,
  listDueUnsyncedDailyRemind,
  markPeriodRemindFired,
  markUnsyncedDailyRemindFired,
  muteScheduleRemindToday
} from './ops-diary-schedule'
import {
  openDiaryCenter,
  reportSupplementResult,
  supplementPeriodDiaries
} from './ops-diary-sync'
import {
  DIARY_REMIND_PRIORITY,
  DIARY_REMIND_TOAST_KEY,
  clearDiaryRemindQueue,
  closeActiveDiaryRemind,
  enqueueDiaryRemind,
  getDiaryRemindQueueLength,
  onDiaryRemindToastClosed
} from './ops-diary-remind-queue'

const POLL_MS = 20000
/** Let check-in host claim the slot first when both are due */
const START_DELAY_MS = 2500

function entriesMapFromStore () {
  const m = new Map()
  for (const e of listDiaryEntries()) {
    if (!e?.date) continue
    if (!m.has(e.date)) m.set(e.date, [])
    m.get(e.date).push(e)
  }
  return m
}

function itemId (item) {
  return `schedule:${item.period}:${item.fireKey}`
}

function markItemFired (item) {
  if (item.period === 'unsyncedDaily') {
    markUnsyncedDailyRemindFired(item.fireKey)
  } else {
    markPeriodRemindFired(item.period, item.fireKey)
  }
}

function PeriodRemindActions ({ item }) {
  const [loading, setLoading] = useState(false)
  const isUnapproved = item.status === 'unapproved'
  return (
    <Space size='small' wrap className='mg1t'>
      {isUnapproved
        ? (
          <Button
            size='small'
            type='primary'
            danger
            onClick={() => {
              // 打开日志中心顶部「一键审核加班」
              openDiaryCenter()
              closeActiveDiaryRemind()
            }}
          >
            去一键审核加班
          </Button>
          )
        : (
          <Button
            size='small'
            type='primary'
            loading={loading}
            onClick={async () => {
              setLoading(true)
              try {
                const r = await supplementPeriodDiaries(item.range)
                reportSupplementResult(r)
                openDiaryCenter()
                closeActiveDiaryRemind()
              } catch (e) {
                console.error(e)
              } finally {
                setLoading(false)
              }
            }}
          >
            一键补充并同步未传
          </Button>
          )}
      <Button size='small' onClick={() => closeActiveDiaryRemind()}>
        知道了
      </Button>
      <Button
        size='small'
        onClick={() => {
          muteScheduleRemindToday()
          clearDiaryRemindQueue()
          closeActiveDiaryRemind()
        }}
      >
        今日不再提醒
      </Button>
    </Space>
  )
}

function scheduleToastTitle (item) {
  if (item.title) return item.title
  if (item.period === 'unsyncedDaily') {
    if (item.status === 'missing') return '没有写日报'
    if (item.status === 'unapproved') return '没有审批加班'
    return '没有同步日报'
  }
  return `${item.label}日报汇总提醒`
}

function enqueueScheduleItem (item) {
  if (!item) return
  markItemFired(item)
  const priority = item.period === 'unsyncedDaily'
    ? DIARY_REMIND_PRIORITY.unsyncedDaily
    : DIARY_REMIND_PRIORITY.period
  enqueueDiaryRemind({
    id: itemId(item),
    kind: 'schedule',
    priority,
    paint: ({ queueLength }) => {
      notification.warning({
        title: scheduleToastTitle(item),
        duration: 0,
        placement: 'bottom-right',
        key: DIARY_REMIND_TOAST_KEY,
        onClose: () => onDiaryRemindToastClosed(),
        description: (
          <div>
            <div style={{ marginBottom: 6, fontSize: 12, opacity: 0.75 }}>
              {item.status === 'missing'
                ? '优先提醒：还没有写日报'
                : item.status === 'unsynced'
                  ? '优先提醒：已写但未同步'
                  : item.status === 'unapproved'
                    ? '优先提醒：需要加班审批'
                    : `统计区间 ${item.range.from} ~ ${item.range.to}`}
              {(queueLength || getDiaryRemindQueueLength())
                ? `（还有 ${queueLength || getDiaryRemindQueueLength()} 条提醒排队）`
                : ''}
            </div>
            <pre
              style={{
                margin: 0,
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word',
                fontSize: 12,
                maxHeight: 240,
                overflow: 'auto'
              }}
            >
              {item.message}
            </pre>
            <PeriodRemindActions item={item} />
          </div>
        )
      })
    }
  })
}

function poll () {
  const settings = getScheduleSettings()
  if (!settings.enabled) return
  const byDate = entriesMapFromStore()
  const due = listDuePeriodReminds(byDate, Date.now(), settings)
  for (const item of due) enqueueScheduleItem(item)
  const unsyncedDaily = listDueUnsyncedDailyRemind(byDate, Date.now(), settings)
  if (unsyncedDaily) enqueueScheduleItem(unsyncedDaily)
}

export default function OpsDiaryScheduleHost () {
  const isMain = !isStandaloneOpsWindow()

  useEffect(() => {
    if (!isMain) return undefined
    // Delay so 打卡日志提醒 can take the shared slot first
    const first = setTimeout(poll, START_DELAY_MS)
    const t = setInterval(poll, POLL_MS)
    return () => {
      clearTimeout(first)
      clearInterval(t)
    }
  }, [isMain])

  return null
}
