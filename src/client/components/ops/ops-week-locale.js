/**
 * Force calendar / date-picker weeks to start on Sunday.
 */

import dayjs from 'dayjs'
import updateLocale from 'dayjs/plugin/updateLocale'
import 'dayjs/locale/zh-cn'
import calendarZhCN from 'antd/es/calendar/locale/zh_CN'
import datePickerZhCN from 'antd/es/date-picker/locale/zh_CN'

dayjs.extend(updateLocale)

let applied = false

export function ensureSundayWeekStart () {
  if (applied) return
  dayjs.updateLocale('zh-cn', { weekStart: 0 })
  dayjs.locale('zh-cn')
  applied = true
}

ensureSundayWeekStart()

const SHORT_WEEK_DAYS = ['日', '一', '二', '三', '四', '五', '六']
const WEEK_DAYS = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六']

function withSundayWeek (base) {
  const lang = {
    ...(base?.lang || {}),
    shortWeekDays: SHORT_WEEK_DAYS,
    weekDays: WEEK_DAYS
  }
  return {
    ...base,
    lang
  }
}

export const calendarLocaleSunday = withSundayWeek(calendarZhCN)
export const datePickerLocaleSunday = withSundayWeek(datePickerZhCN)
