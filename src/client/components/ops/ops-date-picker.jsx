/**
 * DatePicker / RangePicker with zh locale and year/month quick jump.
 */

import { useEffect, useState } from 'react'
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

export function OpsDatePicker ({
  value,
  onChange,
  locale = datePickerLocaleSunday,
  panelRender,
  ...rest
}) {
  const [pickerValue, setPickerValue] = useState(() => value || dayjs())

  useEffect(() => {
    if (value && value.isValid?.()) setPickerValue(value)
  }, [value])

  return (
    <DatePicker
      {...rest}
      locale={locale}
      value={value}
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

export function OpsRangePicker ({
  value,
  onChange,
  locale = datePickerLocaleSunday,
  panelRender,
  ...rest
}) {
  const [pickerValue, setPickerValue] = useState(() => value?.[0] || dayjs())

  useEffect(() => {
    if (value?.[0]?.isValid?.()) setPickerValue(value[0])
  }, [value])

  return (
    <AntRangePicker
      {...rest}
      locale={locale}
      value={value}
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
