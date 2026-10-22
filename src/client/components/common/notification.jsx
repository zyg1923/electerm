import React, { useState, useEffect, useRef } from 'react'
import { CloseOutlined, CopyOutlined } from '@ant-design/icons'
import classnames from 'classnames'
import generateId from '../../common/uid'
import { messageIcons } from '../../common/icon-helpers.jsx'
import { copy } from '../../common/clipboard'
import './notification.styl'

const notifications = []
const NOTIFICATION_EVENT = 'notification-update'

function getTextFromReactChildren (children) {
  if (typeof children === 'string' || typeof children === 'number') {
    return String(children)
  }
  if (React.isValidElement(children)) {
    return getTextFromReactChildren(children.props.children)
  }
  if (Array.isArray(children)) {
    return children.map(getTextFromReactChildren).join('\n')
  }
  return ''
}

function addNotification (notif) {
  notif.descriptions = notif.description ? [notif.description] : []
  if (notif.type === 'error') {
    const messageText = getTextFromReactChildren(notif.message)
    const existingIndex = notifications.findIndex(n =>
      n.type === 'error' &&
      getTextFromReactChildren(n.message) === messageText
    )
    if (existingIndex > -1) {
      const existing = notifications[existingIndex]
      existing.count = (existing.count || 1) + 1
      existing.descriptions.push(notif.description)
      window.dispatchEvent(new CustomEvent(NOTIFICATION_EVENT))
      return
    }
    notif.count = 1
  }
  notifications.push(notif)
  window.dispatchEvent(new CustomEvent(NOTIFICATION_EVENT))
}

function removeNotification (key, silent = false) {
  const index = notifications.findIndex(n => n.key === key)
  if (index > -1) {
    const [removed] = notifications.splice(index, 1)
    window.dispatchEvent(new CustomEvent(NOTIFICATION_EVENT))
    if (!silent) {
      try {
        if (typeof removed?.onClose === 'function') {
          removed.onClose()
        }
      } catch {
        // ignore listener errors
      }
    }
  }
}

function withDefaultDuration (options = {}) {
  // Tip toasts auto-close in 3s unless caller sets duration explicitly (incl. 0 = sticky)
  if (options.duration === undefined) {
    return { ...options, duration: 3 }
  }
  return options
}

export const notification = {
  success: (options) => {
    addNotification({ ...withDefaultDuration(options), type: 'success', key: options.key || generateId() })
  },
  error: (options) => {
    addNotification({ ...withDefaultDuration(options), type: 'error', key: options.key || generateId() })
  },
  warning: (options) => {
    addNotification({ ...withDefaultDuration(options), type: 'warning', key: options.key || generateId() })
  },
  info: (options) => {
    addNotification({ ...withDefaultDuration(options), type: 'info', key: options.key || generateId() })
  },
  destroy: (key, opts) => {
    if (key) {
      removeNotification(key, !!(opts && opts.silent))
    } else {
      notifications.length = 0
      window.dispatchEvent(new CustomEvent(NOTIFICATION_EVENT))
    }
  },
  has: (key) => notifications.some(n => n.key === key)
}

export function NotificationContainer () {
  const [nots, setNots] = useState([...notifications])

  useEffect(() => {
    const handler = () => setNots([...notifications])
    window.addEventListener(NOTIFICATION_EVENT, handler)
    return () => window.removeEventListener(NOTIFICATION_EVENT, handler)
  }, [])

  const renderList = list => list.map(notif => (
    <NotificationItem
      key={notif.key}
      message={notif.message || notif.title || notif.type}
      descriptions={notif.descriptions}
      type={notif.type}
      duration={notif.duration}
      count={notif.count || 1}
      onClose={() => removeNotification(notif.key)}
    />
  ))

  const leftNots = nots.filter(n => n.placement === 'bottom-left')
  const defaultNots = nots.filter(n => n.placement !== 'bottom-left')
  return (
    <>
      <div className='notification-container'>
        {renderList(defaultNots)}
      </div>
      {leftNots.length
        ? (
          <div className='notification-container is-bottom-left'>
            {renderList(leftNots)}
          </div>
          )
        : null}
    </>
  )
}

function NotificationItem ({ message, descriptions = [], type, onClose, duration = 3, count = 1 }) {
  const timeoutRef = useRef(null)
  const ms = duration === undefined || duration === null ? 3 : duration

  useEffect(() => {
    if (ms > 0) {
      timeoutRef.current = setTimeout(onClose, ms * 1000)
    }
    return () => {
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current)
        timeoutRef.current = null
      }
    }
  }, [count, ms, onClose])

  const handleMouseEnter = () => {
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current)
      timeoutRef.current = null
    }
  }

  const handleMouseLeave = () => {
    if (ms > 0 && !timeoutRef.current) {
      timeoutRef.current = setTimeout(onClose, ms * 1000)
    }
  }

  const handleCopy = (text, e) => {
    e.stopPropagation()
    const textToCopy = getTextFromReactChildren(text)
    copy(textToCopy)
  }

  const className = classnames('notification', type)
  const titleText = getTextFromReactChildren(message)
  const title = count > 1 ? `(${count}) ${titleText}` : message
  const validDescriptions = descriptions.filter(Boolean)

  return (
    <div
      className={className}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
    >
      <div className='notification-content'>
        <div className='notification-message'>
          <div className='notification-icon'>{messageIcons[type]}</div>
          <div className='notification-title' title={titleText}>{title}</div>
          <CopyOutlined
            className='notification-copy-icon'
            onClick={(e) => handleCopy(message, e)}
          />
        </div>
        {validDescriptions.length > 0 && (
          <div className='notification-description'>
            {validDescriptions.map((desc, i) => (
              <div key={i}>{desc}</div>
            ))}
            <CopyOutlined
              className='notification-copy-icon'
              onClick={(e) => handleCopy(validDescriptions, e)}
            />
          </div>
        )}
      </div>
      <CloseOutlined className='notification-close' onClick={onClose} />
    </div>
  )
}
