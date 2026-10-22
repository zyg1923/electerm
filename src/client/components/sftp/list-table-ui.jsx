/**
 * file list table
 */

import { Component, createRef } from 'react'
import { Dropdown } from 'antd'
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
import { SPEED_IDLE_MS, nameHitsQuery, handleSpeedKey } from './speed-search'

const e = window.translate
const fileItemCls = 'sftp-item'
const onDragCls = 'sftp-ondrag'
const onDragOverCls = 'sftp-dragover'
const onMultiDragCls = 'sftp-dragover-multi'

export default class FileListTable extends Component {
  constructor (props) {
    super(props)
    this.state = {
      ...this.initFromProps(),
      scrollTop: 0,
      speedQuery: ''
    }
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

  componentWillUnmount () {
    clearTimeout(this.speedTimer)
  }

  componentDidUpdate (prevProps, prevState) {
    const prevList = prevProps.fileList
    const nextList = this.props.fileList
    const contentChanged = prevList.length !== nextList.length ||
      prevList.some((f, i) => f.id !== nextList[i].id)
    if (contentChanged) {
      if (this.containerRef.current) {
        this.containerRef.current.scrollTop = 0
      }
      this.setState({ scrollTop: 0 })
    }
    const query = this.state.speedQuery
    if (!query || query === prevState.speedQuery) {
      return
    }
    const idx = nextList.findIndex(item => nameHitsQuery(item, query))
    if (idx < 0 || !this.containerRef.current) {
      return
    }
    const top = idx * 36
    this.containerRef.current.scrollTop = top
    if (this.state.scrollTop !== top) {
      this.setState({ scrollTop: top })
    }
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

  onSpeedKey = (e) => {
    handleSpeedKey(e, this.state.speedQuery, this.setSpeedQuery)
  }

  onListMouseDown = (event) => {
    const el = this.containerRef.current
    if (el && document.activeElement !== el) {
      el.focus({ preventScroll: true })
    }
    beginSlideSelect(this, event)
  }

  onScroll = (e) => {
    this.setState({ scrollTop: e.target.scrollTop })
  }

  initFromProps = (pps = this.getPropsDefault()) => {
    const { length } = pps
    const size = (100 / length)
    const max = (100 - length * 2)
    const min = 2
    const properties = pps.map((name, i) => {
      return {
        id: name,
        max,
        min,
        size
      }
    })
    return {
      properties
    }
  }

  getPropsDefault = () => {
    return this.props.config.filePropsEnabled || [
      'name',
      'size',
      'modifyTime'
    ]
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
        max: 98,
        min: 2,
        size: 100
      }]
    }
    return this.state.properties
  }

  getPropsAll = () => {
    return [
      'name',
      'size',
      'modifyTime',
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

  onResize = size => {
    this.setState(old => {
      const { properties } = old
      const total = size.reduce((a, b) => a + b, 0)
      const newProps = properties.map((d, i) => {
        return {
          ...d,
          size: size[i] * 100 / total
        }
      })
      return {
        properties: newProps
      }
    })
  }

  renderTableHeader = () => {
    const headerProps = {
      renderContextMenu: this.renderContextMenu,
      onContextMenu: this.onContextMenu,
      onClickName: this.onClickName,
      onResize: this.onResize,
      properties: this.getRenderProperties(),
      sortDirection: this.props.sortDirection,
      sortProp: this.props.sortProp,
      maxWidth: this.props.width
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
    const id = e.target.getAttribute('data-id')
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
        label: e(p),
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
    const fileProps = {
      ...this.props.getFileProps(item, type),
      cls,
      properties: this.getRenderProperties(),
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

  renderParent = (type) => {
    const { parentItem } = this.props
    return parentItem
      ? this.renderItem(parentItem)
      : null
  }

  render () {
    const { fileList, height, type } = this.props
    const { speedQuery } = this.state
    const extra = this.props.sshSftpSplitView ? 148 : 194
    const containerHeight = Math.max(80, height - extra)
    const props = {
      ref: this.containerRef,
      className: 'sftp-table-content overscroll-y relative',
      style: {
        height: containerHeight
      },
      tabIndex: 0,
      draggable: false,
      onScroll: this.onScroll,
      onClick: this.handleClick,
      onDoubleClick: this.handleDoubleClick,
      onKeyDown: this.onSpeedKey,
      onDragOver: this.onDragOver,
      onDragEnter: this.onDragEnter,
      onDragLeave: this.onDragLeave,
      onDrop: this.onDrop,
      onDragEnd: this.onDragEnd,
      onMouseDown: this.onListMouseDown,
      onDragStartCapture: (event) => blockSlideDrag(this, event)
    }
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
        {this.renderTableHeader()}
        <Dropdown {...ddProps}>
          <div
            {...props}
          >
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
              scrollTop={this.state.scrollTop}
              containerHeight={containerHeight}
            />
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
