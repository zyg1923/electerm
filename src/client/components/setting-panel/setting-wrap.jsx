/**
 * settings page
 */

import { Component } from 'react'
import Drawer from '../common/drawer'
import { CloseCircleOutlined } from '@ant-design/icons'
import AppDrag from '../tabs/app-drag'
import { hasSecondaryOverlay } from '../../common/esc-layer'
import './setting-wrap.styl'

export default class SettingWrap extends Component {
  componentDidMount () {
    this.bindEsc()
  }

  componentDidUpdate (prevProps) {
    if (prevProps.visible !== this.props.visible) {
      this.bindEsc()
    }
  }

  componentWillUnmount () {
    this.unbindEsc()
  }

  bindEsc = () => {
    this.unbindEsc()
    if (this.props.visible) {
      document.addEventListener('keydown', this.onKeyDown)
    }
  }

  unbindEsc = () => {
    document.removeEventListener('keydown', this.onKeyDown)
  }

  onKeyDown = (e) => {
    if (e.key !== 'Escape') {
      return
    }
    if (e.defaultPrevented) {
      return
    }
    // 二级菜单 / 下拉由全局 ESC 层优先关闭并拦截
    if (hasSecondaryOverlay()) {
      e.preventDefault()
      e.stopPropagation()
      return
    }
    if (document.querySelector('.ant-modal-root .ant-modal-wrap, .custom-modal-wrap')) {
      return
    }
    e.preventDefault()
    this.props.onCancel()
  }

  renderDrag () {
    return (
      <AppDrag />
    )
  }

  renderRightClose () {
    return (
      <CloseCircleOutlined
        className='close-setting-wrap-icon close-setting-wrap'
        onClick={this.props.onCancel}
      />
    )
  }

  render () {
    const pops = {
      open: this.props.visible,
      onClose: this.props.onCancel,
      className: 'setting-wrap',
      size: this.props.innerWidth - window.store.leftSideBarWidth,
      zIndex: 888,
      placement: 'left'
    }
    return (
      <Drawer
        {...pops}
      >
        {this.renderRightClose()}
        {
          this.props.useSystemTitleBar ? null : <AppDrag />
        }
        {this.props.children}
      </Drawer>
    )
  }
}
