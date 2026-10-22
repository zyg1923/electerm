import { auto } from 'manate/react'
import {
  Select,
  Dropdown,
  Badge,
  Switch
} from 'antd'
import {
  BarChartOutlined,
  TranslationOutlined,
  DoubleRightOutlined,
  FunctionOutlined,
  VerticalAlignBottomOutlined
} from '@ant-design/icons'
import './footer.styl'
import { statusMap, minTerminalFontSize, isWin } from '../../common/constants'
import { opsTaskStatus } from '../../common/ops-constants'
import { normalizeEncodeLabel } from '../../common/safe-text-decoder'
import BatchInput from './batch-input'
import encodes from '../bookmark-form/common/encodes'
import { refs } from '../common/ref'
import Modal from '../common/modal'
import Qm from '../quick-commands/quick-commands-select'
import TriggerSessionModal from '../triggers/trigger-session-modal'
import AIIcon from '../icons/ai-icon'
import { isAIDisabled } from '../../common/ai-feature'
import CmdHistory from './cmd-history'

const e = window.translate

const {
  Option
} = Select

export default auto(function FooterEntry (props) {
  function handleInfoPanel () {
    window.store.openInfoPanel()
  }

  function batchInput (cmd, selectedTabIds) {
    selectedTabIds.map(id => {
      return refs.get('term-' + id)
    }).forEach(term => {
      term?.batchInput(cmd)
    })
  }

  function currentEncoding () {
    const id = props.store.activeTabId
    const term = refs.get('term-' + id)
    const tab = props.store.currentTab
    return normalizeEncodeLabel(term?.encode || tab?.encode || 'utf-8')
  }

  function handleSwitchEncoding (encode) {
    const id = props.store.activeTabId
    const term = refs.get('term-' + id)
    let next = normalizeEncodeLabel(encode)
    try {
      if (term?.switchEncoding) {
        next = term.switchEncoding(next) || next
      }
    } catch (err) {
      next = 'utf-8'
      try {
        term?.switchEncoding?.(next)
      } catch (e2) {}
    }
    if (id) {
      window.store.updateTab(id, { encode: next })
    }
  }

  function currentLineDisplay () {
    // 只用 store.tab，保证 Switch 可开可关（manate 能追踪）
    const tab = props.store.currentTab
    return !!(tab?.showLineNumbers || tab?.singleLineDisplay)
  }

  function handleToggleLineDisplay (checked) {
    const id = props.store.activeTabId
    const term = refs.get('term-' + id)
    const on = !!checked
    if (id) {
      window.store.updateTab(id, {
        showLineNumbers: on,
        // 清掉旧字段，避免关不掉
        singleLineDisplay: false
      })
    }
    term?.setShowLineNumbers?.(on)
  }

  function handleScrollToBottom () {
    const id = props.store.activeTabId
    const term = refs.get('term-' + id)
    term?.scrollTerminalToBottom?.()
  }

  /** 切换管理员会重启本地终端并杀掉旧进程，检查是否有进行中的任务 */
  function getRunningWorkOnTab (tabId) {
    if (!tabId) return null
    const store = window.store
    const tab = store.tabs.find(t => t.id === tabId)
    const transfers = (store.fileTransfers || []).filter(t => t.tabId === tabId)
    const ops = (store.opsTasks || []).filter(t => {
      if (t.status !== opsTaskStatus.running && t.status !== 'running') return false
      if (t.tabId === tabId) return true
      const targets = t.meta?.targets || t.targets || []
      return Array.isArray(targets) && targets.includes(tabId)
    })
    const parts = []
    if (tab?.isTransporting || transfers.length) {
      parts.push(transfers.length ? `${transfers.length} 个文件传输` : '文件传输')
    }
    if (ops.length) {
      parts.push(`${ops.length} 个运维任务`)
    }
    if (!parts.length) return null
    return parts.join('、')
  }

  function isLoading () {
    const { currentTab } = props.store
    if (!currentTab) {
      return true
    }
    const {
      status
    } = currentTab
    return status !== statusMap.success
  }

  function renderBatchInputs () {
    const { store } = props
    const batchProps = {
      input: batchInput,
      tabs: store.tabs,
      batchInputSelectedTabIds: store.batchInputSelectedTabIds,
      activeTabId: store.activeTabId,
      isMobile: store.isMobile
    }
    return (
      <div className='terminal-footer-unit terminal-footer-center'>
        <BatchInput
          {...batchProps}
        />
      </div>
    )
  }

  function renderQuickCommands () {
    return (
      <div className='terminal-footer-unit terminal-footer-qm'>
        <Qm />
      </div>
    )
  }

  function renderTriggers () {
    const { store } = props
    const tab = store.currentTab
    let count = 0
    try {
      count = tab ? store.getEffectiveTriggers(tab).length : store.triggers.length
    } catch (err) {
      count = 0
    }
    return (
      <div className='terminal-footer-unit terminal-footer-triggers'>
        <Badge
          count={count}
          size='small'
          offset={[-2, 2]}
        >
          <FunctionOutlined
            onClick={() => store.toggleTriggerSessionModal(true)}
            className='pointer font14 terminal-trigger-icon'
            title={e('triggers')}
          />
        </Badge>
        <TriggerSessionModal store={store} />
      </div>
    )
  }

  function renderAIIcon () {
    return (
      <div className='terminal-footer-unit terminal-footer-ai'>
        <AIIcon
          onClick={window.store.handleOpenAIPanel}
        />
      </div>
    )
  }

  function renderEncodingInfo () {
    let encode = currentEncoding()
    const encodeOptions = encodes.includes(encode)
      ? encodes
      : [encode, ...encodes]
    const selectProps = {
      style: {
        minWidth: 72
      },
      value: encode,
      onChange: handleSwitchEncoding,
      size: 'small',
      variant: 'borderless',
      popupMatchSelectWidth: false,
      title: `${e('encode')}: ${String(encode).toUpperCase()}`
    }
    if (props.store.isMobile) {
      const items = encodeOptions.map(k => {
        return {
          key: k,
          label: k.toUpperCase(),
          onClick: () => handleSwitchEncoding(k)
        }
      })
      return (
        <div className='terminal-footer-unit terminal-footer-info'>
          <Dropdown
            menu={{ items }}
            placement='topRight'
            trigger={['click']}
          >
            <span
              className='pointer font12 mobile-encode-trigger'
              title={`${e('encode')}: ${String(encode).toUpperCase()}`}
            >
              <TranslationOutlined className='font16 mg1r' />
              {String(encode).toUpperCase()}
            </span>
          </Dropdown>
        </div>
      )
    }
    return (
      <div className='terminal-footer-unit terminal-footer-info'>
        <div className='fleft relative'>
          <Select
            {...selectProps}
          >
            {
              encodeOptions.map(k => {
                return (
                  <Option key={k} value={k}>
                    {k.toUpperCase()}
                  </Option>
                )
              })
            }
          </Select>
        </div>
      </div>
    )
  }

  function renderLineDisplayToggle () {
    const checked = currentLineDisplay()
    return (
      <div className='terminal-footer-unit terminal-footer-oneline' title='行显示：在输出左侧显示行号（第一行为 1）'>
        <span className='terminal-footer-oneline-label'>行显示</span>
        <Switch
          size='small'
          checked={checked}
          onChange={handleToggleLineDisplay}
        />
      </div>
    )
  }

  function renderScrollBottom () {
    return (
      <div className='terminal-footer-unit terminal-footer-scroll-bottom'>
        <VerticalAlignBottomOutlined
          className='pointer font14'
          title='滚动到底部'
          onClick={handleScrollToBottom}
        />
      </div>
    )
  }

  function renderInfoIcon () {
    const loading = isLoading()
    if (loading) {
      return null
    }
    return (
      <div className='terminal-footer-unit terminal-footer-info'>
        <BarChartOutlined
          onClick={handleInfoPanel}
          className='pointer font14 terminal-info-icon'
        />
      </div>
    )
  }

  function renderCmdHistory () {
    return (
      <div className='terminal-footer-unit terminal-footer-history'>
        <CmdHistory store={props.store} />
      </div>
    )
  }

  const zoomChoices = [50, 75, 100, 125, 150, 175, 200, 250, 300]

  function withCurrent (current) {
    const list = zoomChoices.includes(current)
      ? zoomChoices
      : [...zoomChoices, current].sort((a, b) => a - b)
    return list.map(n => ({ value: n, label: `${n}%` }))
  }

  function setUiZoom (percent) {
    props.store.zoom(percent / 100)
  }

  function setTermZoom (percent) {
    const inst = refs.get('term-' + props.store.activeTabId)
    if (!inst?.term) {
      return
    }
    const base = props.store.config?.fontSize || inst.term.options.fontSize
    const next = Math.max(minTerminalFontSize, Math.round(base * percent / 100))
    inst.originalFontSize = base
    inst.term.options.fontSize = next
    props.store.terminalFontSize = next
    props.store.terminalFontBase = base
    inst.setState({ fontSizeChanged: next !== base }, () => {
      inst.fitAndRefresh?.()
      setTimeout(() => inst.fitAndRefresh?.(), 60)
    })
  }

  function localShellOf (tab) {
    if (tab?.localShell === 'cmd' || tab?.localShell === 'powershell') {
      return tab.localShell
    }
    return /cmd\.exe$/i.test(String(tab?.execWindows || '')) ? 'cmd' : 'powershell'
  }

  function isLocalWindowsTab (tab) {
    if (!isWin || !tab || tab.host) {
      return false
    }
    return !tab.type || tab.type === 'local'
  }

  function doReopenLocalShell (shell, admin) {
    const id = props.store.activeTabId
    const execWindows = shell === 'cmd'
      ? 'System32/cmd.exe'
      : 'System32/WindowsPowerShell/v1.0/powershell.exe'
    window.store.updateTab(id, {
      execWindows,
      execWindowsArgs: [],
      localShell: shell,
      localAdmin: !!admin
    })
    // reloadTab 会关掉旧终端并杀掉进程，此前任务不会继续
    window.store.reloadTab(id)
  }

  function reopenLocalShell (shell, admin, { fromAdminToggle } = {}) {
    const id = props.store.activeTabId
    const work = getRunningWorkOnTab(id)
    const shellChanging = !fromAdminToggle
    // 管理员切换必确认；CMD/PowerShell 切换时若有进行中任务也确认
    if (work || fromAdminToggle) {
      const title = fromAdminToggle
        ? (admin ? '切换为管理员运行？' : '关闭管理员运行？')
        : '切换终端类型？'
      let tip
      if (work && shellChanging) {
        tip = `当前标签仍有进行中的任务（${work}）。切换会重启本地终端并中断这些任务，是否继续？`
      } else if (work && fromAdminToggle) {
        tip = `当前标签仍有进行中的任务（${work}）。切换会重启本地终端并中断这些任务，是否继续？`
      } else {
        tip = '切换管理员会重启本地终端，当前会话中未保存的输出/进程将丢失，是否继续？'
      }
      Modal.confirm({
        title,
        content: tip,
        okText: '继续切换 (Ctrl+Enter)',
        cancelText: '取消 (Esc)',
        onOk: () => doReopenLocalShell(shell, admin)
      })
      return
    }
    doReopenLocalShell(shell, admin)
  }

  function renderLocalShell () {
    const tab = props.store.currentTab
    // Show even when status is error/processing — otherwise a failed local
    // shell leaves an empty pane with no way to switch CMD/PowerShell.
    if (!isLocalWindowsTab(tab)) {
      return null
    }
    const shell = localShellOf(tab)
    const admin = !!tab.localAdmin
    return (
      <div className='terminal-footer-unit terminal-footer-shell'>
        <Select
          size='small'
          value={shell}
          popupMatchSelectWidth={false}
          options={[
            { value: 'powershell', label: 'PowerShell' },
            { value: 'cmd', label: 'CMD' }
          ]}
          onChange={(next) => reopenLocalShell(next, admin)}
        />
        <span className='terminal-footer-shell-admin'>管理员</span>
        <Switch
          size='small'
          checked={admin}
          onChange={(next) => reopenLocalShell(shell, next, { fromAdminToggle: true })}
        />
      </div>
    )
  }

  function renderZoomRatio () {
    const { store } = props
    const ui = Math.round((store.uiZoom || store.config?.zoom || 1) * 100)
    const base = store.terminalFontBase || store.config?.fontSize
    const size = store.terminalFontSize || base
    const inTerm = store.inActiveTerminal
    const term = inTerm && base > 0 && size > 0
      ? Math.round(size / base * 100)
      : null
    return (
      <div className='terminal-footer-zoom'>
        <span>界面</span>
        <Select
          size='small'
          value={ui}
          options={withCurrent(ui)}
          onChange={setUiZoom}
          popupMatchSelectWidth={false}
          placement='topRight'
        />
        {
          term == null
            ? null
            : (
              <>
                <span>终端</span>
                <Select
                  size='small'
                  value={term}
                  options={withCurrent(term)}
                  onChange={setTermZoom}
                  popupMatchSelectWidth={false}
                  placement='topRight'
                />
              </>
              )
        }
      </div>
    )
  }

  function handleShowSidebar () {
    window.store.toggleLeftSideBar()
  }

  const {
    leftSidePanelWidth,
    leftSideBarWidth,
    openedSideBar,
    inActiveTerminal
  } = props.store
  const w = leftSideBarWidth + leftSidePanelWidth
  // icon bar hidden: show a control on the left of the footer to bring the
  // sidebar back
  const showSidebarIcon = leftSideBarWidth === 0
    ? (
      <div className='terminal-footer-unit terminal-footer-show-sidebar'>
        <DoubleRightOutlined
          className='pointer font18 show-sidebar-icon'
          onClick={handleShowSidebar}
        />
      </div>
      )
    : null
  const sideProps = openedSideBar
    ? {
        className: 'main-footer',
        style: {
          left: `${w}px`
        }
      }
    : {
        className: 'main-footer'
      }
  if (
    !inActiveTerminal
  ) {
    return (
      <div className='main-footer' {...sideProps}>
        {showSidebarIcon}
        {renderZoomRatio()}
      </div>
    )
  }
  return (
    <div {...sideProps}>
      <div className='terminal-footer-flex'>
        {showSidebarIcon}
        {!isAIDisabled() && renderAIIcon()}
        {renderCmdHistory()}
        {renderQuickCommands()}
        {renderTriggers()}
        {renderBatchInputs()}
        {renderEncodingInfo()}
        {renderLineDisplayToggle()}
        {renderScrollBottom()}
        {renderInfoIcon()}
        {renderLocalShell()}
        {renderZoomRatio()}
      </div>
    </div>
  )
})
