/**
 * Simple modal component without animation
 * Replaces antd Modal for better performance
 */

import { CloseOutlined } from '@ant-design/icons'
import classnames from 'classnames'
import React, { useEffect, useId } from 'react'
import { createRoot } from 'react-dom/client'
import { ensureEscLayer, registerEscModal } from '../../common/esc-layer'
import './modal.styl'

export default function Modal (props) {
  const {
    open,
    title,
    width = 520,
    zIndex = 1000,
    className,
    wrapClassName,
    children,
    footer,
    maskClosable = true,
    onCancel
  } = props
  const reactId = useId()

  function handleMaskClick (e) {
    if (e.target === e.currentTarget && maskClosable && onCancel) {
      onCancel()
    }
  }

  function handleClose () {
    if (onCancel) {
      onCancel()
    }
  }

  useEffect(() => {
    ensureEscLayer()
  }, [])

  useEffect(() => {
    if (!open || !onCancel) return undefined
    return registerEscModal({
      id: `modal-${reactId}`,
      zIndex,
      onCancel
    })
  }, [open, onCancel, zIndex, reactId])

  if (!open) {
    return null
  }

  const modalStyle = {
    zIndex
  }

  const contentStyle = {
    width: typeof width === 'number' ? `${width}px` : width
  }

  const cls = classnames(
    'custom-modal-wrap',
    wrapClassName,
    className
  )

  return (
    <div className={cls} style={modalStyle}>
      <div
        className='custom-modal-mask'
        onClick={handleMaskClick}
      />
      <div className='custom-modal-container' onClick={handleMaskClick}>
        <div
          className='custom-modal-content'
          style={contentStyle}
          onClick={e => e.stopPropagation()}
        >
          {title && (
            <div className='custom-modal-header'>
              <div className='custom-modal-title'>{title}</div>
              <button
                type='button'
                className='custom-modal-close'
                onClick={handleClose}
              >
                <CloseOutlined />
              </button>
            </div>
          )}
          <div className='custom-modal-body'>
            {children}
          </div>
          {footer !== null && footer !== undefined && (
            <div className='custom-modal-footer'>
              {footer}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

Modal.displayName = 'Modal'

function createModalInstance (type, options) {
  const {
    title,
    content,
    okText = '确定',
    cancelText = '取消',
    onOk,
    onCancel,
    ...rest
  } = options

  const container = document.createElement('div')
  document.body.appendChild(container)

  const root = createRoot(container)
  let closed = false

  const destroy = () => {
    if (closed) return
    closed = true
    document.removeEventListener('keydown', onKeyDown, true)
    if (root && container && container.parentNode) {
      root.unmount()
      document.body.removeChild(container)
    }
  }

  const handleOk = () => {
    if (closed) return
    const cb = onOk
    // Close first so a slow/hanging onOk (e.g. sync clipboard IPC) cannot
    // leave the dialog stuck open.
    destroy()
    if (cb) {
      try {
        Promise.resolve(cb()).catch(err => {
          console.error('[Modal.confirm] onOk failed:', err)
        })
      } catch (err) {
        console.error('[Modal.confirm] onOk threw:', err)
      }
    }
  }

  const handleCancel = () => {
    if (closed) return
    const cb = onCancel
    destroy()
    if (cb) {
      try {
        cb()
      } catch (err) {
        console.error('[Modal.confirm] onCancel threw:', err)
      }
    }
  }

  const hasCancel = type === 'confirm'

  // Enter confirms when the dialog says so. The terminal keeps a hidden
  // textarea focused, so "any textarea" must not block the shortcut — only
  // an input that actually lives inside this dialog.
  const enterConfirm = !!options.enterConfirm
  const typingInDialog = (ev) => {
    const el = ev.target
    if (!el || !container.contains(el)) return false
    const tag = el.tagName
    return tag === 'TEXTAREA' || tag === 'INPUT' || tag === 'SELECT' || el.isContentEditable
  }
  const onKeyDown = (ev) => {
    if (closed || ev.key !== 'Enter' || ev.isComposing) return
    const typing = typingInDialog(ev)
    const modified = ev.ctrlKey || ev.metaKey
    if (type === 'confirm') {
      if (!enterConfirm && !modified) return
      if (typing && !modified) return
    } else if (typing && !modified) {
      return
    }
    ev.preventDefault()
    ev.stopPropagation()
    handleOk()
  }
  document.addEventListener('keydown', onKeyDown, true)

  const hotkeyHint = enterConfirm
    ? 'Esc 取消 · Enter 确认'
    : 'Esc 取消 · Ctrl+Enter 确认'
  const body = hasCancel
    ? (
      <div>
        <div>{content}</div>
        <div className='custom-modal-hotkey-hint'>{hotkeyHint}</div>
      </div>
      )
    : content

  const footer = (
    <div className='custom-modal-footer-buttons'>
      {hasCancel && (
        <button
          type='button'
          className='custom-modal-cancel-btn'
          onClick={handleCancel}
        >
          {cancelText}
        </button>
      )}
      <button
        type='button'
        className='custom-modal-ok-btn'
        onClick={handleOk}
      >
        {okText}
      </button>
    </div>
  )

  const handleDismiss = () => {
    if (hasCancel) {
      handleCancel()
      return
    }
    // info modal: Esc / mask / X — still run caller onCancel (e.g. clear timers)
    const cb = onCancel
    destroy()
    if (cb) {
      try {
        cb()
      } catch (err) {
        console.error('[Modal.info] onCancel threw:', err)
      }
    }
  }

  const modalProps = {
    ...rest,
    title,
    open: true,
    onCancel: handleDismiss,
    footer,
    children: body
  }

  root.render(<Modal {...modalProps} />)

  const update = (newOptions) => {
    const updatedOptions = { ...options, ...newOptions }
    const {
      title: newTitle,
      content: newContent,
      okText: newOkText = '确定',
      cancelText: newCancelText = '取消',
      onOk: newOnOk,
      onCancel: newOnCancel,
      ...newRest
    } = updatedOptions

    const newHandleOk = () => {
      if (closed) return
      const cb = newOnOk
      destroy()
      if (cb) {
        try {
          Promise.resolve(cb()).catch(err => {
            console.error('[Modal.confirm] onOk failed:', err)
          })
        } catch (err) {
          console.error('[Modal.confirm] onOk threw:', err)
        }
      }
    }

    const newHandleCancel = () => {
      if (closed) return
      const cb = newOnCancel
      destroy()
      if (cb) {
        try {
          cb()
        } catch (err) {
          console.error('[Modal.confirm] onCancel threw:', err)
        }
      }
    }

    const newBody = hasCancel
      ? (
        <div>
          <div>{newContent}</div>
          <div className='custom-modal-hotkey-hint'>{hotkeyHint}</div>
        </div>
        )
      : newContent

    const newFooter = (
      <div className='custom-modal-footer-buttons'>
        {hasCancel && (
          <button
            type='button'
            className='custom-modal-cancel-btn'
            onClick={newHandleCancel}
          >
            {newCancelText}
          </button>
        )}
        <button
          type='button'
          className='custom-modal-ok-btn'
          onClick={newHandleOk}
        >
          {newOkText}
        </button>
      </div>
    )

    const newHandleDismiss = () => {
      if (hasCancel) {
        newHandleCancel()
        return
      }
      const cb = newOnCancel
      destroy()
      if (cb) {
        try {
          cb()
        } catch (err) {
          console.error('[Modal.info] onCancel threw:', err)
        }
      }
    }

    const newModalProps = {
      ...newRest,
      title: newTitle,
      open: true,
      onCancel: newHandleDismiss,
      footer: newFooter,
      children: newBody
    }

    root.render(<Modal {...newModalProps} />)
  }

  return {
    destroy,
    update
  }
}

Modal.info = (options) => {
  return createModalInstance('info', options)
}

Modal.confirm = (options) => {
  return createModalInstance('confirm', options)
}
