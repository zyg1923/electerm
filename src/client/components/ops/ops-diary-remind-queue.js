/**
 * Shared diary remind toast queue.
 * Check-in / unsynced / period-end all share one bottom-right slot:
 * only one visible; others wait until the current toast is closed.
 *
 * Lower `priority` number = shown earlier (check-in before unsynced).
 */

import { notification } from '../common/notification'

/** One shared notification key for all diary reminds */
export const DIARY_REMIND_TOAST_KEY = 'ops-diary-remind-shared'

export const DIARY_REMIND_PRIORITY = {
  checkin: 10,
  period: 20,
  /** Daily status: 没有写日报 / 没有同步 / 没有审批（三者只弹一种） */
  unsyncedDaily: 30
}

/** @type {{ id: string, kind: string, priority: number, paint: Function }[]} */
const queue = []

/** @type {{ id: string, kind: string, priority: number, paint: Function } | null} */
let active = null

function sortQueue () {
  queue.sort((a, b) => (a.priority - b.priority) || String(a.id).localeCompare(String(b.id)))
}

export function isDiaryRemindBusy () {
  return !!(active || notification.has?.(DIARY_REMIND_TOAST_KEY))
}

export function getDiaryRemindQueueLength () {
  return queue.length
}

export function clearDiaryRemindQueue () {
  queue.length = 0
}

/**
 * @param {{ id: string, kind: string, priority?: number, paint: (api: { close: Function, queueLength: number }) => void }} item
 * @returns {'shown'|'queued'|'skipped'}
 */
export function enqueueDiaryRemind (item) {
  if (!item?.id || typeof item.paint !== 'function') return 'skipped'
  const priority = Number(item.priority)
  const next = {
    id: String(item.id),
    kind: String(item.kind || 'remind'),
    priority: Number.isFinite(priority) ? priority : 100,
    paint: item.paint
  }
  if (active?.id === next.id) return 'skipped'
  if (queue.some(q => q.id === next.id)) return 'skipped'

  if (isDiaryRemindBusy()) {
    queue.push(next)
    sortQueue()
    return 'queued'
  }
  paintActive(next)
  return 'shown'
}

function paintActive (item) {
  active = item
  try {
    item.paint({
      close: closeActiveDiaryRemind,
      queueLength: queue.length,
      toastKey: DIARY_REMIND_TOAST_KEY
    })
  } catch (e) {
    console.error('[diary-remind-queue] paint failed', e)
    active = null
    flushDiaryRemindQueue()
  }
}

export function flushDiaryRemindQueue () {
  if (active) return
  if (notification.has?.(DIARY_REMIND_TOAST_KEY)) return
  sortQueue()
  const next = queue.shift()
  if (!next) return
  paintActive(next)
}

/**
 * Close current shared toast (triggers onClose → flush).
 * Use after button actions.
 */
export function closeActiveDiaryRemind () {
  if (notification.has?.(DIARY_REMIND_TOAST_KEY)) {
    notification.destroy(DIARY_REMIND_TOAST_KEY)
    return
  }
  active = null
  flushDiaryRemindQueue()
}

/** Call from notification onClose (after destroy already removed the toast). */
export function onDiaryRemindToastClosed () {
  active = null
  flushDiaryRemindQueue()
}

export function isActiveDiaryRemindKind (kind) {
  return active?.kind === kind
}

export function getActiveDiaryRemindId () {
  return active?.id || ''
}
