/**
 * SFTP 虚拟列表：自己监听滚动容器，不把 scrollTop 推回父级 setState。
 * 仅在可视窗口（按行量化）变化时重渲染，大幅减少滑动卡顿。
 */

import { Component, createRef } from 'react'
import { noteSftpListScroll } from './sftp-scroll-activity'

export const ITEM_SIZE = 36 // 32px 行高 + 4px margin
const OVERSCAN = 30

function windowFor (scrollTop, offsetTop, viewHeight, listLength) {
  const top = Number.isFinite(scrollTop) ? scrollTop : 0
  const height = Number.isFinite(viewHeight) ? Math.max(80, viewHeight) : 400
  const off = Number.isFinite(offsetTop) ? offsetTop : 0
  const startIndex = Math.max(
    0,
    Math.floor((top - off) / ITEM_SIZE) - OVERSCAN
  )
  const endIndex = Math.min(
    Math.max(0, listLength - 1),
    Math.ceil((top + height - off) / ITEM_SIZE) + OVERSCAN
  )
  return { startIndex, endIndex }
}

export default class VirtualList extends Component {
  rootRef = createRef()
  _offsetTop = 0
  _scroller = null
  _raf = null
  _pendingTop = 0

  state = {
    startIndex: 0,
    endIndex: 0
  }

  componentDidMount () {
    this.bindScroller()
    this.measureOffset()
    this.syncWindow(true)
  }

  componentDidUpdate (prev) {
    if (
      prev.containerHeight !== this.props.containerHeight ||
      prev.list !== this.props.list ||
      prev.list?.length !== this.props.list?.length
    ) {
      this.measureOffset()
      this.syncWindow(true)
    }
  }

  componentWillUnmount () {
    this.unbindScroller()
    if (this._raf) {
      cancelAnimationFrame(this._raf)
      this._raf = null
    }
  }

  bindScroller = () => {
    const root = this.rootRef.current
    if (!root) return
    const scroller = root.closest('.sftp-table-scroll')
    if (!scroller || scroller === this._scroller) return
    this.unbindScroller()
    this._scroller = scroller
    scroller.addEventListener('scroll', this.onScroll, { passive: true })
  }

  unbindScroller = () => {
    if (this._scroller) {
      this._scroller.removeEventListener('scroll', this.onScroll)
      this._scroller = null
    }
  }

  measureOffset = () => {
    const root = this.rootRef.current
    if (!root) return
    const scroller = this._scroller || root.closest('.sftp-table-scroll')
    let next = 0
    if (scroller) {
      next = root.getBoundingClientRect().top -
        scroller.getBoundingClientRect().top +
        scroller.scrollTop
    } else {
      next = root.offsetTop || 0
    }
    this._offsetTop = next
  }

  onScroll = () => {
    noteSftpListScroll()
    if (!this._scroller) return
    this._pendingTop = this._scroller.scrollTop
    if (this._raf) return
    this._raf = requestAnimationFrame(() => {
      this._raf = null
      this.syncWindow(false)
    })
  }

  syncWindow = (force = false) => {
    if (!this._scroller && this.rootRef.current) {
      this.bindScroller()
    }
    const list = Array.isArray(this.props.list) ? this.props.list : []
    const top = this._scroller
      ? this._scroller.scrollTop
      : this._pendingTop
    const viewH = this.props.containerHeight || this._scroller?.clientHeight || 400
    const { startIndex, endIndex } = windowFor(
      top,
      this._offsetTop,
      viewH,
      list.length
    )
    if (
      !force &&
      startIndex === this.state.startIndex &&
      endIndex === this.state.endIndex
    ) {
      return
    }
    this.setState({ startIndex, endIndex })
  }

  render () {
    const rawList = this.props.list
    const list = Array.isArray(rawList) ? rawList : []
    const { renderItem } = this.props
    let { startIndex, endIndex } = this.state
    if (list.length === 0) {
      startIndex = 0
      endIndex = -1
    } else {
      startIndex = Math.min(startIndex, list.length - 1)
      endIndex = Math.min(Math.max(endIndex, startIndex), list.length - 1)
    }

    const topSpacerHeight = Math.max(0, startIndex * ITEM_SIZE)
    const bottomSpacerHeight = Math.max(0, (list.length - endIndex - 1) * ITEM_SIZE)

    return (
      <div ref={this.rootRef} className='sftp-virtual-list'>
        <div style={{ height: topSpacerHeight }} aria-hidden='true' />
        {endIndex >= startIndex
          ? list.slice(startIndex, endIndex + 1).map((item, i) =>
            renderItem(item, startIndex + i)
          )
          : null}
        <div style={{ height: bottomSpacerHeight }} aria-hidden='true' />
      </div>
    )
  }
}
