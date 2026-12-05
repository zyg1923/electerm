/**
 * file list table header — pixel widths, name grows, drag-resize
 */

import { Component } from 'react'
import classnames from 'classnames'
import {
  DownOutlined,
  UpOutlined
} from '@ant-design/icons'
import {
  Dropdown
} from 'antd'
import { colMin, ROW_INDEX_WIDTH } from './sftp-col-width'

const e = window.translate

export default class FileListTableHeader extends Component {
  resizeState = null

  componentWillUnmount () {
    this.endResize()
  }

  startResize = (index, e) => {
    e.preventDefault()
    e.stopPropagation()
    const { properties } = this.props
    const left = properties[index]
    if (!left) return
    this.resizeState = {
      index,
      startX: e.clientX,
      startW: Number(left.size) || colMin(left.id)
    }
    window.addEventListener('mousemove', this.onResizeMove)
    window.addEventListener('mouseup', this.endResize)
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
  }

  onResizeMove = (e) => {
    if (!this.resizeState) return
    const { index, startX, startW } = this.resizeState
    const { properties } = this.props
    const id = properties[index]?.id
    const min = colMin(id)
    const nextW = Math.max(min, startW + (e.clientX - startX))
    const next = properties.map((p, i) => (
      i === index ? { ...p, size: nextW } : p
    ))
    this.props.onResizePx?.(next)
  }

  endResize = () => {
    if (!this.resizeState) return
    this.resizeState = null
    window.removeEventListener('mousemove', this.onResizeMove)
    window.removeEventListener('mouseup', this.endResize)
    document.body.style.cursor = ''
    document.body.style.userSelect = ''
  }

  renderHeaderItem = (item, index) => {
    const { id, size } = item
    const { sortDirection, sortProp } = this.props
    const isSorting = sortProp === id
    const isGrow = id === 'name'
    const cls = classnames(
      'sftp-header-item',
      'sftp-header-box',
      `shi-${id}`,
      'sftp-header-name',
      {
        'is-sorting': isSorting,
        'is-grow': isGrow
      },
      isSorting ? sortDirection : ''
    )
    const text = id === 'color' ? '颜色' : e(id || '')
    const directionIcon = isSorting
      ? (sortDirection === 'asc' ? <UpOutlined /> : <DownOutlined />)
      : null
    const w = Number(size) || colMin(id)
    const colStyle = isGrow
      ? { flex: `1 1 ${w}px`, minWidth: colMin(id) }
      : { width: w, flex: `0 0 ${w}px`, minWidth: colMin(id) }
    return (
      <div
        key={id}
        className={'sftp-header-col' + (isGrow ? ' is-grow' : '')}
        style={colStyle}
      >
        <div
          className={cls}
          data-id={id}
          title={id === 'color' ? '按色相 / 权重排序（点此切换）' : text}
          onClick={this.props.onClickName}
        >
          {directionIcon} {text}
        </div>
        <div
          className='sftp-col-resizer'
          title='拖动调整列宽'
          onMouseDown={(e) => this.startResize(index, e)}
        />
      </div>
    )
  }

  render () {
    const { properties, minWidth } = this.props
    const dropdownProps = {
      menu: {
        items: this.props.renderContextMenu(),
        onClick: this.props.onContextMenu
      },
      trigger: ['contextMenu']
    }
    return (
      <Dropdown {...dropdownProps}>
        <div
          className='sftp-file-table-header relative'
          style={{ minWidth }}
        >
          <div className='sftp-header-row' style={{ minWidth }}>
            <div
              className='sftp-header-col sftp-row-index-col'
              style={{ width: ROW_INDEX_WIDTH, flex: `0 0 ${ROW_INDEX_WIDTH}px`, minWidth: ROW_INDEX_WIDTH }}
              title='行号（按当前列表自上而下，Alt+数字跳转）'
            >
              <div className='sftp-header-item sftp-header-box shi-rowIndex'>#</div>
            </div>
            {properties.map(this.renderHeaderItem)}
          </div>
        </div>
      </Dropdown>
    )
  }
}
