/**
 * common error handler
 */

import { notification } from '../components/common/notification'

const recentErrors = new Map()
const ERROR_DEDUP_MS = 8000

export default (e) => {
  const { message = 'error', stack } = e
  const key = String(message)
  const last = recentErrors.get(key) || 0
  if (Date.now() - last < ERROR_DEDUP_MS) {
    return
  }
  recentErrors.set(key, Date.now())
  console.error(e)
  const description = (
    <div
      className='common-err-desc'
      title={stack}
    >
      {stack}
    </div>
  )
  notification.error({
    message,
    description,
    duration: 55
  })
}
