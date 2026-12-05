import React, { Component } from 'react'
import {
  ArrowRightOutlined,
  LoadingOutlined,
  SunOutlined,
  MoonOutlined
} from '@ant-design/icons'
import message from '../common/message'
import { notification } from '../common/notification'
import SwitchLabel from '../common/switch'
import {
  Select,
  Button,
  Space,
  Tag
} from 'antd'
import deepCopy from 'json-deep-copy'
import Password from '../common/password'
import InputConfirm from '../common/input-confirm'
import InputNumberConfirm from '../common/input-number-confirm'
import TextareaConfirm from '../common/textarea-confirm'
import {
  settingMap,
  proxyHelpLink,
  webAppHiddenSettings
} from '../../common/constants'
import defaultSettings from '../../common/default-setting'
import Link from '../common/external-link'
import { chooseSaveDirectory } from '../../common/choose-save-folder'
import { getDefaultDownloadDir } from '../../common/transfer-chunk'
import ShowItem from '../common/show-item'
import { isNumber, isNaN } from 'lodash-es'
import createEditLangLink from '../../common/create-lang-edit-link'
import StartSession from './start-session-select'
import HelpIcon from '../common/help-icon'
import delay from '../../common/wait.js'
import isColorDark from '../../common/is-color-dark'
import DeepLinkControl from './deep-link-control'
import HotkeySetting from './hotkey'
import SettingLeftSidebarIcons from './setting-left-sidebar-icons'
import FontSelect from '../common/font-select'
import FontThemePreview from './font-theme-preview'
import './setting.styl'

const { Option } = Select
const e = window.translate

export default class SettingCommon extends Component {
  state = {
    ready: false,
    submittingPass: false,
    passInputFocused: false,
    placeholderLogin: window.pre.requireAuth ? '********' : e('notSet'),
    loginPass: '',
    previewThemeId: ''
  }

  componentDidMount () {
    this.timer = setTimeout(() => {
      this.setState({
        ready: true,
        previewThemeId: this.props.store.previewThemeId || ''
      })
    }, 0)
  }

  componentWillUnmount () {
    clearTimeout(this.timer)
    clearTimeout(this.timer1)
    if (this.props.store.previewThemeId) {
      this.props.store.previewThemeId = ''
    }
  }

  handleLoginSubmit = async () => {
    if (this.submitting) {
      return
    }
    this.submitting = true
    this.setState({
      submittingPass: true
    })
    const pass = this.state.loginPass
    const r = await window.pre.runGlobalAsync(
      'setPassword',
      pass
    )
    await delay(600)
    if (r === true) {
      window.pre.requireAuth = !!pass
      this.setState({
        loginPass: pass ? '********' : '',
        submittingPass: false,
        placeholderLogin: pass ? '********' : e('notSet')
      }, () => {
        this.submitting = false
      })
      message.success('OK')
    } else {
      this.setState({
        submittingPass: false
      }, () => {
        this.submitting = false
      })
    }
  }

  handleLoginPassFocus = () => {
    this.setState({
      passInputFocused: true
    })
  }

  blurPassInput = () => {
    this.setState({
      passInputFocused: false
    })
  }

  handleLoginPassBlur = () => {
    this.timer1 = setTimeout(
      this.blurPassInput, 300
    )
  }

  handleChangeLoginPass = e => {
    this.setState({
      loginPass: e.target.value
    })
  }

  handleResetAll = () => {
    this.saveConfig(
      deepCopy(defaultSettings)
    )
  }

  onChangeTimeout = sshReadyTimeout => {
    return this.saveConfig({
      sshReadyTimeout
    })
  }

  handleChangeLang = async language => {
    await this.saveConfig({
      language
    })
    notification.info({
      message: (
        <div>
          {e('saveLang')}
          <Button
            onClick={() => window.location.reload()}
            className='mg1l'
            size='small'
          >
            {e('restartNow')}
          </Button>
        </div>
      )
    })
  }

  handleChangeTerminalTheme = id => {
    this.setState({ previewThemeId: id })
    this.props.store.previewThemeDraft = null
    this.props.store.previewThemeId = id
  }

  handleApplyTheme = () => {
    const id = this.state.previewThemeId
    if (!id) {
      return
    }
    this.props.store.previewThemeId = ''
    this.props.store.setTheme(id)
    this.setState({ previewThemeId: '' })
  }

  handleChangeFont = (values) => {
    this.onChangeValue(
      (values || []).join(', '),
      'fontFamily'
    )
  }

  handleCustomCss = (value) => {
    this.onChangeValue(value, 'customCss')
  }

  onChangeValue = (value, name) => {
    if (name === 'useSystemTitleBar') {
      message.info(e('useSystemTitleBarTip'), 5)
    }
    if (name === 'disableConnectionHistory' && value) {
      window.store.history = []
    }
    this.saveConfig({
      [name]: value
    })
  }

  onChangeStartSessions = value => {
    this.onChangeValue(value, 'onStartSessions')
  }

  saveConfig = async (ext) => {
    const { config } = this.props
    if (ext.hotkey && ext.hotkey !== config.hotkey) {
      const res = await window.pre.runGlobalAsync('changeHotkey', ext.hotkey)
      if (!res) {
        message.warning(e('hotkeyNotOk'))
        delete ext.hotkey
      } else {
        message.success(e('saved'))
      }
    }
    this.props.store.setConfig(ext)
  }

  renderToggle = (name, extra = null) => {
    const checked = !!this.props.config[name]
    return (
      <div className='pd2b' key={'rt' + name}>
        <SwitchLabel
          checked={checked}
          label={e(name)}
          onChange={v => this.onChangeValue(v, name)}
        />
        {isNumber(extra) ? null : extra}
      </div>
    )
  }

  /** Reject empty/null/negative from InputNumber — fall back to default or min. */
  clampNumberSetting = (v, { min, max, fallback }) => {
    if (v === null || v === undefined || v === '') {
      return fallback
    }
    let n = Number(v)
    if (!Number.isFinite(n)) {
      return fallback
    }
    // Never allow negatives for these settings
    const floor = isNumber(min) ? Math.max(0, min) : 0
    if (n < floor) n = floor
    if (isNumber(max) && n > max) n = max
    return n
  }

  renderTransferChunkSize = () => {
    const { config } = this.props
    const unit = String(config.transferChunkSizeUnit || 'KB').toUpperCase()
    const unitSafe = ['KB', 'MB', 'GB'].includes(unit) ? unit : 'KB'
    let value = Number(config.transferChunkSize)
    if (!Number.isFinite(value) || value <= 0) {
      value = Number(config.transferChunkSizeKb) || 32
    }
    const limits = {
      KB: { min: 4, max: 8192, step: 8 },
      MB: { min: 1, max: 1024, step: 1 },
      GB: { min: 1, max: 8, step: 1 }
    }
    const lim = limits[unitSafe]
    const fallback = defaultSettings.transferChunkSize || 32
    return (
      <div className='pd2b transfer-chunk-size'>
        <div className='pd1b'>分片大小</div>
        <Space.Compact>
          <InputNumberConfirm
            value={value}
            min={lim.min}
            max={lim.max}
            step={lim.step}
            style={{ width: 160 }}
            onChange={v => {
              this.onChangeValue(
                this.clampNumberSetting(v, {
                  min: lim.min,
                  max: lim.max,
                  fallback
                }),
                'transferChunkSize'
              )
            }}
          />
          <Select
            value={unitSafe}
            style={{ width: 90 }}
            onChange={v => this.onChangeValue(v, 'transferChunkSizeUnit')}
            options={[
              { value: 'KB', label: 'KB' },
              { value: 'MB', label: 'MB' },
              { value: 'GB', label: 'GB' }
            ]}
          />
        </Space.Compact>
      </div>
    )
  }

  renderNumber = (name, options, title = '') => {
    let value = this.props.config[name]
    if (options.valueParser) {
      value = options.valueParser(value)
    }
    const defaultValue = defaultSettings[name]
    const {
      step = 1,
      min,
      max,
      cls,
      onChange
    } = options
    // Label stays outside the input — never put title into formatter (editable bug)
    const effectiveMin = isNumber(min) ? Math.max(0, min) : 0
    const fallback = Number.isFinite(Number(defaultValue))
      ? Number(defaultValue)
      : effectiveMin
    const safeChange = (v) => {
      const next = this.clampNumberSetting(v, {
        min: effectiveMin,
        max,
        fallback
      })
      if (onChange) {
        onChange(next)
      } else {
        this.onChangeValue(next, name)
      }
    }
    if (value === null || value === undefined || value === '' || !Number.isFinite(Number(value))) {
      value = fallback
    } else if (Number(value) < effectiveMin) {
      value = effectiveMin
    }
    const label = title
      ? `${title}${options.extraDesc || ''}`
      : ''
    return (
      <div className={`pd2b ${cls || ''}`}>
        {label ? <div className='pd1b'>{label}</div> : null}
        <InputNumberConfirm
          step={step}
          value={value}
          min={effectiveMin}
          max={max}
          onChange={safeChange}
          placeholder={defaultValue}
        />
      </div>
    )
  }

  renderText = (name, placeholder) => {
    const value = this.props.config[name]
    const defaultValue = defaultSettings[name]
    const onChange = (v) => this.onChangeValue(v, name)
    return (
      <div className='pd2b'>
        <InputConfirm
          value={value}
          onChange={onChange}
          placeholder={placeholder || defaultValue}
        />
      </div>
    )
  }

  renderTextExec = (name) => {
    const agrsProp = `${name}Args`
    const args = this.props.config[agrsProp]
    const value = this.props.config[name]
    const defaultValue = defaultSettings[name]
    const onChange = (v) => this.onChangeValue(v, name)
    const onChangeArgs = (v) => this.onChangeValue(v, agrsProp)
    const styleArg = {
      style: {
        width: '40%'
      }
    }
    return (
      <div className='pd2b'>
        <Space.Compact className='width-100'>
          <InputConfirm
            value={value}
            onChange={onChange}
            placeholder={defaultValue}
          />
          <Select
            {...styleArg}
            placeholder='args'
            onChange={onChangeArgs}
            value={args}
            mode='tags'
          >
            {
              args.map((arg, i) => {
                return (
                  <Option key={arg + '__' + i} value={arg}>
                    {arg}
                  </Option>
                )
              })
            }
          </Select>
        </Space.Compact>
      </div>
    )
  }

  renderReset = () => {
    return (
      <div className='pd1b pd1t'>
        <Button
          onClick={this.handleResetAll}
        >
          {e('resetAllToDefault')}
        </Button>
      </div>
    )
  }

  renderProxy () {
    const {
      enableGlobalProxy
    } = this.props.config
    return (
      <div className='pd1b'>
        <div className='pd1b'>
          <span className='pd1r'>
            {e('global')} {e('proxy')}
            <HelpIcon
              link={proxyHelpLink}
            />
          </span>
          <SwitchLabel
            checked={enableGlobalProxy}
            onChange={v => {
              this.onChangeValue(v, 'enableGlobalProxy')
            }}
          />
        </div>
        {
          this.renderText('proxy', 'socks5://127.0.0.1:1080')
        }
      </div>
    )
  }

  renderLoginPassAfter () {
    const {
      loginPass,
      submittingPass,
      passInputFocused
    } = this.state
    if (!loginPass && !passInputFocused) {
      return null
    } else if (
      submittingPass
    ) {
      return <LoadingOutlined />
    }
    return (
      <ArrowRightOutlined
        className='pointer'
        onClick={this.handleLoginSubmit}
      />
    )
  }

  renderLoginPass () {
    if (window.et.isWebApp) {
      return null
    }
    const {
      loginPass,
      submittingPass,
      placeholderLogin
    } = this.state
    const props = {
      value: loginPass,
      disabled: submittingPass,
      onFocus: this.handleLoginPassFocus,
      onBlur: this.handleLoginPassBlur,
      onChange: this.handleChangeLoginPass,
      suffix: this.renderLoginPassAfter(),
      placeholder: placeholderLogin
    }
    return (
      <div>
        <div className='pd1b'>{e('loginPassword')}</div>
        <div className='pd2b'>
          <Password
            {...props}
          />
        </div>
      </div>
    )
  }

  renderThemePreview (terminalThemes, savedTheme) {
    const id = this.state.previewThemeId || savedTheme
    const picked = (terminalThemes || []).find(d => d.id === id) || {}
    return (
      <FontThemePreview
        fontFamily={this.props.config.fontFamily}
        fontSize={this.props.config.fontSize}
        themeConfig={picked.themeConfig}
        uiThemeConfig={picked.uiThemeConfig}
      />
    )
  }

  render () {
    const { ready } = this.state
    if (!ready) {
      return (
        <div className='pd3 aligncenter'>
          <LoadingOutlined />
        </div>
      )
    }
    const { props } = this
    const {
      hotkey,
      language,
      theme,
      customCss
    } = props.config
    const {
      langs = []
    } = window.et
    const isWebApp = !!window.et.isWebApp
    const terminalThemes = props.store.getSidebarList(settingMap.terminalThemes)
    const pops = {
      onStartSessions: props.config.onStartSessions,
      bookmarks: props.bookmarks,
      bookmarkGroups: props.bookmarkGroups,
      workspaces: props.store.workspaces,
      onChangeStartSessions: this.onChangeStartSessions
    }
    const hotkeyProps = {
      hotkey,
      onSaveConfig: this.saveConfig
    }
    return (
      <div className='form-wrap pd1y pd2x'>
        <h2>{e('settings')}</h2>
        <SettingLeftSidebarIcons
          config={props.config}
          store={props.store}
        />
        {
          isWebApp
            ? null
            : (
              <HotkeySetting
                {...hotkeyProps}
              />
              )
        }
        <div className='pd1b'>{e('onStartBookmarks')}</div>
        <div className='pd2b'>
          <StartSession
            {...pops}
          />
        </div>
        {this.renderProxy()}
        {
          this.renderNumber('sshReadyTimeout', {
            step: 200,
            min: 100,
            cls: 'timeout-desc'
          }, e('timeoutDesc'))
        }
        {
          this.renderNumber('keepaliveInterval', {
            step: 1000,
            min: 0,
            max: 20000000,
            cls: 'keepalive-interval-desc',
            extraDesc: '(ms)'
          }, e('keepaliveIntervalDesc'))
        }
        <div className='pd1b bold'>大文件切片传输</div>
        <div className='pd2b'>
          <SwitchLabel
            checked={props.config.transferChunkEnabled !== false}
            label='启用分片'
            onChange={v => this.onChangeValue(!!v, 'transferChunkEnabled')}
          />
        </div>
        <div className='pd1b font12' style={{ opacity: 0.75 }}>
          开启后按分片大小切块。每个任务默认单线程；可在传输队列右键「设置线程数」改为多线程（不超过下方上限）。分段并发数是全局线程池上限：已占用的线程会跑完，排队任务等空位后再开传，不会丢弃未完成任务。
        </div>
        {this.renderTransferChunkSize()}
        {
          this.renderNumber('transferConcurrency', {
            step: 1,
            min: 1,
            max: 256,
            cls: 'transfer-concurrency'
          }, '全局线程池上限')
        }
        <div className='pd2b default-download-path-setting'>
          <div className='pd1b'>默认下载目录</div>
          <div className='pd1b font12' style={{ opacity: 0.75 }}>
            SSH 下载到本机时，若当前没有打开本地文件面板路径，则用此目录（空则用「终端设置 → 本地起始目录」，再否则用户主目录）。目录被删或不可用时会提示并可点链接回到此处修改。
          </div>
          <InputConfirm
            value={props.config.defaultDownloadPath || ''}
            onChange={v => this.onChangeValue(v || '', 'defaultDownloadPath')}
            placeholder={getDefaultDownloadDir() || '例如 D:\\Downloads'}
            addonAfter={
              <Button
                type='text'
                size='small'
                onClick={async () => {
                  const path = await chooseSaveDirectory({
                    title: '选择默认下载目录',
                    message: '选择默认下载目录',
                    defaultPath: props.config.defaultDownloadPath || getDefaultDownloadDir() || undefined
                  })
                  if (path) {
                    this.onChangeValue(path, 'defaultDownloadPath')
                  }
                }}
              >
                {e('chooseFolder')}
              </Button>
            }
          />
          {
            (props.config.defaultDownloadPath || getDefaultDownloadDir())
              ? (
                <div className='pd1t'>
                  <ShowItem to={props.config.defaultDownloadPath || getDefaultDownloadDir()} />
                </div>
                )
              : null
          }
        </div>
        {
          isWebApp
            ? null
            : (
              <>
                {this.renderNumber('opacity', {
                  step: 0.05,
                  min: 0.1,
                  max: 1,
                  cls: 'opacity'
                }, e('opacity'))}
                <div className='pd1b font12' style={{ opacity: 0.75, marginTop: -8 }}>
                  窗口整体透明度（1=不透明，越小越透，可看到后面的桌面/窗口；与文件分片无关）
                </div>
              </>
              )
        }

        <div className='pd2b'>
          <span className='inline-title mg1r'>{e('uiThemes')}</span>
          <Select
            onChange={this.handleChangeTerminalTheme}
            popupMatchSelectWidth={false}
            value={this.state.previewThemeId || theme}
          >
            {
              terminalThemes
                .filter(d => d.id && d.name && d.uiThemeConfig)
                .map(l => {
                  const { id, name, uiThemeConfig } = l
                  const { main, text } = uiThemeConfig
                  const isDark = isColorDark(main)
                  const txt = isDark ? <MoonOutlined /> : <SunOutlined />
                  const tag = (
                    <Tag
                      color={main}
                      className='mg1l'
                      variant='solid'
                      style={
                        {
                          color: text
                        }
                      }
                    >
                      {txt}
                    </Tag>
                  )
                  return (
                    <Option key={id} value={id}>
                      {tag} {name}
                    </Option>
                  )
                })
            }
          </Select>
          <Button
            className='mg1l'
            type='primary'
            disabled={!this.state.previewThemeId || this.state.previewThemeId === theme}
            onClick={this.handleApplyTheme}
          >
            {e('apply')}
          </Button>
          {
            this.state.previewThemeId && this.state.previewThemeId !== theme
              ? (
                <div className='pd1t' style={{ color: 'var(--text-dark)' }}>
                  当前是预览，点击「应用」后才会保存
                </div>
                )
              : null
          }
          {this.renderThemePreview(terminalThemes, theme)}
        </div>

        {
          this.renderNumber('fontSize', {
            step: 1,
            min: 8,
            max: 72
          }, e('fontSize'))
        }
        <div className='pd2b'>
          <span className='inline-title mg1r'>{e('fontFamily')}</span>
          <div style={{ display: 'inline-block', width: 320, verticalAlign: 'middle' }}>
            <FontSelect
              onChange={this.handleChangeFont}
              value={(props.config.fontFamily || '').split(/, */g).filter(d => d.trim())}
            />
          </div>
        </div>
        <FontThemePreview
          fontFamily={props.config.fontFamily}
          fontSize={props.config.fontSize}
          themeConfig={props.store.getThemeConfig()}
        />

        <div className='pd2b'>
          <span className='inline-title mg1r'>{e('customCss')}</span>
          <HelpIcon link='https://github.com/zyg1923/electerm/wiki/Custom-CSS-examples' />
          <TextareaConfirm
            onChange={this.handleCustomCss}
            value={customCss}
            rows={3}
          />
        </div>

        <div className='pd2b'>
          <span className='inline-title mg1r'>{e('language')}</span>
          <Select
            onChange={this.handleChangeLang}
            value={language}
            popupMatchSelectWidth={false}
          >
            {
              langs.map(l => {
                const { id, name } = l
                return (
                  <Option key={id} value={id}>{name}</Option>
                )
              })
            }
          </Select>
          <Link className='mg1l' to={createEditLangLink(language)}>{e('edit')}</Link>
        </div>
        <div className='pd1b'>{e('default')} {e('execWindows')}</div>
        {
          this.renderTextExec('execWindows')
        }
        <div className='pd1b'>{e('default')} {e('execMac')}</div>
        {
          this.renderTextExec('execMac')
        }
        <div className='pd1b'>{e('default')} {e('execLinux')}</div>
        {
          this.renderTextExec('execLinux')
        }
        <div className='pd1b'>{e('keyword2FA')}</div>
        {
          this.renderText('keyword2FA')
        }
        {
          [
            'autoRefreshWhenSwitchToSftp',
            'showHiddenFilesOnSftpStart',
            'screenReaderMode',
            'initDefaultTabOnStart',
            'disableConnectionHistory',
            'disableTransferHistory',
            'useSystemTitleBar',
            'confirmBeforeExit',
            'hideIP',
            'allowMultiInstance',
            'disableDeveloperTool',
            'switchTabOnHover',
            'disableTabIndex',
            'disableShortcutBar',
            'debug'
          ]
            .filter(name => !isWebApp || !webAppHiddenSettings.includes(name))
            .map(this.renderToggle)
        }
        {
          window.et.isWebApp
            ? null
            : (
              <div className='pd2b'>
                <Button onClick={() => window.pre.runGlobalAsync('openDevTools')}>
                  打开控制台
                </Button>
              </div>
              )
        }
        {
          window.et.isWebApp ? null : <DeepLinkControl />
        }
        {this.renderLoginPass()}
        {this.renderReset()}
      </div>
    )
  }
}
