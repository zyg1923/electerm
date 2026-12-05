/**
 * Expandable directory tree for sftp
 */

import { Component, createRef } from 'react'
import { Dropdown } from 'antd'
import classnames from 'classnames'
import FileSection from './file-item'
import { filesRef } from '../common/ref'
import findParent from '../../common/find-parent'
import { removeClass } from '../../common/class'
import { beginSlideSelect, blockSlideDrag, consumeSuppressClick } from './slide-select'
import resolve, { osResolve, normalizeWinLocalPath } from '../../common/resolve'
import { typeMap } from '../../common/constants'
import { SPEED_IDLE_MS, nameHitsQuery, handleSpeedKey, handleRenameKey } from './speed-search'

const fileItemCls = 'sftp-item'
const onDragCls = 'sftp-ondrag'
const onDragOverCls = 'sftp-dragover'
const onMultiDragCls = 'sftp-dragover-multi'

export default class FileTreeTable extends Component {
  state = {
    speedQuery: ''
  }

  containerRef = createRef()

  onDragOver = e => {
    e.preventDefault()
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

  onDragEnd = () => {
    document.querySelectorAll('.' + onDragOverCls).forEach((d) => {
      removeClass(d, onDragOverCls)
    })
    document.querySelectorAll('.' + onDragCls).forEach((d) => {
      removeClass(d, onDragCls, onMultiDragCls)
    })
  }

  componentWillUnmount () {
    clearTimeout(this.speedTimer)
  }

  componentDidUpdate (_prevProps, prevState) {
    const query = this.state.speedQuery
    if (!query || query === prevState.speedQuery) {
      return
    }
    const hit = this.containerRef.current?.querySelector('.sftp-speed-hit')
    hit?.scrollIntoView({ block: 'nearest' })
  }

  setClickFileId = (id) => {
    this.currentFileId = id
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

  nameHitsQuery = (item, query) => {
    return nameHitsQuery(item, query)
  }

  resolveRenameFileInst = () => {
    const selected = this.props.getSelectedFiles?.() || []
    if (selected.length === 1 && selected[0]?.id) {
      return filesRef.get('file-' + selected[0].id)
    }
    return this.getClickedFile()
  }

  onSpeedKey = (e) => {
    if (handleRenameKey(e, this.resolveRenameFileInst)) {
      return
    }
    handleSpeedKey(e, this.state.speedQuery, this.setSpeedQuery)
  }

  onTreeMouseDown = (event) => {
    const el = this.containerRef.current
    if (el && document.activeElement !== el) {
      el.focus({ preventScroll: true })
    }
    beginSlideSelect(this, event)
  }

  getClickedFile = () => {
    return filesRef.get(this.currentFileId)
  }

  handleClick = (e) => {
    if (consumeSuppressClick(this)) {
      e.preventDefault()
      e.stopPropagation()
      return
    }
    if (e.target.closest('.sftp-tree-toggle') || e.target.closest('.sftp-file-info-btn')) {
      return
    }
    const target = e.target.closest('[data-id]')
    if (target) {
      const id = target.getAttribute('data-id')
      this.setClickFileId('file-' + id)
      const ref = filesRef.get('file-' + id)
      if (ref) {
        ref.onClick(e)
      }
    }
  }

  handleDoubleClick = (e) => {
    if (e.target.closest('.sftp-tree-toggle') || e.target.closest('.sftp-file-info-btn')) {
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

  onContextMenuCapture = (e) => {
    const target = e.target.closest('[data-id]')
    if (target) {
      this.setClickFileId('file-' + target.getAttribute('data-id'))
    }
  }

  onContextMenuFile = ({ key }) => {
    if (
      key === 'more-submenu' ||
      key === 'new-submenu' ||
      key === 'hierarchy-submenu' ||
      key.startsWith('hierarchy-submenu:') ||
      key.startsWith('hierarchy-loading:') ||
      key.startsWith('hierarchy-empty:')
    ) {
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

  joinPath = (parent, name) => {
    if (this.props.type === typeMap.local) {
      return osResolve(normalizeWinLocalPath(parent) || parent, name)
    }
    return resolve(parent, name)
  }

  renderItem = (item, level = 0) => {
    const { type } = this.props
    const cls = item.isParent ? 'parent-file-item' : 'real-file-item'
    const path = item.isDirectory && !item.isParent
      ? (item.fullPath || this.joinPath(item.path, item.name))
      : ''
    const treeExpanded = !!(
      (item.id && this.props.expandedMap[item.id]) ||
      (path && this.props.expandedMap[path])
    )
    const treeLoading = !!(
      (item.id && this.props.loadingMap[item.id]) ||
      (path && this.props.loadingMap[path])
    )
    const query = this.state.speedQuery
    const fileProps = {
      ...this.props.getFileProps(item, type),
      cls,
      layout: 'tree',
      treeLevel: level,
      treeExpanded,
      treeLoading,
      speedQuery: query,
      speedHit: this.nameHitsQuery(item, query),
      onToggleTree: this.props.onToggleTree,
      setClickFileId: this.setClickFileId,
      refreshContextMenu: this.refreshContextMenu
    }
    return (
      <FileSection
        {...fileProps}
        key={item.id}
      />
    )
  }

  renderBranch = (files, level) => {
    const { type } = this.props
    return files.map(item => {
      const path = item.isDirectory && !item.isParent
        ? (item.fullPath || this.joinPath(item.path, item.name))
        : ''
      const expanded = !!(
        (item.id && this.props.expandedMap[item.id]) ||
        (path && this.props.expandedMap[path])
      )
      const children = expanded
        ? this.props.getTreeChildren(type, path)
        : []
      return (
        <div
          className='sftp-tree-node'
          key={item.id}
        >
          {this.renderItem(item, level)}
          {
            expanded
              ? (
                <div className='sftp-tree-children'>
                  {this.renderBranch(children, level + 1)}
                </div>
                )
              : null
          }
        </div>
      )
    })
  }

  renderParent = () => {
    const { parentItem } = this.props
    return parentItem
      ? this.renderItem(parentItem, 0)
      : null
  }

  render () {
    const { fileList, height, type } = this.props
    const { speedQuery } = this.state
    const extra = this.props.sshSftpSplitView ? 200 : 260
    const containerHeight = Math.max(80, (height || 400) - extra)
    const props = {
      ref: this.containerRef,
      className: 'sftp-table-content sftp-tree-content overscroll-y relative',
      style: {
        height: containerHeight,
        overflow: 'auto'
      },
      tabIndex: 0,
      draggable: false,
      onClick: this.handleClick,
      onDoubleClick: this.handleDoubleClick,
      onKeyDown: this.onSpeedKey,
      onDragOver: this.onDragOver,
      onDragEnter: this.onDragEnter,
      onDragLeave: this.onDragLeave,
      onDrop: this.onDrop,
      onDragEnd: this.onDragEnd,
      onMouseDown: this.onTreeMouseDown,
      onDragStartCapture: (event) => blockSlideDrag(this, event)
    }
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
      <div className={classnames('sftp-table sftp-tree relative', { 'sftp-speed-on': !!speedQuery })}>
        <Dropdown {...ddProps}>
          <div
            {...props}
            onContextMenu={this.onContextMenuCapture}
          >
            {
              this.props.renderEmptyFile(
                type,
                {
                  setClickFileId: this.setClickFileId
                }
              )
            }
            {this.renderParent()}
            {this.renderBranch(fileList, 0)}
          </div>
        </Dropdown>
        {
          speedQuery
            ? <div className='sftp-speed-pop'>{speedQuery}</div>
            : null
        }
      </div>
    )
  }
}
