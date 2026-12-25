/**
 * DatePicker / RangePicker with zh locale and year/month quick jump.
 */

import { useEffect, useRef, useState } from 'react'
import { DatePicker, Select } from 'antd'
import dayjs from 'dayjs'
import { datePickerLocaleSunday, ensureSundayWeekStart } from './ops-week-locale'

ensureSundayWeekStart()

const { RangePicker: AntRangePicker } = DatePicker

function yearOptions (centerYear) {
  const y = Number(centerYear) || dayjs().year()
  return Array.from({ length: 21 }, (_, i) => {
    const value = y - 10 + i
    return { value, label: `${value}年` }
  })
}

const MONTH_OPTIONS = Array.from({ length: 12 }, (_, i) => ({
  value: i,
  label: `${i + 1}月`
}))

function YmBar ({ value, onJump }) {
  const d = value && value.isValid?.() ? value : dayjs()
  return (
    <div className='ops-picker-ym-bar'>
      <Select
        size='small'
        style={{ width: 96 }}
        value={d.year()}
        options={yearOptions(d.year())}
        popupMatchSelectWidth={false}
        listHeight={240}
        getPopupContainer={() => document.body}
        onChange={y => onJump(d.year(y))}
      />
      <Select
        size='small'
        style={{ width: 76 }}
        value={d.month()}
        options={MONTH_OPTIONS}
        popupMatchSelectWidth={false}
        getPopupContainer={() => document.body}
        onChange={m => onJump(d.month(m))}
      />
    </div>
  )
}

function dateTimeKey (d, withTime) {
  if (!d?.isValid?.()) return ''
  return withTime ? d.format('YYYY-MM-DD HH:mm') : d.format('YYYY-MM-DD')
}

export function OpsDatePicker ({
  value,
  onChange,
  locale = datePickerLocaleSunday,
  panelRender,
  ...rest
}) {
  const withTime = !!rest.showTime
  const valueKey = dateTimeKey(value, withTime)
  // 稳定受控 value：父组件每次 dayjs(str) 新引用会让打开中的面板选中态被打回
  const [stableValue, setStableValue] = useState(() => value || null)
  const [pickerValue, setPickerValue] = useState(() => value || dayjs())

  useEffect(() => {
    if (!valueKey) {
      setStableValue(null)
      return
    }
    if (value && value.isValid?.()) {
      setStableValue(prev => (
        prev && dateTimeKey(prev, withTime) === valueKey ? prev : value
      ))
      setPickerValue(prev => (
        prev && dateTimeKey(prev, withTime) === valueKey ? prev : value
      ))
    }
  }, [valueKey, withTime])

  return (
    <DatePicker
      {...rest}
      locale={locale}
      value={stableValue}
      onChange={onChange}
      pickerValue={pickerValue}
      onPickerValueChange={setPickerValue}
      panelRender={(origin) => {
        const body = (
          <div className='ops-picker-with-ym'>
            <YmBar
              value={pickerValue}
              onJump={setPickerValue}
            />
            {origin}
          </div>
        )
        return panelRender ? panelRender(body) : body
      }}
    />
  )
}

/**
 * 加班起止专用：打开后用本地 draft 跟手点选；只有点「确定」才 onCommit。
 * 这样父级重渲染 / 时长回声改 valueStr 时，不会把面板里的时间打回去。
 */
export function OpsOtDateTimePicker ({
  valueStr,
  onCommit,
  style,
  ...rest
}) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState(null)
  const draftRef = useRef(null)
  const committed = valueStr ? dayjs(valueStr) : null
  const show = open ? draft : committed

  return (
    <OpsDatePicker
      {...rest}
      showTime={{ format: 'HH:mm', defaultOpenValue: committed || dayjs() }}
      format='YYYY-MM-DD HH:mm'
      style={style}
      open={open}
      value={show}
      onOpenChange={(next) => {
        if (next) {
          const init = valueStr ? dayjs(valueStr) : null
          draftRef.current = init
          setDraft(init)
          setOpen(true)
          return
        }
        setOpen(false)
        draftRef.current = null
        setDraft(null)
      }}
      onChange={(d) => {
        // 跟手更新本地 draft，先不写父级（避免时长联动把值打回）
        draftRef.current = d
        setDraft(d)
      }}
      onOk={(d) => {
        const final = (d && d.isValid?.() ? d : draftRef.current)
        if (final && final.isValid?.()) onCommit?.(final)
        setOpen(false)
        draftRef.current = null
        setDraft(null)
      }}
    />
  )
}

function rangeValueKey (value, withTime) {
  return `${dateTimeKey(value?.[0], withTime)}|${dateTimeKey(value?.[1], withTime)}`
}

export function OpsRangePicker ({
  value,
  onChange,
  locale = datePickerLocaleSunday,
  panelRender,
  ...rest
}) {
  const withTime = !!rest.showTime
  const valueKey = rangeValueKey(value, withTime)
  // 父组件每次 render 都会 new 一对 dayjs；引用一变，打开中的区间选择会被打回，onChange 也就发不出去
  const [stableValue, setStableValue] = useState(() => value || null)
  const [pickerValue, setPickerValue] = useState(() => value?.[0] || dayjs())
  const startKey = dateTimeKey(value?.[0], withTime)

  useEffect(() => {
    if (!value?.[0] || !value?.[1]) {
      setStableValue(value || null)
      return
    }
    setStableValue(prev => (
      rangeValueKey(prev, withTime) === valueKey ? prev : value
    ))
  }, [valueKey, withTime])

  useEffect(() => {
    if (value?.[0]?.isValid?.()) {
      const next = value[0]
      setPickerValue(prev => (
        prev && dateTimeKey(prev, withTime) === startKey ? prev : next
      ))
    }
  }, [startKey, withTime])

  return (
    <AntRangePicker
      {...rest}
      locale={locale}
      value={stableValue}
      onChange={onChange}
      pickerValue={pickerValue}
      onPickerValueChange={(next) => {
        const d = Array.isArray(next) ? next[0] : next
        if (d?.isValid?.()) setPickerValue(d)
      }}
      panelRender={(origin) => {
        const body = (
          <div className='ops-picker-with-ym'>
            <YmBar
              value={pickerValue}
              onJump={setPickerValue}
            />
            {origin}
          </div>
        )
        return panelRender ? panelRender(body) : body
      }}
    />
  )
}
