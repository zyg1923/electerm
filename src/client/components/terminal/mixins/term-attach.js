import { debounce } from 'lodash-es'
import message from '../../common/message'
import { notification } from '../../common/notification'
import { createSafeTextDecoder, normalizeEncodeLabel } from '../../../common/safe-text-decoder.js'
import AttachAddon from '../attach-addon-custom.js'
import { createTriggerManager } from '../automation/index.js'
import { isWin } from '../../../common/constants.js'
import { isUnsafeFilename } from '../../../common/file-drop-utils.js'

/**
 * Everything that writes to the session: the socket attach addon, encoding,
 * quick commands / batch input, and the automation trigger manager that runs
 * on incoming data.
 */
export const attachMixin = {
  async initAttachAddon () {
    this.attachAddon = new AttachAddon(
      this.term,
      this.socket,
      isWin && !this.isRemote()
    )
    const enc = normalizeEncodeLabel(this.encode || this.props.tab.encode || 'utf-8')
    const { decoder, label } = createSafeTextDecoder(enc)
    this.encode = label
    this.attachAddon.decoder = decoder
    await this.attachAddon.activate(this.term)
    if (this.osc52Addon) {
      this.osc52Addon.setSendData(this.attachAddon._sendData.bind(this.attachAddon))
    }
    this.initTriggerManager()
  },

  switchEncoding (encode) {
    const { decoder, label, ok } = createSafeTextDecoder(encode)
    this.encode = label
    if (this.attachAddon) {
      this.attachAddon.decoder = decoder
    }
    if (!ok) {
      message.warning(`编码 ${encode} 不受支持，已回退为 UTF-8`)
    }
    return label
  },

  scrollTerminalToBottom () {
    const term = this.term
    if (!term) return
    try {
      term._core?.scrollToBottom?.(true)
    } catch (e) {}
    term.scrollToBottom?.()
  },

  toggleKeepalive () {
    if (!this.attachAddon) {
      return false
    }
    this._keepaliveEnabled = !this._keepaliveEnabled
    this.attachAddon.setKeepalive(this._keepaliveEnabled)
    return this._keepaliveEnabled
  },

  batchInput (cmd) {
    this.attachAddon._sendData(cmd + '\r')
  },

  runQuickCommand (cmd, inputOnly = false) {
    if (this.term && this.attachAddon) {
      this.attachAddon._sendData(cmd + (inputOnly ? '' : '\r'))
      this.term.focus()
    }
  },

  cd (p) {
    if (isUnsafeFilename(p)) {
      return message.error('路径里有不能用的字符')
    }
    if (this.state?.loading || !this.attachAddon) {
      return message.warning('终端还在连接，等它出来再进入这个目录')
    }
    let cmd = `cd "${p}"`
    const winPath = /^[a-zA-Z]:[\\/]/.test(String(p || ''))
    if (winPath && this.isLocal?.() && isWin) {
      const shell = this.props.tab?.localShell
      const exec = String(this.props.tab?.execWindows || '')
      const isCmd = shell === 'cmd' || (!shell && /cmd\.exe$/i.test(exec))
      cmd = isCmd
        ? `cd /d "${p}"`
        : `Set-Location -LiteralPath '${String(p).replace(/'/g, "''")}'`
    }
    this.runQuickCommand(cmd)
  },

  initTriggerManager () {
    this.disposeTriggerManager()
    if (!this.attachAddon) {
      return
    }
    const attachAddon = this.attachAddon
    this.triggerManager = createTriggerManager({
      attachAddon,
      send: (payload) => {
        if (payload) {
          attachAddon._sendData(payload)
        }
      },
      getTriggers: () => {
        try {
          return window.store.getEffectiveTriggers(this.props.tab)
        } catch (e) {
          return []
        }
      },
      onFire: ({ rule, matched, kind }) => {
        if (kind === 'notify' && rule) {
          notification.warning({
            message: window.translate('triggers') + ': ' + (rule.name || rule.match?.value || ''),
            description: String(matched || '').slice(-240),
            duration: 6
          })
        }
      }
    })
  },

  refreshTriggers () {
    try {
      this.triggerManager?.refresh()
    } catch (e) {
      console.debug(e)
    }
  },

  disposeTriggerManager () {
    try {
      this.triggerManager?.dispose()
    } catch (e) {
      console.debug(e)
    }
    this.triggerManager = null
  },

  // Called by attach-addon-custom once per flushed write, so the tab badge
  // updates without one notification per network chunk.
  notifyOnData () {
    if (!this._notifyOnDataDebounced) {
      this._notifyOnDataDebounced = debounce(() => {
        window.store.notifyTabOnData(this.props.tab.id)
      }, 1000)
    }
    this._notifyOnDataDebounced()
  }
}
