/**
 * 列表滚动活动标记（模块级，不走 React props）。
 * 缩略图等可据此延后读盘，避免滚动时用 setState 把整表重绘一遍。
 */

let scrolling = false
let idleTimer = null
const listeners = new Set()

export function noteSftpListScroll () {
  const was = scrolling
  scrolling = true
  if (!was) {
    listeners.forEach((fn) => {
      try { fn(true) } catch (e) {}
    })
  }
  clearTimeout(idleTimer)
  idleTimer = setTimeout(() => {
    scrolling = false
    listeners.forEach((fn) => {
      try { fn(false) } catch (e) {}
    })
  }, 160)
}

export function isSftpListScrolling () {
  return scrolling
}

export function subscribeSftpScrollActivity (fn) {
  if (typeof fn !== 'function') return () => {}
  listeners.add(fn)
  return () => listeners.delete(fn)
}
