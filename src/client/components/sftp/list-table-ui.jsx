/**
 * file list table
 */

import { Component, createRef } from 'react'
import { Dropdown, message } from 'antd'
import classnames from 'classnames'
import FileSection from './file-item'
import PagedList from './paged-list'
import FileListTableHeader from './file-table-header'
import {
  CheckOutlined
} from '@ant-design/icons'
import IconHolder from '../sys-menu/icon-holder'
import { filesRef } from '../common/ref'
import findParent from '../../common/find-parent'
import { removeClass } from '../../common/class'
import { beginSlideSelect, blockSlideDrag, consumeSuppressClick } from './slide-select'
import { SPEED_IDLE_MS, nameHitsQuery, handleSpeedKey, handleRenameKey } from './speed-search'
import {
  colDef,
  colMin,
  normalizeEnabledProps,
  totalColWidth
} from './sftp-col-width'

const e = window.translate
const fileItemCls = 'sftp-item'
const onDragCls = 'sftp-ondrag'
const onDragOverCls = 'sftp-dragover'
const onMultiDragCls = 'sftp-dragover-multi'

export default class FileListTable extends Component {
  constructor (props) {
    super(props)
    const init = this.initFromProps()
    this.state = {
      ...init,
      viewportHeight: 0,
      speedQuery: '',
      altGotoHint: ''
    }
    const ids = init.properties.map(p => p.id)
    const raw = props.config?.filePropsEnabled
    const normalized = normalizeEnabledProps(raw)
    if (JSON.stringify(ids) !== JSON.stringify(raw || [])) {
      window.store?.setConfig?.({ filePropsEnabled: normalized })
    }
  }

  containerRef = createRef()
  _hDrag = { down: false, x: 0, left: 0, moved: false }

  onDragOver = e => {
    e.preventDefault()
  }

  /** 中键拖拽 → 横向平移；Shift+左键拖也可 */
  onHScrollDragDown = (e) => {
    const useMid = e.button === 1
    const useShiftLeft = e.button === 0 && e.shiftKey
    if (!useMid && !useShiftLeft) return
    if (e.target?.closest?.('.sftp-col-resizer, input, textarea, .ant-select, .sftp-meta-badges, .sftp-file-info-btn')) {
      return
    }
    const el = this.containerRef.current
    if (!el || el.scrollWidth <= el.clientWidth) return
    e.preventDefault()
    this._hDrag = {
      down: true,
      x: e.clientX,
      left: el.scrollLeft,
      moved: false
    }
    el.classList.add('is-hdragging')
    window.addEventListener('mousemove', this.onHScrollDragMove)
    window.addEventListener('mouseup', this.onHScrollDragUp)
  }

  onHScrollDragMove = (e) => {
    if (!this._hDrag.down) return
    const el = this.containerRef.current
    if (!el) return
    const dx = e.clientX - this._hDrag.x
    if (Math.abs(dx) > 3) this._hDrag.moved = true
    el.scrollLeft = this._hDrag.left - dx
  }

  onHScrollDragUp = () => {
    if (!this._hDrag.down) return
    this._hDrag.down = false
    this.containerRef.current?.classList.remove('is-hdragging')
    window.removeEventListener('mousemove', this.onHScrollDragMove)
    window.removeEventListener('mouseup', this.onHScrollDragUp)
  }

  onDragEnter = e => {
    let { target } = e
    target = findParent(target, '.' + fileItemCls)
    if (!target) {
      return e.preventDefault()
    }
    if (this.dropTarget && this.dropTarget !== target) {
      this.dropTarget.classList.remove(onDragOverCls)
    }
    this.dropTarget = target
    target.classList.add(onDragOverCls)
  }

  onDragLeave = e => {
    let { target } = e
    target = findParent(target, '.' + fileItemCls)
    if (!target) {
      return e.preventDefault()
    }
    if (
      this.containerRef.current &&
      !this.containerRef.current.contains(e.relatedTarget)
    ) {
      target.classList.remove(onDragOverCls)
    }
  }

  onDrop = e => {
    e.preventDefault()
    let { target } = e
    if (!target) {
      return
    }
    target = findParent(target, '.' + fileItemCls)
    if (target) {
      const id = target.getAttribute('data-id')
      const ref = filesRef.get('file-' + id)
      if (ref) {
        ref.onDrop(e)
        return
      }
    }
    const inst = this.findPanelFile()
    if (inst) {
      inst.onDrop(e, { intoCurrent: true })
    }
  }

  findPanelFile = () => {
    const tabId = this.props.tab?.id
    const type = this.props.type
    for (const inst of window.filesRef.values()) {
      if (inst?.props?.tab?.id === tabId && inst?.props?.file?.type === type) {
        return inst
      }
    }
    return null
  }

  onDragEnd = e => {
    this.props.modifier({
      onDrag: false
    })
    document.querySelectorAll('.' + onDragCls).forEach((d) => {
      removeClass(d, onDragCls, onMultiDragCls)
    })
    document.querySelectorAll('.' + onDragOverCls).forEach((d) => {
      removeClass(d, onDragOverCls)
    })
    e && e.dataTransfer && e.dataTransfer.clearData()
  }

  componentDidMount () {
    this.setupViewportObserver()
  }

  componentWillUnmount () {
    this.onHScrollDragUp()
    clearTimeout(this.speedTimer)
    this._ro?.disconnect?.()
    this._ro = null
  }

  measureViewportHeight = () => {
    const scrollEl = this.containerRef.current
    if (!scrollEl) return 0
    const section = scrollEl.closest('.sftp-section')
    const list = scrollEl.closest('.file-list')
    if (section && list) {
      // 从列表顶到面板底：不受 flex 链断裂影响
      const h = Math.floor(
        section.getBoundingClientRect().bottom - list.getBoundingClientRect().top
      )
      if (h > 40) return h
    }
    if (list) {
      const h = Math.floor(list.getBoundingClientRect().height)
      if (h > 40) return h
    }
    return Math.floor(scrollEl.clientHeight || 0)
  }

  syncViewportHeight = () => {
    const h = this.measureViewportHeight()
    if (h > 0 && h !== this.state.viewportHeight) {
      this.setState({ viewportHeight: h })
    }
  }

  setupViewportObserver = () => {
    const scrollEl = this.containerRef.current
    if (!scrollEl) return
    this.syncViewportHeight()
    if (typeof ResizeObserver === 'undefined') return
    const section = scrollEl.closest('.sftp-section')
    const list = scrollEl.closest('.file-list')
    this._ro?.disconnect?.()
    this._ro = new ResizeObserver(() => {
      this.syncViewportHeight()
    })
    if (section) this._ro.observe(section)
    if (list && list !== section) this._ro.observe(list)
  }

  componentDidUpdate (prevProps, prevState) {
    if (prevProps.height !== this.props.height) {
      this.syncViewportHeight()
    }
    const prevList = prevProps.fileList
    const nextList = this.props.fileList
    const contentChanged = prevList.length !== nextList.length ||
      prevList.some((f, i) => f.id !== nextList[i].id)
    if (contentChanged) {
      if (this.containerRef.current) {
        this.containerRef.current.scrollTop = 0
        this.containerRef.current.scrollLeft = 0
      }
      // 过滤条/置顶栏显隐后高度会变
      requestAnimationFrame(() => this.syncViewportHeight())
    }
    const query = this.state.speedQuery
    if (!query || query === prevState.speedQuery) {
      return
    }
    const idx = nextList.findIndex(item => nameHitsQuery(item, query))
    if (idx < 0 || !this.containerRef.current) {
      return
    }
    this.containerRef.current.scrollTop = idx * 36
  }

  setSpeedQuery = (speedQuery) => {
    clearTimeout(this.speedTimer)
    this.setState({ speedQuery })
    if (speedQuery) {
      this.speedTimer = setTimeout(() => {
        this.setState({ speedQuery: '' })
      }, SPEED_IDLE_MS)
    }
  }

  resolveRenameFileInst = () => {
    const selected = this.props.getSelectedFiles?.() || []
    if (selected.length === 1 && selected[0]?.id) {
      return filesRef.get('file-' + selected[0].id)
    }
    return this.getClickedFile()
  }

  altNumBuffer = ''
  altNumTimer = null

  clearAltGoto = () => {
    clearTimeout(this.altNumTimer)
    this.altNumBuffer = ''
    if (this.state.altGotoHint) {
      this.setState({ altGotoHint: '' })
    }
  }

  commitAltGoto = () => {
    const raw = this.altNumBuffer
    this.clearAltGoto()
    const n = parseInt(raw, 10)
    if (!n || n < 1) return
    const list = (this.props.fileList || []).filter(f => f && !f.isParent && !f.isEmpty)
    const file = list[n - 1]
    if (!file) {
      message.warning(`没有序号 ${n}`)
      return
    }
    this.props.onAltGotoFile?.(file, this.props.type)
  }

  onSpeedKey = (e) => {
    if (e.type === 'keyup') {
      if (e.key === 'Alt' && this.altNumBuffer) {
        this.commitAltGoto()
      }
      return
    }
    if (e.altKey && /^Digit[0-9]$|^Numpad[0-9]$/.test(e.code)) {
      e.preventDefault()
      e.stopPropagation()
      const d = e.code.replace(/^(Digit|Numpad)/, '')
      this.altNumBuffer = (this.altNumBuffer || '') + d
      this.setState({ altGotoHint: this.altNumBuffer })
      clearTimeout(this.altNumTimer)
      this.altNumTimer = setTimeout(() => this.commitAltGoto(), 550)
      return
    }
    if (!e.altKey && this.altNumBuffer) {
      this.clearAltGoto()
    }
    if (handleRenameKey(e, this.resolveRenameFileInst)) {
      return
    }
    handleSpeedKey(e, this.state.speedQuery, this.setSpeedQuery)
  }

  onListMouseDown = (event) => {
    const el = this.containerRef.current
    if (el && document.activeElement !== el) {
      el.focus({ preventScroll: true })
    }
    beginSlideSelect(this, event)
  }

  // 纵向窗口由 VirtualList 自行监听滚动，这里不再 setState(scrollTop)

  initFromProps = (pps = this.getPropsDefault()) => {
    const properties = pps.map((name) => ({
      id: name,
      min: colMin(name),
      max: 960,
      size: colDef(name)
    }))
    return { properties }
  }

  getPropsDefault = () => {
    return normalizeEnabledProps(this.props.config.filePropsEnabled)
  }

  /**
   * In mobile mode, only show the file name to save horizontal space.
   * Returns the effective properties used for rendering both the
   * table header and individual file items.
   */
  getRenderProperties = () => {
    if (window.store.isMobile) {
      return [{
        id: 'name',
        max: 960,
        min: colMin('name'),
        size: 280
      }]
    }
    return this.state.properties
  }

  getPropsAll = () => {
    return [
      'name',
      'size',
      'modifyTime',
      'color',
      'accessTime',
      'owner',
      'group',
      'mode',
      'path',
      'ext'
    ]
  }

  otherDirection = (direction) => {
    return direction === this.props.directions[0]
      ? this.props.directions[1]
      : this.props.directions[0]
  }

  onResizePx = (properties) => {
    this.setState({ properties })
  }

  renderTableHeader = (minWidth) => {
    const headerProps = {
      renderContextMenu: this.renderContextMenu,
      onContextMenu: this.onContextMenu,
      onClickName: this.onClickName,
      onResizePx: this.onResizePx,
      properties: this.getRenderProperties(),
      sortDirection: this.props.sortDirection,
      sortProp: this.props.sortProp,
      minWidth
    }
    return (
      <FileListTableHeader {...headerProps} />
    )
  }

  computePos = (e, height) => {
    return e.target.getBoundingClientRect()
  }

  onToggleProp = name => {
    const { properties } = this.state
    const names = properties.map(d => d.id)
    const all = this.getPropsAll()
    const newProps = names.includes(name)
      ? names.filter(d => d !== name)
      : [...names, name]
    const props = all.filter(g => newProps.includes(g))
    const update = this.initFromProps(props)
    window.store.setConfig({
      filePropsEnabled: props
    })
    this.setState(update)
  }

  onClickName = (e) => {
    if (e.target.closest?.('.sftp-col-resizer')) return
    const el = e.target.closest?.('[data-id]') || e.target
    const id = el.getAttribute?.('data-id')
    const { properties } = this.state
    const propObj = properties.find(
      p => p.id === id
    )
    if (!propObj) {
      return
    }
    const { id: name } = propObj
    const { sortDirection, sortProp } = this.props
    const sortDirectionNew = sortProp === name
      ? this.otherDirection(sortDirection)
      : this.props.defaultDirection()
    const { type } = this.props
    window.store.setSftpSortSetting({
      [type]: {
        direction: sortDirectionNew,
        prop: name
      }
    })

    this.props.modifier({
      [`sortDirection.${type}`]: sortDirectionNew,
      [`sortProp.${type}`]: name
    })
  }

  propLabel = (p) => {
    if (p === 'color') return '颜色'
    return e(p)
  }

  renderContextMenu = () => {
    const { properties } = this.state
    const all = this.getPropsAll()
    const selectedNames = properties.map(d => d.id)
    return all.map((p, i) => {
      const selected = selectedNames.includes(p)
      const disabled = !i
      const icon = disabled || selected ? <CheckOutlined /> : <IconHolder />
      return {
        key: p,
        label: this.propLabel(p),
        disabled,
        icon
      }
    })
  }

  positionProps = [
    'width',
    'left'
  ]

  // reset
  resetWidth = () => {
    this.setState(this.initFromProps())
  }

  setClickFileId = (id) => {
    this.currentFileId = id
  }

  renderItem = (item, index) => {
    const { type } = this.props
    const cls = item.isParent ? 'parent-file-item' : 'real-file-item'
    const key = item.id ?? index + 'file-item'
    const query = this.state.speedQuery
    const properties = this._renderProperties || this.getRenderProperties()
    const rowIndex = this._rowIndexById?.get(item.id) || null
    const fileProps = {
      ...this.props.getFileProps(item, type),
      cls,
      properties,
      rowIndex,
      tableMinWidth: this._tableMinWidth || totalColWidth(properties),
      speedQuery: query,
      speedHit: nameHitsQuery(item, query),
      setClickFileId: this.setClickFileId,
      refreshContextMenu: this.refreshContextMenu
    }
    return (
      <FileSection
        {...fileProps}
        key={key}
      />
    )
  }

  onContextMenu = ({ key }) => {
    this.onToggleProp(key)
  }

  handleClick = (e) => {
    if (consumeSuppressClick(this)) {
      e.preventDefault()
      e.stopPropagation()
      return
    }
    if (e.target.closest('.sftp-file-info-btn')) {
      return
    }
    const target = e.target.closest('[data-id]')
    if (target) {
      const id = target.getAttribute('data-id')
      const refKey = 'file-' + id
      this.setClickFileId(refKey)
      const ref = filesRef.get(refKey)
      if (ref) {
        ref.onClick(e)
      }
    }
  }

  handleDoubleClick = (e) => {
    if (e.target.closest('.sftp-file-info-btn')) {
      return
    }
    const target = e.target.closest('[data-id]')
    if (target) {
      const id = target.getAttribute('data-id')
      this.setClickFileId('file-' + id)
      const ref = filesRef.get('file-' + id)
      if (ref) {
        ref.transferOrEnterDirectory(e)
      }
    }
  }

  getClickedFile = () => {
    const refKey = this.currentFileId
    return filesRef.get(refKey)
  }

  handleDropdownOpenChange = (open) => {
    this.contextMenuOpen = open
    if (open) {
      this.forceUpdate()
    }
  }

  refreshContextMenu = () => {
    if (this.contextMenuOpen) {
      this.forceUpdate()
    }
  }

  handleMenuOpenChange = (openKeys) => {
    const inst = this.getClickedFile()
    if (!inst?.ensureHierarchyLoaded) {
      return
    }
    for (const key of openKeys || []) {
      if (key === 'hierarchy-submenu') {
        inst.ensureHierarchyLoaded(inst.getHierarchyRootPath())
      } else if (key.startsWith('hierarchy-submenu:')) {
        inst.ensureHierarchyLoaded(
          decodeURIComponent(key.slice('hierarchy-submenu:'.length))
        )
      }
    }
  }

  onContextMenuFile = ({ key }) => {
    if (
      key === 'more-submenu' ||
      key === 'new-submenu' ||
      key === 'batch-meta-submenu' ||
      key === 'batch-color-submenu' ||
      key === 'hierarchy-submenu' ||
      key.startsWith('hierarchy-submenu:') ||
      key.startsWith('hierarchy-loading:') ||
      key.startsWith('hierarchy-empty:')
    ) {
      return
    }
    if (key.startsWith('batchSetColor:')) {
      const hex = key.slice('batchSetColor:'.length)
      const inst = this.getClickedFile()
      inst?.batchSetColor?.(hex)
      return
    }
    const inst = this.getClickedFile()
    if (!inst) {
      return
    }
    if (key.startsWith('hierarchyOpen:')) {
      const dirPath = decodeURIComponent(key.slice('hierarchyOpen:'.length))
      inst.openHierarchyPath?.(dirPath)
      return
    }
    if (key.startsWith('hierarchyFile:')) {
      const filePath = decodeURIComponent(key.slice('hierarchyFile:'.length))
      inst.openHierarchyFile?.(filePath)
      return
    }
    if (typeof inst[key] === 'function') {
      inst[key]()
    }
  }

  renderContextMenuFile = () => {
    const fileInst = this.getClickedFile()
    return fileInst ? fileInst.renderContextMenu() : []
  }

  renderParent = (type) => {
    const { parentItem } = this.props
    return parentItem
      ? this.renderItem(parentItem)
      : null
  }

  render () {
    const { fileList, height, type } = this.props
    const { speedQuery, altGotoHint, viewportHeight } = this.state
    // 实测 .file-list 高度优先；未测到时用偏保守的回退，避免撑破裁切滑轮
    const extra = this.props.sshSftpSplitView ? 200 : 260
    const fallbackH = Math.max(80, (height || 400) - extra)
    const containerHeight = Math.max(80, viewportHeight || fallbackH)
    const properties = this.getRenderProperties()
    const minWidth = Math.max(totalColWidth(properties), 320)
    // 预计算行号，避免每行 findIndex 把滚动打成 O(n²)
    const rowIndexById = new Map()
    let visibleIdx = 0
    for (const f of (fileList || [])) {
      if (!f || f.isParent || f.isEmpty) continue
      visibleIdx += 1
      if (f.id != null) rowIndexById.set(f.id, visibleIdx)
    }
    this._rowIndexById = rowIndexById
    this._renderProperties = properties
    this._tableMinWidth = minWidth
    const cls = classnames('sftp-table relative', { 'sftp-speed-on': !!speedQuery })
    const ddProps = {
      menu: {
        items: this.renderContextMenuFile(),
        onClick: this.onContextMenuFile,
        onOpenChange: this.handleMenuOpenChange,
        subMenuOpenDelay: 0.15
      },
      trigger: ['contextMenu'],
      onOpenChange: this.handleDropdownOpenChange
    }
    return (
      <div className={cls}>
        <div
          ref={this.containerRef}
          className='sftp-table-scroll relative'
          style={{
            minWidth: 0,
            // 显式像素高度：保证出现 overflow，横竖滑轮都能画出来
            height: containerHeight
          }}
          tabIndex={0}
          draggable={false}
          onClick={this.handleClick}
          onDoubleClick={this.handleDoubleClick}
          onKeyDown={this.onSpeedKey}
          onKeyUp={this.onSpeedKey}
          onDragOver={this.onDragOver}
          onDragEnter={this.onDragEnter}
          onDragLeave={this.onDragLeave}
          onDrop={this.onDrop}
          onDragEnd={this.onDragEnd}
          onMouseDown={(e) => {
            this.onHScrollDragDown(e)
            this.onListMouseDown(e)
          }}
          onDragStartCapture={(event) => blockSlideDrag(this, event)}
          title='可上下/左右滚动；中键或 Shift+拖动可横向平移'
        >
          <div className='sftp-table-inner' style={{ minWidth }}>
            {this.renderTableHeader(minWidth)}
            <Dropdown {...ddProps}>
              <div className='sftp-table-content relative' style={{ minWidth }}>
                {
                    this.props.renderEmptyFile(
                      type,
                      {
                        setClickFileId: this.setClickFileId
                      }
                    )
                }
                {this.renderParent(type)}
                <PagedList
                  list={fileList}
                  renderItem={this.renderItem}
                  containerHeight={containerHeight}
                />
              </div>
            </Dropdown>
          </div>
        </div>
        {
          altGotoHint
            ? <div className='sftp-speed-pop'>Alt → {altGotoHint}</div>
            : (speedQuery
                ? <div className='sftp-speed-pop'>{speedQuery}</div>
                : null)
        }
      </div>
    )
  }
}
