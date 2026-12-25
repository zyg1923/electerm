import { Component } from 'manate/react/class-components'
import { refsStatic, refs } from '../common/ref'
import SuggestionItem from './cmd-item'
import { aiSuggestionsCache } from '../../common/cache'
import { appendMandatoryGuardrails } from '../ai/ai-guardrails'
import { isAIDisabled } from '../../common/ai-feature'
import classnames from 'classnames'
import {
  LoadingOutlined
} from '@ant-design/icons'
import { listLocalDirectory } from '../sftp/file-read'
import { fileTypeMap, isWin, terminalLocalType } from '../../common/constants'
import {
  BUILTIN_COMMANDS,
  parsePathCommand,
  isWindowsPathStyle,
  splitArgPath,
  resolveListDir,
  formatPathSuggestions
} from '../../common/builtin-cmd-suggestions'
import {
  parseSlashCommandInput,
  matchSlashQuickCommands
} from '../../common/slash-commands'

export default class TerminalCmdSuggestions extends Component {
  state = {
    cursorPosition: {},
    ghostPosition: null,
    showSuggestions: false,
    loadingAiSuggestions: false,
    aiSuggestions: [],
    cmdIsDescription: false,
    reverse: false,
    cmd: '',
    passwordMode: false,
    selectedIndex: 0,
    pathSuggestions: []
  }

  _pathToken = 0
  /** Esc / click-outside: stay closed until the user types again */
  _userDismissed = false

  componentDidMount () {
    refsStatic.add('terminal-suggestions', this)
  }

  clearDismissed = () => {
    this._userDismissed = false
  }

  componentDidUpdate (prevProps, prevState) {
    if (
      this.state.showSuggestions &&
      !this.state.passwordMode &&
      (prevState.cmd !== this.state.cmd || !prevState.showSuggestions)
    ) {
      this.fetchPathSuggestions(this.state.cmd)
    }
    if (prevState.selectedIndex !== this.state.selectedIndex) {
      this.scrollSelectedIntoView()
    }
  }

  componentWillUnmount () {
    refsStatic.remove('terminal-suggestions')
    document.removeEventListener('click', this.handleClickOutside)
    document.removeEventListener('keydown', this.handleKeyDown, true)
  }

  parseAiSuggestions = (aiResponse) => {
    try {
      return JSON.parse(aiResponse.response).map(d => {
        return {
          command: d,
          type: 'AI'
        }
      })
    } catch (e) {
      console.log('parseAiSuggestions error:', e)
      return []
    }
  }

  getAiSuggestions = async (event) => {
    event.stopPropagation()
    const { cmd } = this.state
    if (window.store.aiConfigMissing()) {
      window.store.toggleAIConfig()
    }
    this.setState({
      loadingAiSuggestions: true
    })
    const {
      config
    } = window.store
    const prompt = `give me max 5 command suggestions for user input: "${cmd}", return pure json format result only, no extra words, no markdown format, follow this format: ["command1","command2"...]`
    const cached = aiSuggestionsCache.get(cmd)
    if (cached) {
      this.setState({
        loadingAiSuggestions: false,
        aiSuggestions: cached
      })
      return
    }

    const aiResponse = aiSuggestionsCache.get(prompt) || await window.pre.runGlobalAsync(
      'AIchat',
      prompt,
      config.modelAI,
      appendMandatoryGuardrails(config.roleAI),
      config.baseURLAI,
      config.apiPathAI,
      config.apiKeyAI,
      config.proxyAI,
      false,
      config.authHeaderNameAI
    ).catch(
      window.store.onError
    )
    if (cmd !== this.state.cmd) {
      this.setState({
        loadingAiSuggestions: false
      })
      return
    }
    if (aiResponse && aiResponse.error) {
      this.setState({
        loadingAiSuggestions: false
      })
      return window.store.onError(
        new Error(aiResponse.error)
      )
    }
    this.setState({
      loadingAiSuggestions: false,
      aiSuggestions: this.parseAiSuggestions(aiResponse, cmd)
    })
  }

  /** Pin the suggestion panel to the viewport bottom-right. */
  buildCornerPosition = (cursorPosition) => {
    const line = cursorPosition?.cellHeight || 18
    const ghostTop = cursorPosition?.ghostTop != null
      ? cursorPosition.ghostTop
      : (cursorPosition?.top != null ? cursorPosition.top - line : 0)
    return {
      position: {
        right: 16,
        bottom: 16
      },
      // Bottom-anchored panel: AI sticky sits near the top of the panel
      reverse: true,
      ghostPosition: cursorPosition
        ? {
            left: cursorPosition.left,
            top: ghostTop,
            cellHeight: line,
            fontSize: cursorPosition.fontSize || 14,
            fontFamily: cursorPosition.fontFamily || 'monospace'
          }
        : null
    }
  }

  openSuggestions = (cursorPosition, cmd) => {
    if (this._userDismissed || this.state.passwordMode) {
      return
    }
    if (!cursorPosition || !cmd) {
      return
    }
    // Progress lines (docker build/pull) are not command input
    if (cmd.length > 240 || cmd.includes('=>') || /[\r\n]/.test(cmd)) {
      return
    }
    if (!this.state.showSuggestions) {
      document.addEventListener('click', this.handleClickOutside)
      document.addEventListener('keydown', this.handleKeyDown, true)
    }

    const { position, reverse, ghostPosition } = this.buildCornerPosition(cursorPosition)
    this._suggestionsCache = null
    this.setState({
      showSuggestions: true,
      cursorPosition: position,
      ghostPosition,
      cmd,
      reverse,
      passwordMode: false,
      selectedIndex: 0
    })
  }

  openPasswordSuggestions = (cursorPosition) => {
    this._userDismissed = false
    if (!this.state.showSuggestions) {
      document.addEventListener('click', this.handleClickOutside)
      document.addEventListener('keydown', this.handleKeyDown, true)
    }

    const { position, reverse, ghostPosition } = this.buildCornerPosition(cursorPosition)
    this.setState({
      showSuggestions: true,
      cursorPosition: position,
      ghostPosition,
      cmd: '',
      reverse,
      passwordMode: true
    })
  }

  closeSuggestions = () => {
    this._userDismissed = true
    document.removeEventListener('click', this.handleClickOutside)
    document.removeEventListener('keydown', this.handleKeyDown, true)
    // Cancel any pending echo-refresh so Esc / click-outside stick while
    // long-running command output is still flushing into the terminal.
    try {
      const tabId = window.store?.activeTabId
      const term = tabId ? refs.get('term-' + tabId) : null
      term?._openSuggestionsDebounced?.cancel?.()
    } catch (e) {
      // ignore
    }
    const {
      aiSuggestions
    } = this.state
    if (aiSuggestions.length) {
      aiSuggestionsCache.set(this.state.cmd, aiSuggestions)
      aiSuggestions.forEach(item => {
        window.store.addCmdHistory(item.command, 'aiCmdHistory')
      })
    }
    this._pathToken += 1
    this._suggestionsCache = null
    this.setState({
      showSuggestions: false,
      ghostPosition: null,
      aiSuggestions: [],
      passwordMode: false,
      selectedIndex: 0,
      pathSuggestions: []
    })
  }

  handleClickOutside = (event) => {
    const suggestionElement = document.querySelector('.terminal-suggestions-wrap')
    if (suggestionElement && !suggestionElement.contains(event.target)) {
      this.closeSuggestions()
    }
  }

  handleKeyDown = (event) => {
    if (!this.state.showSuggestions) {
      return
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      event.stopImmediatePropagation()
      this.closeSuggestions()
      return
    }
    const suggestions = this.state.passwordMode
      ? this.getPasswordSuggestions()
      : this.getSuggestions()
    if (!suggestions.length) {
      return
    }
    const len = suggestions.length
    const idx = Math.max(0, Math.min(this.state.selectedIndex, len - 1))
    // 需按住 Ctrl（Mac 为 Meta）再 ↑↓，避免抢走终端历史翻查
    if (event.key === 'ArrowDown' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault()
      event.stopPropagation()
      event.stopImmediatePropagation()
      this.setState({
        selectedIndex: (idx + 1) % len
      })
      return
    }
    if (event.key === 'ArrowUp' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault()
      event.stopPropagation()
      event.stopImmediatePropagation()
      this.setState({
        selectedIndex: (idx - 1 + len) % len
      })
      return
    }
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      const item = suggestions[idx]
      if (!item) {
        return
      }
      event.preventDefault()
      event.stopPropagation()
      event.stopImmediatePropagation()
      this.handleSelect(item)
    }
  }

  scrollSelectedIntoView = () => {
    const el = document.querySelector('.suggestion-item.selected')
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'nearest' })
    }
  }

  getPathContext = () => {
    const tabId = window.store.activeTabId
    const terminal = refs.get('term-' + tabId)
    const sftpComp = refs.get('sftp-' + tabId)
    const tab = window.store.currentTab || {}
    const isRemote = !!(tab.host || tab.authType || tab.type === 'ssh')
    let cwd = ''
    try {
      cwd = terminal?.getCwd?.() || ''
    } catch {
      cwd = ''
    }
    if (!cwd && sftpComp?.state) {
      cwd = isRemote ? sftpComp.state.remotePath : sftpComp.state.localPath
    }
    const win = isWindowsPathStyle(cwd, isRemote)
    return { cwd, win, isRemote, sftpComp }
  }

  listPathEntries = async (listDir, isRemote, sftpComp) => {
    if (!listDir || listDir.startsWith('~')) {
      return []
    }
    if (sftpComp?.state) {
      const current = isRemote ? sftpComp.state.remotePath : sftpComp.state.localPath
      if (current && current.replace(/[\\/]+$/, '') === listDir.replace(/[\\/]+$/, '')) {
        const arr = isRemote ? sftpComp.state.remote : sftpComp.state.local
        return Array.isArray(arr) ? arr : []
      }
    }
    if (isRemote) {
      const sftp = sftpComp?.sftp
      if (!sftp || typeof sftp.list !== 'function') {
        return []
      }
      try {
        const arr = await sftp.list(listDir)
        return (arr || []).map(item => ({
          name: item.name,
          isDirectory: item.type === fileTypeMap.directory
        }))
      } catch {
        return []
      }
    }
    try {
      const arr = await listLocalDirectory(listDir)
      return arr || []
    } catch {
      return []
    }
  }

  fetchPathSuggestions = async (cmd) => {
    const parsed = parsePathCommand(cmd)
    if (!parsed || (parsed.arg && parsed.arg.startsWith('-'))) {
      if (this.state.pathSuggestions.length) {
        this.setState({ pathSuggestions: [] })
      }
      return
    }
    const token = ++this._pathToken
    const { cwd, win, isRemote, sftpComp } = this.getPathContext()
    const { dirRel } = splitArgPath(parsed.arg, win)
    const listDir = resolveListDir(cwd, dirRel, win)
    const entries = await this.listPathEntries(listDir, isRemote, sftpComp)
    if (token !== this._pathToken) {
      return
    }
    this._suggestionsCache = null
    this.setState({
      pathSuggestions: formatPathSuggestions(cmd, entries, { win }),
      selectedIndex: 0
    })
  }

  handleDelete = (item) => {
    window.store.deleteCmdHistory(item.command)
  }

  handleSelect = (item) => {
    const { activeTabId } = window.store
    const terminal = refs.get('term-' + activeTabId)
    if (!terminal) {
      console.log('No active terminal found')
      this.closeSuggestions()
      return
    }

    if (item.type === 'PW') {
      try {
        // Send password + Enter directly, no backspace needed
        terminal.attachAddon._sendData(item.command + '\r')
        terminal.attachAddon._passwordPromptDetected = false
        terminal.attachAddon._lastOutputLine = ''
      } catch (e) {
        console.error('Failed to send password:', e)
      }
      terminal.term.focus()
      this.closeSuggestions()
      return
    }

    // Slash quick-command: clear `/name args` then run with those args
    if (item.type === 'S' && item.qmId) {
      const currentInput = terminal.getCurrentInput() || ''
      const parsed = parseSlashCommandInput(currentInput)
      const slashArgs = item.slashArgs != null
        ? item.slashArgs
        : (parsed?.args || '')
      if (currentInput) {
        try {
          terminal.attachAddon._sendData('\b'.repeat(currentInput.length))
        } catch (e) {
          console.error('Failed to clear slash input:', e)
        }
      }
      terminal.setCurrentInput('')
      this.closeSuggestions()
      // Slash picker: fill only — user presses Enter themselves to run
      window.store.runQuickCommandItem(item.qmId, slashArgs, { inputOnly: true })
      terminal.term.focus()
      return
    }

    const { command } = item
    // Read current input from buffer directly to avoid stale state
    // (onData fires before echo, so this.state.cmd may lag behind)
    const currentInput = terminal.getCurrentInput() || ''
    // NEVER "suffix-append" when command.startsWith(currentInput): if
    // getCurrentInput() is short/stale (e.g. only "cat") while the line is
    // already "cat /work/.../.envcat", slicing would send " /work/.../.env"
    // and glue it onto the real line → "….envcat /work/.../.env".
    const tab = window.store.currentTab || {}
    const winLocal = isWin && (
      tab.type === terminalLocalType ||
      (!tab.host && !tab.authType && tab.type !== 'ssh')
    )
    let txt
    if (winLocal) {
      txt = (currentInput ? '\b'.repeat(currentInput.length) : '') + command
    } else {
      // Ctrl+U: kill whole readline line (bash/zsh), then type replacement
      txt = '\x15' + command
    }
    terminal.attachAddon._sendData(txt)
    // Update the terminal's currentInput to reflect the full command
    terminal.setCurrentInput(command)
    terminal.term.focus()
    this.closeSuggestions()
  }

  processCommands = (commands = [], type, uniqueCommands, res) => {
    const { cmd } = this.state
    commands
      .filter(command => command && command.startsWith(cmd))
      .forEach(command => {
        if (!uniqueCommands.has(command)) {
          uniqueCommands.add(command)
          res.push({
            // Use stable key to avoid React re-mounting items on every render
            id: type + ':' + command,
            command,
            type
          })
        }
      })
  }

  getPasswordSuggestions = () => {
    const bookmarks = window.store.bookmarks || []
    const seen = new Set()
    const res = []
    for (const b of bookmarks) {
      if (b.password && !seen.has(b.password)) {
        seen.add(b.password)
        res.push({
          id: 'PW:' + b.password,
          command: b.password,
          type: 'PW',
          hint: [b.username, [b.host, b.port].filter(Boolean).join(':')].filter(Boolean).join('@')
        })
      }
    }
    return this.state.reverse ? res.reverse() : res
  }

  _suggestionsCache = null
  _suggestionsCacheKey = ''

  getSuggestions = () => {
    // Memoize: only recompute when cmd, aiSuggestions, or props change
    const { cmd, aiSuggestions, pathSuggestions } = this.state
    const { suggestions } = this.props
    const slashParsed = parseSlashCommandInput(cmd)
    const slashItems = slashParsed
      ? matchSlashQuickCommands(
        slashParsed.query,
        window.store.currentQuickCommands,
        slashParsed.args
      )
      : []
    const cacheKey = cmd + '|' + (aiSuggestions?.length || 0) + '|' + (pathSuggestions?.length || 0) + '|' + (suggestions?.history?.length || 0) + '|' + (suggestions?.batch?.length || 0) + '|' + (suggestions?.quick?.length || 0) + '|S' + slashItems.map(i => i.id + ':' + (i.slashArgs || '')).join(',')
    if (this._suggestionsCache && this._suggestionsCacheKey === cacheKey) {
      return this._suggestionsCache
    }
    const uniqueCommands = new Set()
    const {
      history = [],
      batch = [],
      quick = []
    } = suggestions || {}
    const res = []
    // Slash mode: prefer named quick commands (`/name args`) over prefix matches
    if (slashParsed) {
      for (const item of slashItems) {
        uniqueCommands.add(item.id)
        res.push(item)
      }
    } else {
      this.processCommands(pathSuggestions, 'P', uniqueCommands, res)
      this.processCommands(history, 'H', uniqueCommands, res)
      this.processCommands(BUILTIN_COMMANDS, 'C', uniqueCommands, res)
      this.processCommands(quick, 'Q', uniqueCommands, res)
      this.processCommands(batch, 'B', uniqueCommands, res)
      aiSuggestions
        .forEach(item => {
          if (!uniqueCommands.has(item.command)) {
            uniqueCommands.add(item.command)
          }
          res.push({
            id: 'AI:' + item.command,
            ...item
          })
        })
    }
    const capped = res.slice(0, 50)
    this._suggestionsCache = capped
    this._suggestionsCacheKey = cacheKey
    return capped
  }

  renderAIIcon () {
    const e = window.translate
    const {
      loadingAiSuggestions
    } = this.state
    if (loadingAiSuggestions) {
      return (
        <>
          <LoadingOutlined /> {e('getAiSuggestions')}
        </>
      )
    }
    const aiProps = {
      onClick: this.getAiSuggestions,
      className: 'pointer'
    }
    return (
      <div {...aiProps}>
        {e('getAiSuggestions')}
      </div>
    )
  }

  renderHint () {
    const lang = window.store?.config?.language || window.initLanguage || ''
    const zh = String(lang).startsWith('zh')
    const slash = parseSlashCommandInput(this.state.cmd)
    const txt = slash
      ? (zh
          ? '斜杠命令 · 可带参：/名称 参数… · Ctrl+↑↓ 选择，Ctrl+回车 填入（不执行）'
          : 'Slash · /name args… · Ctrl+↑↓ select, Ctrl+Enter fill (no run)')
      : (zh
          ? 'Ctrl+↑↓ 选择，Ctrl+回车 确认，Esc 关闭'
          : 'Ctrl+↑↓ select, Ctrl+Enter confirm, Esc close')
    return (
      <div className='terminal-suggestions-hint'>
        {txt}
      </div>
    )
  }

  /** Gray italic remainder of the first/selected candidate after the typed cmd. */
  renderGhost (suggestions, selectedIndex) {
    const { ghostPosition, cmd, passwordMode, showSuggestions } = this.state
    if (!showSuggestions || passwordMode || !ghostPosition || !cmd) {
      return null
    }
    const item = suggestions[selectedIndex] || suggestions[0]
    const command = item?.command
    if (!command || !command.startsWith(cmd)) {
      return null
    }
    const suffix = command.slice(cmd.length)
    if (!suffix) {
      return null
    }
    const {
      left,
      top,
      cellHeight,
      fontSize,
      fontFamily
    } = ghostPosition
    return (
      <div
        className='terminal-suggest-ghost'
        style={{
          left,
          top,
          height: cellHeight,
          fontSize: fontSize || 14,
          fontFamily: fontFamily || 'monospace'
        }}
      >
        {suffix}
      </div>
    )
  }

  renderSticky (pos) {
    const {
      reverse,
      cmd
    } = this.state
    // Slash quick-command mode does not use AI suggestions
    if (parseSlashCommandInput(cmd) !== null) {
      return null
    }
    if (isAIDisabled()) {
      return null
    }
    if (
      (pos === 'top' && !reverse) ||
      (pos === 'bottom' && reverse)
    ) {
      return null
    }
    return (
      <div className='terminal-suggestions-sticky'>
        {this.renderAIIcon()}
      </div>
    )
  }

  render () {
    const { showSuggestions, cursorPosition, reverse, passwordMode } = this.state
    if (!showSuggestions) {
      return null
    }
    const suggestions = passwordMode
      ? this.getPasswordSuggestions()
      : this.getSuggestions()
    const selectedIndex = Math.max(0, Math.min(this.state.selectedIndex, Math.max(suggestions.length - 1, 0)))
    const cls = classnames('terminal-suggestions-wrap', {
      reverse
    })
    return (
      <>
        {this.renderGhost(suggestions, selectedIndex)}
        <div className={cls} style={cursorPosition}>
          {!passwordMode && this.renderSticky('top')}
          <div className='terminal-suggestions-list'>
            {
              suggestions.map((item, index) => {
                return (
                  <SuggestionItem
                    key={item.id}
                    item={item}
                    selected={index === selectedIndex}
                    onSelect={this.handleSelect}
                    onDelete={this.handleDelete}
                  />
                )
              })
            }
          </div>
          {this.renderHint()}
          {!passwordMode && this.renderSticky('bottom')}
        </div>
      </>
    )
  }
}
