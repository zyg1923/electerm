/**
 * Global check-in / diary remind host.
 * Mounted in the main window (and standalone ops window) so reminders do not
 * depend on the diary panel being open. Closing in one window closes the other.
 */

import { useEffect, useState } from 'react'
import { Button, Radio, Select, message } from 'antd'
import dayjs from 'dayjs'
import { notification } from '../common/notification'
import { OpsDatePicker } from './ops-date-picker'
import { listDiaryEntries } from './ops-diary'
import { toDateKey } from './ops-diary-calendar'
import { getScheduleSettings, isDiaryWorkday } from './ops-diary-schedule'
import { refsStatic } from '../common/ref'
import { isStandaloneOpsWindow } from '../../common/standalone-ops'
import { getItem, setItem } from '../../common/safe-local-storage'
import {
  CHECKIN_REMIND_KEY,
  CHECKIN_SNOOZE_OPTIONS,
  CHECKIN_SYNC_CHANNEL,
  formatCheckinTime,
  formatRemindDateTime,
  getCheckinSettings,
  getPastDueHint,
  markCheckinFired,
  muteCheckinToday,
  saveCheckinSettings,
  shouldShowCheckinRemind,
  snoozeCheckin,
  snoozeCheckinUntilTime
} from './ops-diary-checkin'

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

function defaultCustomDateKey () {
  const s = getCheckinSettings()
  if (s.lastCustomDate) return s.lastCustomDate
  return toDateKey(new Date())
}

function openSyncChannel () {
  try {
    return typeof BroadcastChannel !== 'undefined'
      ? new BroadcastChannel(CHECKIN_SYNC_CHANNEL)
      : null
  } catch {
    return null
  }
}

function broadcastCheckin (msg) {
  const ch = openSyncChannel()
  if (!ch) return
  try {
    ch.postMessage(msg)
  } catch {
    // ignore
  }
  try { ch.close() } catch {
    // ignore
  }
}

function CheckinRemindBody ({
  tip,
  customTimeRef,
  lastSnoozeMinutes,
  onQuickWrite,
  onMuteToday,
  onSnoozePreset,
  onSnoozeCustom,
  onDisable
}) {
  const settings = getCheckinSettings()
  const [snoozeMode, setSnoozeMode] = useState(
    settings.lastCustomDate && !settings.lastChoiceDate
      ? 'custom'
      : 'preset'
  )
  const [customDate, setCustomDate] = useState(() => dayjs(defaultCustomDateKey()))
  const [customHour, setCustomHour] = useState(() => (
    customTimeRef.current.hour ?? settings.lastCustomHour
  ))
  const [customMinute, setCustomMinute] = useState(() => (
    customTimeRef.current.minute ?? settings.lastCustomMinute
  ))
  const presetOn = snoozeMode === 'preset'
  const customOn = snoozeMode === 'custom'
  const customTarget = customDate
    .hour(customHour)
    .minute(customMinute)
    .second(0)
  const customPast = customTarget.valueOf() <= Date.now()

  return (
    <div className='ops-diary-checkin-remind'>
      <div className='ops-diary-checkin-remind-tip'>{tip}</div>
      <div className='ops-diary-checkin-remind-actions'>
        <Button type='primary' size='small' onClick={onQuickWrite}>
          快速写日志
        </Button>
        <Button size='small' onClick={onMuteToday}>
          今日不再提醒
        </Button>
      </div>
      <div className='ops-diary-checkin-remind-mode'>
        <Radio.Group
          size='small'
          value={snoozeMode}
          onChange={e => setSnoozeMode(e.target.value)}
          optionType='button'
          buttonStyle='solid'
          options={[
            { label: '稍后提醒', value: 'preset' },
            { label: '自定义时间', value: 'custom' }
          ]}
        />
      </div>
      <div className={'ops-diary-checkin-remind-block' + (presetOn ? '' : ' is-off')}>
        <div className='ops-diary-checkin-remind-actions'>
          {CHECKIN_SNOOZE_OPTIONS.map(opt => (
            <Button
              key={opt.minutes}
              size='small'
              type={opt.minutes === lastSnoozeMinutes ? 'primary' : 'default'}
              disabled={!presetOn}
              onClick={() => onSnoozePreset(opt.minutes)}
            >
              {opt.label}
              {opt.minutes === lastSnoozeMinutes ? ' ·上次' : ''}
            </Button>
          ))}
        </div>
      </div>
      <div className={'ops-diary-checkin-remind-block' + (customOn ? '' : ' is-off')}>
        <div className='ops-diary-checkin-remind-custom'>
          <OpsDatePicker
            size='small'
            style={{ width: 132 }}
            value={customDate}
            disabled={!customOn}
            allowClear={false}
            onChange={d => {
              if (d) setCustomDate(d)
            }}
          />
          <Select
            size='small'
            style={{ width: 88 }}
            value={customHour}
            disabled={!customOn}
            options={CHECKIN_HOUR_OPTIONS}
            getPopupContainer={popupToBody}
            classNames={{ popup: { root: 'ops-diary-checkin-select-dropdown' } }}
            dropdownStyle={CHECKIN_DROPDOWN_STYLE}
            listHeight={220}
            popupMatchSelectWidth={false}
            onChange={hour => {
              const h = Number(hour) || 0
              setCustomHour(h)
              customTimeRef.current = { ...customTimeRef.current, hour: h }
            }}
          />
          <Select
            size='small'
            style={{ width: 88 }}
            value={customMinute}
            disabled={!customOn}
            options={CHECKIN_MINUTE_OPTIONS}
            getPopupContainer={popupToBody}
            classNames={{ popup: { root: 'ops-diary-checkin-select-dropdown' } }}
            dropdownStyle={CHECKIN_DROPDOWN_STYLE}
            listHeight={220}
            popupMatchSelectWidth={false}
            onChange={minute => {
              const m = Number(minute) || 0
              setCustomMinute(m)
              customTimeRef.current = { ...customTimeRef.current, minute: m }
            }}
          />
          <Button
            size='small'
            type='primary'
            disabled={!customOn || customPast}
            onClick={() => onSnoozeCustom({
              hour: customHour,
              minute: customMinute,
              dateKey: customDate.format('YYYY-MM-DD')
            })}
          >
            设定
          </Button>
        </div>
        {customOn && customPast
          ? (
            <div className='ops-diary-checkin-remind-warn'>
              该时间已过，请改到更晚或选次日（例如次日 07:00）
            </div>
            )
          : null}
      </div>
      <div className='ops-diary-checkin-remind-actions'>
        <Button size='small' danger onClick={onDisable}>
          关闭打卡提醒
        </Button>
      </div>
    </div>
  )
}

function closeCheckinRemind (broadcast = true) {
  notification.destroy(CHECKIN_REMIND_KEY, { silent: true })
  if (broadcast) {
    broadcastCheckin({ type: 'close', key: CHECKIN_REMIND_KEY })
  }
}

function requestQuickWrite (dateKey) {
  const store = window.store
  if (!store) return
  store.opsDiaryQuickWriteRequest = {
    date: dateKey || toDateKey(new Date()),
    id: Date.now()
  }
  store.openOpsCenter?.('diary')
}

function paintCheckinRemind ({ force = false, mirror = false } = {}) {
  const settings = getCheckinSettings()
  const today = toDateKey(new Date())
  const wroteToday = (listDiaryEntries() || []).some(e => e.date === today)
  const pastHint = getPastDueHint(settings)
  const scheduleText = formatCheckinTime(settings)
  const isWorkday = isDiaryWorkday(today, getScheduleSettings())
  const customTimeRef = {
    current: {
      hour: settings.lastCustomHour,
      minute: settings.lastCustomMinute
    }
  }

  // silent: avoid onClose → broadcast close → fight with the new toast
  notification.destroy(CHECKIN_REMIND_KEY, { silent: true })
  notification.info({
    message: '打卡日志提醒',
    duration: 0,
    key: CHECKIN_REMIND_KEY,
    onClose: () => {
      // X button: mark handled so poll will not immediately reopen
      markCheckinFired()
      broadcastCheckin({ type: 'close', key: CHECKIN_REMIND_KEY })
    },
    description: (
      <CheckinRemindBody
        tip={
          (!isWorkday
            ? `今天是休息日（与日报班制一致），正常不会提醒打卡；以下为预览。\n`
            : '') +
          (wroteToday
            ? `今天已有日志。当前设定工作日 ${scheduleText} 提醒，也可继续补记。`
            : `到点了（当前设定工作日 ${scheduleText}）：写一条今天的运维日志吧。`) +
          (pastHint ? `\n${pastHint}` : '')
        }
        customTimeRef={customTimeRef}
        lastSnoozeMinutes={settings.lastSnoozeMinutes}
        onQuickWrite={() => {
          markCheckinFired()
          closeCheckinRemind(true)
          requestQuickWrite(today)
        }}
        onMuteToday={() => {
          muteCheckinToday()
          closeCheckinRemind(true)
          message.success('今日不再提醒')
        }}
        onSnoozePreset={(minutes) => {
          const next = snoozeCheckin(minutes)
          closeCheckinRemind(true)
          message.success(`将在 ${formatRemindDateTime(next.snoozeUntil)} 再提醒`)
        }}
        onSnoozeCustom={({ hour, minute, dateKey }) => {
          const next = snoozeCheckinUntilTime({ hour, minute, dateKey })
          closeCheckinRemind(true)
          message.success(`将在 ${formatRemindDateTime(next.snoozeUntil)} 再提醒`)
        }}
        onDisable={() => {
          saveCheckinSettings({ enabled: false })
          closeCheckinRemind(true)
          message.success('已关闭打卡提醒，可在「打卡提醒」里重新打开')
        }}
      />
    )
  })

  // Only the originating (main) show notifies the other window — mirrors must not echo
  if (!mirror && !force) {
    broadcastCheckin({ type: 'show', key: CHECKIN_REMIND_KEY })
  }
}

export function showCheckinRemindNotification (force = false) {
  if (!shouldShowCheckinRemind({ force })) return false

  // Already visible in this window — do not destroy/recreate (that felt like "关不掉")
  if (notification.has?.(CHECKIN_REMIND_KEY)) return false

  // Short lock: avoid main + ops center both painting the same toast
  if (!force) {
    try {
      const lockKey = 'ops-diary-checkin-show-lock'
      const now = Date.now()
      const prev = Number(getItem(lockKey) || 0)
      if (now - prev < 2500) return false
      setItem(lockKey, String(now))
    } catch {
      // ignore
    }
    markCheckinFired()
  }

  paintCheckinRemind({ force, mirror: false })
  return true
}

/** Other window mirrors an already-shown toast; never re-broadcasts. */
function mirrorCheckinRemindNotification () {
  paintCheckinRemind({ force: true, mirror: true })
}

export default function OpsDiaryCheckinHost () {
  // Main window owns polling + preview API; ops standalone window only
  // mirrors close so dismissing in either place clears both.
  const isMain = !isStandaloneOpsWindow()

  useEffect(() => {
    if (!isMain) return undefined
    refsStatic.add('ops-checkin-host', {
      preview: () => showCheckinRemindNotification(true),
      show: () => showCheckinRemindNotification(false),
      close: () => closeCheckinRemind(true)
    })
    return () => {
      refsStatic.remove('ops-checkin-host')
    }
  }, [isMain])

  useEffect(() => {
    const ch = openSyncChannel()
    if (!ch) return undefined
    ch.onmessage = (ev) => {
      const data = ev?.data
      if (!data || data.key !== CHECKIN_REMIND_KEY) return
      if (data.type === 'close') {
        // silent: do not re-broadcast onClose
        notification.destroy(CHECKIN_REMIND_KEY, { silent: true })
      } else if (data.type === 'show' && !isMain) {
        if (!notification.has?.(CHECKIN_REMIND_KEY)) {
          mirrorCheckinRemindNotification()
        }
      }
    }
    return () => {
      try { ch.close() } catch {
        // ignore
      }
    }
  }, [isMain])

  useEffect(() => {
    if (!isMain) return undefined
    const tick = () => showCheckinRemindNotification(false)
    const pollTimer = setInterval(tick, 30000)
    const first = setTimeout(tick, 1200)
    return () => {
      clearInterval(pollTimer)
      clearTimeout(first)
    }
  }, [isMain])

  return null
}

export { closeCheckinRemind }
