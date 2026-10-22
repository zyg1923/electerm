import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  CloseOutlined,
  MinusOutlined
} from '@ant-design/icons'
import classnames from 'classnames'
import {
  closeTopSecondaryOverlay,
  ensureEscLayer,
  hasSecondaryOverlay,
  registerEscModal
} from '../../common/esc-layer'
import './float-window.styl'

const e = window.translate

const MIN_W = 420
const MIN_H = 280

export default function FloatWindow (props) {
  const {
    open,
    title,
    onClose,
    children,
    width = 880,
    height = 520,
    left,
    top,
    zIndex = 960,
    className,
    revealKey,
    resizable = false,
    onLayoutChange,
    headerExtra
  } = props
  const [minimized, setMinimized] = useState(false)
  const [maximized, setMaximized] = useState(false)
  const [pos, setPos] = useState(() => (
    Number.isFinite(left) && Number.isFinite(top)
      ? { left: Number(left), top: Number(top) }
      : null
  ))
  const [size, setSize] = useState(() => ({
    width: Number(width) || 880,
    height: Number(height) || 520
  }))
  const dragRef = useRef(null)
  const resizeRef = useRef(null)
  const boxRef = useRef(null)
  const layoutTimer = useRef(null)
  const resizingRef = useRef(false)
  const sizeRef = useRef(size)
  const posRef = useRef(pos)
  const onLayoutChangeRef = useRef(onLayoutChange)
  const onCloseRef = useRef(onClose)
  sizeRef.current = size
  posRef.current = pos
  onLayoutChangeRef.current = onLayoutChange
  onCloseRef.current = onClose

  useEffect(() => {
    ensureEscLayer()
  }, [])

  useEffect(() => {
    if (!open) return undefined
    return registerEscModal({
      id: `float-window-${zIndex}`,
      zIndex,
      onCancel: () => {
        // 二级 / Modal 由全局 ESC 层先处理；此处只关窗口
        if (hasSecondaryOverlay()) return
        onCloseRef.current && onCloseRef.current()
      }
    })
  }, [open, zIndex])

  useEffect(() => {
    if (!open) {
      return
    }
    setMinimized(false)
  }, [open, revealKey])

  useEffect(() => {
    // Avoid fighting the pointer while the user is dragging a resize edge
    if (resizingRef.current) return
    setSize({
      width: Number(width) || 880,
      height: Number(height) || 520
    })
  }, [width, height])

  useEffect(() => {
    if (Number.isFinite(left) && Number.isFinite(top)) {
      setPos({ left: Number(left), top: Number(top) })
    }
  }, [left, top, revealKey])

  const emitLayout = (next) => {
    if (!onLayoutChangeRef.current) return
    clearTimeout(layoutTimer.current)
    layoutTimer.current = setTimeout(() => {
      onLayoutChangeRef.current(next)
    }, 120)
  }

  useEffect(() => {
    const onMove = (ev) => {
      const drag = dragRef.current
      const resize = resizeRef.current
      if (resize) {
        let nw = resize.startW
        let nh = resize.startH
        let nl = resize.startLeft
        let nt = resize.startTop
        const dx = ev.clientX - resize.x
        const dy = ev.clientY - resize.y
        if (resize.edges.includes('e')) {
          nw = Math.max(MIN_W, Math.min(window.innerWidth - 8 - nl, resize.startW + dx))
        }
        if (resize.edges.includes('s')) {
          nh = Math.max(MIN_H, Math.min(window.innerHeight - 8 - nt, resize.startH + dy))
        }
        if (resize.edges.includes('w')) {
          const maxDx = resize.startW - MIN_W
          const useDx = Math.max(-nl, Math.min(maxDx, dx))
          nl = resize.startLeft + useDx
          nw = resize.startW - useDx
        }
        if (resize.edges.includes('n')) {
          const maxDy = resize.startH - MIN_H
          const useDy = Math.max(-nt, Math.min(maxDy, dy))
          nt = resize.startTop + useDy
          nh = resize.startH - useDy
        }
        setPos({ left: nl, top: nt })
        setSize({ width: nw, height: nh })
        return
      }
      if (!drag) {
        return
      }
      const nextLeft = ev.clientX - drag.ox
      const nextTop = ev.clientY - drag.oy
      const maxLeft = window.innerWidth - 160
      const maxTop = window.innerHeight - 40
      setPos({
        left: Math.max(0, Math.min(nextLeft, maxLeft)),
        top: Math.max(0, Math.min(nextTop, maxTop))
      })
    }
    const onUp = () => {
      const wasResize = !!resizeRef.current
      const wasDrag = !!dragRef.current
      resizeRef.current = null
      dragRef.current = null
      resizingRef.current = false
      if (!wasResize && !wasDrag) return
      const s = sizeRef.current
      const p = posRef.current
      const box = boxRef.current
      if (box) {
        const rect = box.getBoundingClientRect()
        emitLayout({
          width: Math.round(s.width || rect.width),
          height: Math.round(s.height || rect.height),
          left: Math.round(p?.left ?? rect.left),
          top: Math.round(p?.top ?? rect.top)
        })
      }
    }
    document.addEventListener('mousemove', onMove)
    document.addEventListener('mouseup', onUp)
    return () => {
      document.removeEventListener('mousemove', onMove)
      document.removeEventListener('mouseup', onUp)
      clearTimeout(layoutTimer.current)
    }
  }, [])

  if (!open) {
    return null
  }

  const startDrag = (ev) => {
    if (ev.button !== 0) {
      return
    }
    if (ev.target.closest('.float-window-btn, .float-window-extra, .float-window-resize')) {
      return
    }
    if (maximized) {
      setMaximized(false)
    }
    const box = boxRef.current
    const rect = box.getBoundingClientRect()
    dragRef.current = {
      ox: ev.clientX - rect.left,
      oy: ev.clientY - rect.top
    }
    setPos({
      left: rect.left,
      top: rect.top
    })
    ev.preventDefault()
  }

  const startResize = (edges) => (ev) => {
    if (!resizable || maximized || minimized) return
    if (ev.button !== 0) return
    ev.preventDefault()
    ev.stopPropagation()
    const box = boxRef.current
    const rect = box.getBoundingClientRect()
    // Always pin to viewport coords so height/width resize works after
    // leaving the centered transform layout.
    const startLeft = rect.left
    const startTop = rect.top
    resizingRef.current = true
    setPos({ left: startLeft, top: startTop })
    resizeRef.current = {
      x: ev.clientX,
      y: ev.clientY,
      startW: rect.width,
      startH: rect.height,
      startLeft,
      startTop,
      edges
    }
  }

  const style = {
    zIndex,
    width: maximized ? '100vw' : (minimized ? 320 : size.width),
    height: maximized ? '100vh' : (minimized ? 40 : size.height)
  }
  if (maximized) {
    style.left = 0
    style.top = 0
    style.transform = 'none'
  } else if (pos) {
    style.left = pos.left
    style.top = pos.top
    // Explicitly clear centering transform so south/east resize stays anchored
    style.transform = 'none'
  }

  const cls = classnames('float-window', className, {
    'is-min': minimized,
    'is-max': maximized,
    'is-centered': !pos && !maximized,
    'is-resizable': resizable && !maximized && !minimized
  })

  return createPortal(
    <div
      ref={boxRef}
      className={cls}
      style={style}
      tabIndex={-1}
      onKeyDown={(ev) => {
        if (ev.key !== 'Escape') {
          return
        }
        if (ev.defaultPrevented) {
          return
        }
        if (closeTopSecondaryOverlay()) {
          ev.preventDefault()
          ev.stopPropagation()
          return
        }
        // 仍有 Modal / 通知等二级层时，不关运维中心
        if (hasSecondaryOverlay()) {
          ev.preventDefault()
          ev.stopPropagation()
          return
        }
        if (ev.target?.closest?.('input, textarea, [contenteditable="true"]')) {
          return
        }
        ev.preventDefault()
        ev.stopPropagation()
        onClose && onClose()
      }}
    >
      <div
        className='float-window-header'
        onMouseDown={startDrag}
      >
        <div className='float-window-title' title={title}>{title}</div>
        {headerExtra
          ? <div className='float-window-extra'>{headerExtra}</div>
          : null}
        <div className='float-window-actions'>
          <button
            type='button'
            className='float-window-btn'
            title={e('minimize')}
            onClick={() => {
              setMaximized(false)
              setMinimized(v => !v)
            }}
          >
            <MinusOutlined />
          </button>
          <button
            type='button'
            className='float-window-btn'
            title={maximized ? e('unmaximize') : e('maximize')}
            onClick={() => {
              setMinimized(false)
              setMaximized(v => !v)
            }}
          >
            <span className={'float-window-max-icon' + (maximized ? ' is-max' : '')} />
          </button>
          <button
            type='button'
            className='float-window-btn is-close'
            title={e('close')}
            onMouseDown={(ev) => {
              ev.preventDefault()
              ev.stopPropagation()
            }}
            onClick={(ev) => {
              ev.preventDefault()
              ev.stopPropagation()
              onCloseRef.current && onCloseRef.current()
            }}
          >
            <CloseOutlined />
          </button>
        </div>
      </div>
      <div
        className='float-window-body'
        style={minimized ? { display: 'none' } : undefined}
      >
        {children}
      </div>
      {resizable && !maximized && !minimized
        ? (
          <>
            <div className='float-window-resize edge-e' onMouseDown={startResize(['e'])} title='拖动调整宽度' />
            <div className='float-window-resize edge-s' onMouseDown={startResize(['s'])} title='拖动调整高度' />
            <div className='float-window-resize edge-se' onMouseDown={startResize(['e', 's'])} title='拖动调整大小' />
          </>
          )
        : null}
    </div>,
    document.body
  )
}
