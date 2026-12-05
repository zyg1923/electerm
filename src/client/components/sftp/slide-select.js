const ITEM_SIZE = 36

function fileListOf (host) {
  return (host.props.fileList || []).filter(file => file && !file.isParent && file.id)
}

function selectBetween (host, startId, endId) {
  const list = fileListOf(host)
  const a = list.findIndex(file => file.id === startId)
  const b = list.findIndex(file => file.id === endId)
  if (a < 0 || b < 0) {
    return
  }
  const [from, to] = a < b ? [a, b] : [b, a]
  const ids = list.slice(from, to + 1).map(file => file.id)
  const key = ids.join('\0')
  if (host._slideSelectKey === key) {
    return
  }
  host._slideSelectKey = key
  host.props.modifier?.({
    selectedFiles: new Set(ids),
    selectedType: host.props.type,
    lastClickedFile: list.find(file => file.id === endId) || null
  })
}

/** 虚拟列表相对滚动容器内容顶部的偏移（表头 / 空文件行 / .. 等） */
function listOffset (root) {
  const listEl = root.querySelector?.('.sftp-virtual-list')
  if (listEl) {
    return listEl.getBoundingClientRect().top -
      root.getBoundingClientRect().top +
      root.scrollTop
  }
  const parent = root.querySelector?.('.sftp-item.parent-file-item')
  if (!parent) {
    return 0
  }
  return parent.offsetHeight + 4
}

/** Index in full fileList from pointer Y (works with virtual list spacers). */
function indexAtY (host, clientY) {
  const root = host.containerRef?.current
  const list = fileListOf(host)
  if (!root || !list.length) {
    return -1
  }
  const rect = root.getBoundingClientRect()
  const yInContent = clientY - rect.top + root.scrollTop - listOffset(root)
  const idx = Math.floor(yInContent / ITEM_SIZE)
  if (!Number.isFinite(idx)) {
    return -1
  }
  return Math.max(0, Math.min(list.length - 1, idx))
}

function fileIdAtPoint (host, clientX, clientY) {
  const root = host.containerRef?.current
  if (!root) {
    return null
  }
  const type = host.props.type
  const el = document.elementFromPoint(clientX, clientY)
  const hit = el && el.closest ? el.closest('.sftp-item.real-file-item') : null
  if (hit && hit.getAttribute('data-type') === type) {
    return hit.getAttribute('data-id')
  }

  const list = fileListOf(host)
  if (!list.length) {
    return null
  }
  const idx = indexAtY(host, clientY)
  if (idx >= 0) {
    return list[idx].id
  }
  return null
}

function autoScrollWhileSelect (host, clientY) {
  const root = host.containerRef?.current
  if (!root) {
    return
  }
  const rect = root.getBoundingClientRect()
  const edge = 36
  if (clientY < rect.top + edge) {
    root.scrollTop -= 24
  } else if (clientY > rect.bottom - edge) {
    root.scrollTop += 24
  }
}

/**
 * Drag on an unselected file → range select (any direction, incl. RTL / BTT).
 * Drag on an already-selected file → native HTML5 transfer (to the other panel).
 * Alt+drag → always file transfer.
 *
 * Do NOT treat "pointer left the list / over other panel" as drag — remote is on
 * the right, so right→left select was stolen as cross-panel drag.
 */
export function beginSlideSelect (host, event) {
  if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey) {
    return
  }
  if (event.target.closest('.sftp-file-info-btn, .sftp-tree-toggle')) {
    return
  }
  const row = event.target.closest('.sftp-item.real-file-item')
  if (!row) {
    return
  }
  const startId = row.getAttribute('data-id')
  if (!startId) {
    return
  }

  // Already selected → allow native drag for upload/download between panels
  if (!event.altKey && host.props.selectedFiles?.has?.(startId)) {
    return
  }

  const slide = {
    startX: event.clientX,
    startY: event.clientY,
    dx: 0,
    dy: 0,
    mode: 'pending',
    startId,
    type: host.props.type,
    forceDrag: !!event.altKey
  }
  host._slide = slide
  host._slideSelectKey = ''

  // Block native drag for this gesture unless Alt
  if (!slide.forceDrag && row.getAttribute('draggable') === 'true') {
    row.setAttribute('draggable', 'false')
    slide._restoreDrag = row
  }

  const move = (ev) => {
    if (host._slide !== slide) {
      return
    }
    slide.dx = ev.clientX - slide.startX
    slide.dy = ev.clientY - slide.startY
    if (slide.mode === 'pending' && (Math.abs(slide.dx) > 3 || Math.abs(slide.dy) > 3)) {
      if (slide.forceDrag || ev.altKey) {
        slide.mode = 'drag'
        if (slide._restoreDrag) {
          slide._restoreDrag.setAttribute('draggable', 'true')
          slide._restoreDrag = null
        }
        return
      }
      slide.mode = 'select'
      host._suppressClick = true
      selectBetween(host, slide.startId, slide.startId)
    }
    if (slide.mode !== 'select') {
      return
    }
    autoScrollWhileSelect(host, ev.clientY)
    const id = fileIdAtPoint(host, ev.clientX, ev.clientY)
    if (!id) {
      return
    }
    selectBetween(host, slide.startId, id)
  }
  const up = () => {
    window.removeEventListener('mousemove', move)
    window.removeEventListener('mouseup', up)
    if (slide._restoreDrag) {
      slide._restoreDrag.setAttribute('draggable', 'true')
      slide._restoreDrag = null
    }
    if (host._slide === slide) {
      host._slide = null
    }
    host._slideSelectKey = ''
  }
  window.addEventListener('mousemove', move)
  window.addEventListener('mouseup', up)
}

export function blockSlideDrag (host, event) {
  const slide = host._slide
  if (!slide || slide.mode === 'drag') {
    return
  }
  // Always cancel native drag while this gesture is a (pending) range-select
  if (slide.forceDrag || event.altKey) {
    slide.mode = 'drag'
    return
  }
  event.preventDefault()
  event.stopPropagation()
  slide.mode = 'select'
  host._suppressClick = true
}

export function consumeSuppressClick (host) {
  if (!host._suppressClick) {
    return false
  }
  host._suppressClick = false
  return true
}
