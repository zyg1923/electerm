/**
 * Period-end diary missing reminder host (week/month/season/year).
 */

import { useEffect, useState } from 'react'
import { Button, Space } from 'antd'
import { notification } from '../common/notification'
import { isStandaloneOpsWindow } from '../../common/standalone-ops'
import { listDiaryEntries } from './ops-diary'
import {
  SCHEDULE_REMIND_KEY,
  getScheduleSettings,
  listDuePeriodReminds,
  markPeriodRemindFired,
  muteScheduleRemindToday
} from './ops-diary-schedule'
import {
  openDiaryCenter,
  reconcileUnsyncedDiaries,
  reportSupplementResult,
  supplementPeriodDiaries
} from './ops-diary-sync'

const POLL_MS = 20000

function entriesMapFromStore () {
  const m = new Map()
  for (const e of listDiaryEntries()) {
    if (!e?.date) continue
    if (!m.has(e.date)) m.set(e.date, [])
    m.get(e.date).push(e)
  }
  return m
}

function PeriodRemindActions ({ item, notifKey }) {
  const [loading, setLoading] = useState(false)
  return (
    <Space size='small' wrap className='mg1t'>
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
            notification.destroy(notifKey)
          } catch (e) {
            console.error(e)
          } finally {
            setLoading(false)
          }
        }}
      >
        一键补充并同步未传
      </Button>
      <Button size='small' onClick={() => notification.destroy(notifKey)}>
        知道了
      </Button>
      <Button
        size='small'
        onClick={() => {
          muteScheduleRemindToday()
          notification.destroy(notifKey)
        }}
      >
        今日不再提醒
      </Button>
    </Space>
  )
}

function showPeriodToast (item) {
  const key = `${SCHEDULE_REMIND_KEY}:${item.period}`
  if (notification.has?.(key)) return
  markPeriodRemindFired(item.period, item.fireKey)
  notification.warning({
    title: `${item.label}日报汇总提醒`,
    duration: 0,
    placement: 'bottom-left',
    key,
    description: (
      <div>
        <div style={{ marginBottom: 6, fontSize: 12, opacity: 0.75 }}>
          统计区间 {item.range.from} ~ {item.range.to}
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
        <PeriodRemindActions item={item} notifKey={key} />
      </div>
    )
  })
}

function poll () {
  const settings = getScheduleSettings()
  if (!settings.enabled) return
  // quietly match local unsynced rows against workbench history
  reconcileUnsyncedDiaries({ limit: 3 }).catch(() => {})
  const due = listDuePeriodReminds(entriesMapFromStore(), Date.now(), settings)
  for (const item of due) showPeriodToast(item)
}

export default function OpsDiaryScheduleHost () {
  const isMain = !isStandaloneOpsWindow()

  useEffect(() => {
    if (!isMain) return undefined
    poll()
    const t = setInterval(poll, POLL_MS)
    return () => clearInterval(t)
  }, [isMain])

  return null
}
