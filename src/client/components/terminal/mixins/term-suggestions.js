import { debounce } from 'lodash-es'
import { refsStatic } from '../../common/ref.js'
import { isWin } from '../../../common/constants.js'
import { markTerminalInput } from '../../remote-monitor/session-monitor.js'
import { cdTargetFromCommand } from '../cd-path.js'
import { parseSlashCommandInput } from '../../../common/slash-commands.js'

/** How long after a keystroke we still treat terminal writes as echo (not process output). */
const SUGGEST_ECHO_WINDOW_MS = 500

/**
 * Command suggestions: reading the current input straight from the terminal
 * buffer, positioning the dropdown at the cursor, and the password prompt
 * variant triggered by the shell integration OSC sequences.
 */
export const suggestionsMixin = {
  getCursorPosition () {
    if (!this.term) return null

    // Get the active buffer and cursor position
    const buffer = this.term.buffer.active
    const cursorRow = buffer.cursorY
    const cursorCol = buffer.cursorX

    const termElement = this.term.element
    if (!termElement) return null

    // Measure against `.xterm-screen` (exact cols×rows grid). Using the outer
    // `.xterm` box includes padding/scrollbar and shifts ghost text up/sideways.
    const screen = termElement.querySelector('.xterm-screen') || termElement
    const screenRect = screen.getBoundingClientRect()
    if (!screenRect.width || !screenRect.height) return null

    const cellWidth = screenRect.width / this.term.cols
    const cellHeight = screenRect.height / this.term.rows

    // Prefer xterm's own css cell metrics when available (handles letter spacing)
    const cssDims = this.term._core?._renderService?.dimensions?.css?.cell
    const w = (cssDims?.width > 0) ? cssDims.width : cellWidth
    const h = (cssDims?.height > 0) ? cssDims.height : cellHeight

    // left/top of the cursor cell; `top` kept as bottom edge for dropdown anchor
    const left = Math.round(screenRect.left + (cursorCol * w))
    const top = Math.round(screenRect.top + ((cursorRow + 1) * h))

    return {
      cellWidth: w,
      cellHeight: h,
      left,
      top,
      // top edge of the cursor row — used by inline ghost text
      ghostTop: Math.round(screenRect.top + (cursorRow * h)),
      fontSize: this.term.options?.fontSize || 14,
      fontFamily: this.term.options?.fontFamily || 'monospace'
    }
  },

  closeSuggestions () {
    this._openSuggestionsDebounced?.cancel?.()
    refsStatic
      .get('terminal-suggestions')
      ?.closeSuggestions()
  },

  openSuggestions (cursorPos, data) {
    refsStatic
      .get('terminal-suggestions')
      ?.openSuggestions(cursorPos, data)
  },

  /**
   * True when shell integration says a command is executing (output streaming).
   */
  isCommandRunning () {
    return !!(
      this.cmdAddon?.hasShellIntegration?.() &&
      this.cmdAddon?.isCommandRunning?.()
    )
  },

  /**
   * Keystrokes that mean the user is editing a command line.
   * Control sequences must not reopen suggestions (e.g. after Esc dismiss
   * while a long build is still writing to the terminal).
   */
  isSuggestionTypingInput (d) {
    if (!d) return false
    if (d === '\r' || d === '\n') return false
    // Backspace / DEL — still editing the command
    if (d === '\b' || d === '\x7f') return true
    // ESC and CSI / SS3 sequences (arrows, etc.)
    if (d.charCodeAt(0) === 0x1b) return false
    // Other ASCII controls (Ctrl+C, Ctrl+L, ...)
    if (d.length === 1 && d.charCodeAt(0) < 0x20) return false
    return true
  },

  /**
   * Locate the command start after a shell prompt marker.
   * Prefer real shell markers (`# ` / `$ `). Do NOT treat `(base)` / `[host]`
   * closers (`) ` / `] `) as prompts — that broke conda prompts like
   * `(base) [root@host ~]# cd /`.
   * Returns -1 when no real prompt is found.
   */
  findPromptCommandStart (lineText) {
    // Primary markers only. Secondary `) ` / `] ` falsely match conda/bash
    // decorations such as `(base) ` and `[root@host ~]`.
    const promptEndings = ['$ ', '# ', '% ', '> ', '❯ ', 'λ ', '→ ']
    let commandStart = -1
    for (const ending of promptEndings) {
      const idx = lineText.lastIndexOf(ending)
      if (idx === -1) continue
      const next = idx + ending.length
      if (next < commandStart) continue
      // npm/yarn often print lines like `> vite build` — not a shell prompt
      if (ending === '> ') {
        const before = lineText.slice(0, idx)
        const lineStart = before.lastIndexOf('\n') + 1
        const prefix = before.slice(lineStart)
        if (!prefix.trim()) continue
      }
      commandStart = next
    }
    // `]#` / `]$` without requiring a trailing space (common PS1 tails).
    // Do not scan bare `$` — that breaks commands like `echo $HOME`.
    if (commandStart < 0) {
      const bracketHash = Math.max(
        lineText.lastIndexOf(']#'),
        lineText.lastIndexOf(']$')
      )
      if (bracketHash !== -1) {
        commandStart = bracketHash + 2
        if (lineText[commandStart] === ' ') commandStart += 1
      }
    }
    // PowerShell / cmd: `PS C:\foo>git`
    if (commandStart < 0) {
      const gt = lineText.lastIndexOf('>')
      if (gt !== -1) {
        const before = lineText.slice(0, gt)
        const lineStart = before.lastIndexOf('\n') + 1
        const prefix = before.slice(lineStart)
        if (
          prefix.trim() &&
          !/\d$/.test(prefix) &&
          !prefix.endsWith('>') &&
          (/^PS\s/i.test(prefix.trim()) ||
            /^[A-Za-z]:[\\/]/.test(prefix.trim()) ||
            /@/.test(prefix) ||
            /[\\/#~]/.test(prefix))
        ) {
          commandStart = gt + 1
        }
      }
    }
    return commandStart
  },

  /**
   * Read current input directly from terminal buffer
   * This is more reliable than tracking character-by-character
   */
  getCurrentInput () {
    if (!this.term) return ''

    const buffer = this.term.buffer.active
    const cursorY = buffer.cursorY
    const cursorX = buffer.cursorX
    const absoluteY = buffer.baseY + cursorY

    // Collect wrapped rows above the cursor so a long command is not truncated
    // to the last visual line (which broke suggestion replace / suffix glue).
    const promptEndings = ['$ ', '# ', '% ', '> ', '❯ ', 'λ ', '→ ']
    let lineText = ''
    const maxLookback = 8
    for (let y = absoluteY; y >= Math.max(0, absoluteY - maxLookback); y--) {
      const line = buffer.getLine(y)
      if (!line) break
      const end = y === absoluteY ? cursorX : (line.length || this.term.cols)
      const chunk = line.translateToString(true, 0, end)
      lineText = chunk + lineText
      if (y < absoluteY && !line.isWrapped) {
        break
      }
      // Stop once we clearly have a prompt on this assembled text
      if (promptEndings.some(p => lineText.includes(p)) || /[$#>]/.test(lineText)) {
        // keep looking one more unwrapped boundary only when still wrapped
        if (y < absoluteY && !line.isWrapped) break
      }
    }

    const commandStart = this.findPromptCommandStart(lineText)
    if (commandStart >= 0) {
      return lineText.slice(commandStart)
    }

    // Custom prompts we don't recognize: while the user is actively typing,
    // fall back to the assembled line so suggestions still work. When idle
    // (or only process output is moving the cursor), return empty so we do
    // not treat build/pull logs as a command.
    const age = Date.now() - (this._lastSuggestInputAt || 0)
    if (age <= SUGGEST_ECHO_WINDOW_MS && lineText) {
      return lineText
    }
    return ''
  },

  setCurrentInput (value) {
    this.currentInput = value
  },

  /**
   * Handle special input events for command history tracking
   * The actual input reading is done via getCurrentInput from buffer
   */
  handleInputEvent (d) {
    // Handle Enter - add command to history
    if (d === '\r' || d === '\n') {
      const currentCmd = this.getCurrentInput()
      const typed = currentCmd && currentCmd.trim()
      if (typed && this.shouldUseManualHistory()) {
        window.store.addCmdHistory(typed)
      }
      if (typed && /^(cls|clear)$/i.test(typed)) {
        this.prepareTypedLocalClear?.()
      }
      if (currentCmd && currentCmd.trim() === 'exit') {
        this.userTypeExit = true
      }
      this.closeSuggestions()
    }
  },

  onData (d) {
    markTerminalInput()
    this.handleInputEvent(d)
    // Skip normal suggestion logic when in password mode
    const suggestions = refsStatic.get('terminal-suggestions')
    if (suggestions?.state?.passwordMode) {
      if (d === '\r' || d === '\n') {
        this.closeSuggestions()
      }
      return
    }
    if (d === '\r' || d === '\n') {
      this.closeSuggestions()
      return
    }
    if (!this.isSuggestionTypingInput(d)) {
      return
    }
    // Do NOT gate on isCommandRunning here. Conda/JumpServer shells often
    // leave OSC 633 "running" stuck after PROMPT_COMMAND is rewritten, which
    // permanently killed suggestions. User keystrokes at a visible prompt
    // should always be allowed; streaming-output chase is handled in
    // onTerminalWrite instead.
    this._lastSuggestInputAt = Date.now()
    // User is typing again — allow suggestions after Esc dismiss
    suggestions?.clearDismissed?.()
    // Debounce open: normal suggestions and/or slash quick-commands (`/name`)
    this._debouncedOpenSuggestions()
  },

  /**
   * Called by AttachAddonCustom after data is written to the terminal buffer.
   * This fires after server echo arrives, so getCurrentInput() reflects the
   * latest state. We trigger a debounced suggestion refresh so the dropdown
   * updates correctly after backspace, delete, and other edits that rely on
   * server-side echo to update the buffer.
   *
   * Do not reopen after Esc, and do not chase scroll output (docker pull etc.).
   */
  onTerminalWrite () {
    const suggestions = refsStatic.get('terminal-suggestions')
    if (suggestions?.state?.passwordMode || suggestions?._userDismissed) {
      return
    }
    const age = Date.now() - (this._lastSuggestInputAt || 0)
    // Recent keystroke echo — open/refresh even if the pre-echo debounce
    // saw an empty buffer. Still skip when shell integration says a command
    // is running (output flood), unless we can still read a prompt line.
    if (age <= SUGGEST_ECHO_WINDOW_MS) {
      this._debouncedOpenSuggestions()
      return
    }
    // Stale writes (build logs, pull progress, …): never chase them as input.
    // Close only when the cursor no longer sits on a prompt command line.
    if (suggestions?.state?.showSuggestions) {
      const data = this.getCurrentInput()
      if (!data) {
        this.closeSuggestions()
      }
    }
  },

  // One debounced runner per terminal, so a keystroke does not trigger a
  // buffer read + layout + re-render for every character.
  _debouncedOpenSuggestions () {
    if (!this._openSuggestionsDebounced) {
      this._openSuggestionsDebounced = debounce(() => {
        const suggestions = refsStatic.get('terminal-suggestions')
        if (suggestions?._userDismissed) {
          return
        }
        const data = this.getCurrentInput()
        if (!data || data.length > 240 || data.includes('=>') || /[\r\n]/.test(data)) {
          if (suggestions?.state?.showSuggestions) {
            this.closeSuggestions()
          }
          return
        }
        const isSlash = parseSlashCommandInput(data) !== null
        if (!isSlash && !this.props.config.showCmdSuggestions) {
          this.closeSuggestions()
          return
        }
        const cursorPos = this.getCursorPosition()
        this.openSuggestions(cursorPos, data)
      }, 80)
    }
    this._openSuggestionsDebounced()
  },

  onPasswordPromptDetected () {
    window.store.notifyTabPasswordPrompt(this.props.tab.id)
    if (!this.props.config.showCmdSuggestions) {
      return
    }
    const cursorPos = this.getCursorPosition()
    if (cursorPos) {
      refsStatic
        .get('terminal-suggestions')
        ?.openPasswordSuggestions(cursorPos)
    }
  },

  onPasswordPromptCancelled () {
    window.store.clearTabPasswordPrompt(this.props.tab.id)
    const suggestions = refsStatic.get('terminal-suggestions')
    if (suggestions?.state?.passwordMode) {
      suggestions.closeSuggestions()
    }
  },

  getCmd () {
    return this.cmdAddon.getCurrentCommand()
  },

  getCwd () {
    // Use shell integration CWD if available
    if (this.cmdAddon && this.cmdAddon.hasShellIntegration()) {
      const cwd = this.cmdAddon.getCwd()
      if (cwd) {
        this.setCwd(cwd)
        return cwd
      }
    }
    // Fallback: no longer needed with shell integration
    return ''
  },

  setCwd (cwd) {
    this.props.setCwd(cwd, this.state.id)
  },

  followCdCommand (cmd) {
    if (!this.props.sftpPathFollowSsh || !cmd) {
      return
    }
    try {
      const cwd = this.cmdAddon?.getCwd?.() || ''
      const next = cdTargetFromCommand(cmd, cwd, {
        windows: !!(this.isLocal?.() && isWin)
      })
      if (next && next !== cwd) {
        this.setCwd(next)
      }
    } catch (e) {
      console.debug('follow cd failed', e)
    }
  },

  shouldUseManualHistory () {
    return !this.cmdAddon || !this.cmdAddon.hasShellIntegration()
  },

  parse (rawText) {
    let result = ''
    const len = rawText.length
    for (let i = 0; i < len; i++) {
      if (rawText[i] === '\b') {
        result = result.slice(0, -1)
      } else {
        result += rawText[i]
      }
    }
    return result
  }
}
