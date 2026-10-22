/**
 * ESC close priority:
 * 1) submenu / select / picker / notification (二级)
 * 2) topmost antd / custom modal
 * 3) registered float-window / modal stack
 */

const modalStack = []

function isDisplayed (el) {
  if (!el) return false
  if (el.getClientRects && !el.getClientRects().length) return false
  const st = window.getComputedStyle(el)
  if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0) {
    return false
  }
  if (el.classList.contains('ant-dropdown-hidden')) return false
  if (el.classList.contains('ant-select-dropdown-hidden')) return false
  if (el.classList.contains('ant-picker-dropdown-hidden')) return false
  if (el.classList.contains('ant-popover-hidden')) return false
  if (el.classList.contains('ant-slide-up-leave') || el.classList.contains('ant-slide-up-leave-active')) {
    return false
  }
  return true
}

function queryVisible (selector) {
  return [...document.querySelectorAll(selector)].filter(isDisplayed)
}

function dismissByOutsidePointer () {
  document.dispatchEvent(new MouseEvent('mousedown', {
    bubbles: true,
    cancelable: true,
    view: window,
    clientX: 0,
    clientY: 0
  }))
  document.dispatchEvent(new MouseEvent('mouseup', {
    bubbles: true,
    cancelable: true,
    view: window,
    clientX: 0,
    clientY: 0
  }))
}

function stepBackPickerPanel () {
  const nested = queryVisible(
    '.ant-picker-decade-panel, .ant-picker-year-panel, .ant-picker-month-panel'
  )
  if (!nested.length) return false

  const dropdown = nested[nested.length - 1].closest('.ant-picker-dropdown')
  const viewBtns = dropdown
    ? [...dropdown.querySelectorAll('.ant-picker-header-view button')].filter(isDisplayed)
    : []
  if (viewBtns.length) {
    const btn = viewBtns[viewBtns.length - 1]
    btn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }))
    const still = queryVisible(
      '.ant-picker-decade-panel, .ant-picker-year-panel, .ant-picker-month-panel'
    )
    if (!still.length) return true
  }

  document.activeElement?.blur?.()
  dismissByOutsidePointer()
  return true
}

/** Close topmost app notification (打卡提醒等) */
function closeTopNotification () {
  const items = queryVisible('.notification-container .notification')
  if (!items.length) return false
  const top = items[items.length - 1]
  const closeBtn = top.querySelector('.notification-close')
  if (closeBtn) {
    closeBtn.click()
    return true
  }
  top.remove()
  return true
}

/** Close topmost antd / custom modal without touching float-window */
function closeTopDomModal () {
  const antWraps = queryVisible('.ant-modal-wrap')
  if (antWraps.length) {
    const top = antWraps[antWraps.length - 1]
    const closeBtn = top.querySelector('.ant-modal-close')
    if (closeBtn) {
      closeBtn.click()
      return true
    }
    // trigger cancel via mask click simulation on wrap's close
    const cancel = top.querySelector('.ant-modal-footer .ant-btn:not(.ant-btn-primary)')
    if (cancel) {
      cancel.click()
      return true
    }
  }

  const customWraps = queryVisible('.custom-modal-wrap')
  if (customWraps.length) {
    const top = customWraps[customWraps.length - 1]
    const closeBtn = top.querySelector('.custom-modal-close, .anticon-close')
    if (closeBtn) {
      closeBtn.click()
      return true
    }
  }
  return false
}

/**
 * Close the deepest secondary UI layer if any.
 * @returns {boolean} true if something was closed
 */
export function closeTopSecondaryOverlay () {
  const openSubs = queryVisible('.ant-dropdown-menu-submenu-open, .ant-menu-submenu-open')
  if (openSubs.length) {
    const last = openSubs[openSubs.length - 1]
    last.classList.remove('ant-dropdown-menu-submenu-open', 'ant-menu-submenu-open')
    const popups = queryVisible(
      '.ant-dropdown-menu-submenu-popup, .ant-menu-submenu-popup'
    )
    if (popups.length) {
      const topPopup = popups[popups.length - 1]
      topPopup.style.display = 'none'
      topPopup.classList.add('ant-dropdown-hidden')
    }
    last.dispatchEvent(new MouseEvent('mouseleave', { bubbles: true }))
    return true
  }

  if (stepBackPickerPanel()) return true

  if (queryVisible('.ant-select-dropdown').length) {
    const openSel = document.querySelector('.ant-select-open, .ant-select-focused')
    openSel?.querySelector('input')?.blur()
    document.activeElement?.blur?.()
    dismissByOutsidePointer()
    return true
  }

  if (queryVisible('.ant-picker-dropdown').length) {
    document.activeElement?.blur?.()
    dismissByOutsidePointer()
    return true
  }

  if (queryVisible('.ant-dropdown').length) {
    dismissByOutsidePointer()
    return true
  }

  if (queryVisible('.ant-popover').length) {
    dismissByOutsidePointer()
    return true
  }

  // 打卡提醒等通知弹层：先于运维中心关闭
  if (closeTopNotification()) return true

  return false
}

export function hasSecondaryOverlay () {
  return !!(
    queryVisible('.ant-dropdown-menu-submenu-open, .ant-menu-submenu-open').length ||
    queryVisible('.ant-picker-decade-panel, .ant-picker-year-panel, .ant-picker-month-panel').length ||
    queryVisible('.ant-select-dropdown').length ||
    queryVisible('.ant-picker-dropdown').length ||
    queryVisible('.ant-dropdown').length ||
    queryVisible('.ant-popover').length ||
    queryVisible('.notification-container .notification').length ||
    queryVisible('.ant-modal-wrap').length ||
    queryVisible('.custom-modal-wrap').length
  )
}

export function registerEscModal ({ id, zIndex = 1000, onCancel }) {
  const entry = { id, zIndex: Number(zIndex) || 1000, onCancel }
  modalStack.push(entry)
  return () => {
    const idx = modalStack.indexOf(entry)
    if (idx >= 0) modalStack.splice(idx, 1)
  }
}

export function closeTopEscModal () {
  // DOM 上的 Modal（antd 打卡设置等）优先于 FloatWindow 栈
  if (closeTopDomModal()) return true

  if (!modalStack.length) return false
  let top = modalStack[0]
  for (const m of modalStack) {
    if (m.zIndex >= top.zIndex) top = m
  }
  if (typeof top.onCancel === 'function') {
    top.onCancel()
    return true
  }
  return false
}

let bound = false

function onGlobalEsc (e) {
  if (e.key !== 'Escape') return
  if (e.defaultPrevented) return

  if (closeTopSecondaryOverlay()) {
    e.preventDefault()
    e.stopPropagation()
    if (typeof e.stopImmediatePropagation === 'function') {
      e.stopImmediatePropagation()
    }
    return
  }

  if (closeTopEscModal()) {
    e.preventDefault()
    e.stopPropagation()
    if (typeof e.stopImmediatePropagation === 'function') {
      e.stopImmediatePropagation()
    }
  }
}

/** Install once: capture-phase ESC interceptor for the whole app. */
export function ensureEscLayer () {
  if (bound || typeof document === 'undefined') return
  bound = true
  document.addEventListener('keydown', onGlobalEsc, true)
}
