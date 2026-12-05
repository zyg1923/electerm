/**
 * Global host for timed diary reminders (poll + toast).
 */

import { useEffect } from 'react'
import { Button, Space } from 'antd'
import { notification } from '../common/notification'
import { isStandaloneOpsWindow } from '../../common/standalone-ops'
import {
  disableTimedRemind,
  listDueTimedReminds,
  markTimedRemindFired,
  muteTimedRemindToday,
  snoozeTimedRemind,
  formatRemindAt
} from './ops-diary-timed-remind'

const POLL_MS = 15000
const KEY_PREFIX = 'ops-diary-timed-remind:'

function toastKey (id) {
  return KEY_PREFIX + id
}

function showDueRemind (row) {
  const key = toastKey(row.id)
  if (notification.has?.(key)) return
  markTimedRemindFired(row.id)
  notification.warning({
    title: row.title || '定时提醒',
    duration: 0,
    placement: 'bottom-right',
    key,
    description: (
      <div>
        <div style={{ marginBottom: 6, opacity: 0.75, fontSize: 12 }}>
          {formatRemindAt(row.remindAt)}
        </div>
        <div style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
          {row.content || '（无内容）'}
        </div>
        <Space size='small' wrap className='mg1t'>
          <Button
            size='small'
            type='primary'
            onClick={() => notification.destroy(key)}
          >
            知道了
          </Button>
          <Button
            size='small'
            onClick={() => {
              muteTimedRemindToday(row.id)
              notification.destroy(key)
            }}
          >
            今日不再提醒
          </Button>
          <Button
            size='small'
            onClick={() => {
              snoozeTimedRemind(row.id, 30 * 60 * 1000)
              notification.destroy(key)
            }}
          >
            半小时后再说
          </Button>
          <Button
            size='small'
            onClick={() => {
              snoozeTimedRemind(row.id, 60 * 60 * 1000)
              notification.destroy(key)
            }}
          >
            一小时后再说
          </Button>
          <Button
            size='small'
            danger
            onClick={() => {
              disableTimedRemind(row.id)
              notification.destroy(key)
            }}
          >
            关闭此提醒
          </Button>
        </Space>
      </div>
    )
  })
}

function pollDue () {
  const due = listDueTimedReminds()
  for (const row of due) showDueRemind(row)
}

export default function OpsDiaryTimedRemindHost () {
  const isMain = !isStandaloneOpsWindow()

  useEffect(() => {
    if (!isMain) return undefined
    pollDue()
    const t = setInterval(pollDue, POLL_MS)
    return () => clearInterval(t)
  }, [isMain])

  return null
}
