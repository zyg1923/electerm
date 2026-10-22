/**
 * Left gutter showing 1-based buffer line indexes for the visible viewport.
 */
export const lineNumbersMixin = {
  scheduleLineNumbersRefresh () {
    if (!this.state?.showLineNumbers) return
    if (this._lineNumRaf) return
    this._lineNumRaf = requestAnimationFrame(() => {
      this._lineNumRaf = 0
      this.refreshLineNumbers()
    })
  },

  getTermCellHeight () {
    const term = this.term
    if (!term) return 16
    const h = term._core?._renderService?.dimensions?.css?.cell?.height
    if (h && h > 0) return h
    const vh = term._core?.viewport?._currentRowHeight
    if (vh && vh > 0) return vh
    return term.options?.fontSize ? term.options.fontSize * 1.2 : 16
  },

  getLineGutterWidth (maxLine) {
    const digits = Math.max(2, String(Math.max(1, maxLine)).length)
    return Math.max(36, 10 + digits * 8)
  },

  refreshLineNumbers () {
    const el = this.lineGutterRef?.current
    const term = this.term
    if (!el || !term || !this.state?.showLineNumbers) return
    const buffer = term.buffer?.active
    if (!buffer) return
    const rows = term.rows || 0
    const start = buffer.viewportY || 0
    const cellH = this.getTermCellHeight()
    const maxLine = start + rows
    const width = this.getLineGutterWidth(Math.max(buffer.length || 0, maxLine))
    const pad = this.terminalContentPad?.() || 0
    // Match .term-wrap-2 padding-top: calc(var(--term-pad) + 48px / zoom)
    const zoom = Number(getComputedStyle(document.documentElement).getPropertyValue('--app-zoom')) || 1
    const padTop = pad + (48 / zoom)

    if (this._lineGutterWidth !== width) {
      this._lineGutterWidth = width
      el.style.width = `${width}px`
      const host = this.domRef?.current
      if (host) {
        host.style.left = `${width}px`
      }
    }

    el.style.paddingTop = `${padTop}px`
    el.style.setProperty('--term-cell-height', `${cellH}px`)
    el.style.fontSize = `${term.options?.fontSize || 14}px`
    el.style.fontFamily = term.options?.fontFamily || 'monospace'

    let html = ''
    for (let i = 0; i < rows; i++) {
      // 第一行 index = 1
      const n = start + i + 1
      html += `<div class="term-line-num">${n}</div>`
    }
    el.innerHTML = html
  },

  setShowLineNumbers (enabled) {
    const on = !!enabled
    this.showLineNumbers = on
    if (!on) {
      this._lineGutterWidth = 0
      const host = this.domRef?.current
      if (host) {
        host.style.left = '0px'
      }
      if (this.lineGutterRef?.current) {
        this.lineGutterRef.current.innerHTML = ''
      }
    }
    this.setState({ showLineNumbers: on }, () => {
      if (on) {
        this.refreshLineNumbers()
      }
      // Width of xterm host changed — refit cols
      setTimeout(() => {
        this.fitAddon?.fit?.()
        this.scheduleLineNumbersRefresh()
      }, 0)
    })
  },

  bindLineNumbers (term) {
    if (this._lineNumbersBound) return
    this._lineNumbersBound = true
    term.onScroll(() => this.scheduleLineNumbersRefresh())
    term.onResize(() => this.scheduleLineNumbersRefresh())
    term.onWriteParsed(() => this.scheduleLineNumbersRefresh())
    if (this.props.tab?.showLineNumbers || this.props.tab?.singleLineDisplay) {
      this.setShowLineNumbers(true)
    }
  }
}
