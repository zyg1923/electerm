/**
 * Ops Center store extension
 */

import uid from '../common/uid'
import { insert } from '../common/db'
import {
  opsApprovalStatus
} from '../common/ops-constants'
import {
  buildDefaultRules,
  checkCommandNeedsApproval
} from '../components/ops/approval-gate'

export default Store => {
  Store.prototype.openOpsCenter = function (tab) {
    const { store } = window
    const showFloat = () => {
      store.opsCenterVisible = true
      store.opsCenterReveal = (store.opsCenterReveal || 0) + 1
    }
    // 取消上一轮「开窗后回写浮层」的异步回调，避免关了又被打开
    store._opsOpenSeq = (store._opsOpenSeq || 0) + 1
    const seq = store._opsOpenSeq
    try {
      const saved = store.opsUiState?.opsCenterTab || store.opsCenterTab || 'commands'
      // 显式传入 tab 时跳转；否则恢复上次打开的大页面
      store.opsCenterTab = tab || saved
      if (!tab) {
        store.opsUiState = {
          ...(store.opsUiState || {}),
          opsCenterTab: store.opsCenterTab
        }
      } else {
        store.setOpsCenterTab(tab)
      }

      // 纠正超出屏幕的位置，避免「点了但看不见」
      const layout = store.opsUiState?.opsCenterLayout || {}
      const left = Number(layout.left)
      const top = Number(layout.top)
      const w = Number(layout.width) || 880
      const h = Number(layout.height) || 520
      const vw = window.innerWidth || 1200
      const vh = window.innerHeight || 800
      const onScreen = Number.isFinite(left) && Number.isFinite(top) &&
        left < vw - 80 && top < vh - 40 &&
        left + w > 80 && top + 40 > 0
      if (layout.left != null && layout.top != null && !onScreen) {
        store.opsUiState = {
          ...(store.opsUiState || {}),
          opsCenterLayout: {
            ...layout,
            left: null,
            top: null
          }
        }
      }

      const standalone = (() => {
        try {
          return new URLSearchParams(window.location.search).get('standaloneOps') === '1'
        } catch (e) {
          return false
        }
      })()
      if (standalone) {
        showFloat()
        return
      }

      // Electron：只开系统独立窗（Alt+Tab）。绝不开「浮层+独立窗」双份。
      // layout 必须是可 structured-clone 的纯对象（manate Proxy 会报 could not be cloned）
      if (!window.et?.isWebApp && window.pre?.runGlobalAsync) {
        store.opsCenterVisible = false
        const raw = store.opsUiState?.opsCenterLayout || {}
        const layoutPlain = {
          width: raw.width != null ? Number(raw.width) : undefined,
          height: raw.height != null ? Number(raw.height) : undefined,
          left: raw.left == null ? null : Number(raw.left),
          top: raw.top == null ? null : Number(raw.top),
          diaryCalWidth: raw.diaryCalWidth != null ? Number(raw.diaryCalWidth) : undefined
        }
        const tabNow = String(store.opsCenterTab || 'commands')
        Promise.resolve().then(() => {
          if (seq !== window.store._opsOpenSeq) return null
          return window.pre.runGlobalAsync('openOpsWindow', {
            tab: tabNow,
            layout: layoutPlain
          })
        }).then((ok) => {
          if (ok == null) return
          if (seq !== window.store._opsOpenSeq) return
          if (ok) {
            window.store.opsCenterVisible = false
            console.info('[ops] native window ok')
          } else {
            console.warn('[ops] native window failed → float')
            showFloat()
          }
        }).catch((err) => {
          console.error('[ops] openOpsWindow', err)
          if (seq !== window.store._opsOpenSeq) return
          showFloat()
        })
        return
      }

      showFloat()
    } catch (err) {
      console.error('[ops] openOpsCenter failed', err)
      showFloat()
    }
  }

  Store.prototype.closeOpsCenter = function () {
    const { store } = window
    // 作废进行中的 open 回调，防止关掉后又被 then/showFloat 拉起
    store._opsOpenSeq = (store._opsOpenSeq || 0) + 1
    store.opsCenterVisible = false
    if (window.pre?.runGlobalAsync) {
      window.pre.runGlobalAsync('closeOpsWindow').catch(() => {})
    }
  }

  Store.prototype.setOpsCenterTab = function (tab) {
    window.store.opsCenterTab = tab
    window.store.opsUiState = {
      ...(window.store.opsUiState || {}),
      opsCenterTab: tab
    }
  }

  Store.prototype.setOpsCenterLayout = function (layout = {}) {
    const prev = window.store.opsUiState?.opsCenterLayout || {}
    const next = {
      ...prev,
      ...layout
    }
    ;['width', 'height', 'left', 'top', 'diaryCalWidth'].forEach((k) => {
      if (next[k] != null) next[k] = Math.round(Number(next[k]) || 0)
    })
    window.store.opsUiState = {
      ...(window.store.opsUiState || {}),
      opsCenterLayout: next
    }
    return next
  }

  Store.prototype.addOpsAuditLog = function (entry) {
    const { store } = window
    const row = {
      id: uid(),
      at: Date.now(),
      ...entry
    }
    store.opsAuditLogs.unshift(row)
    if (store.opsAuditLogs.length > 500) {
      store.opsAuditLogs.length = 500
    }
    return row
  }

  Store.prototype.addQuickRunLog = function (entry) {
    const { store } = window
    const row = {
      id: uid(),
      at: Date.now(),
      ...entry
    }
    if (!Array.isArray(store.opsQuickRunLogs)) {
      store.opsQuickRunLogs = []
    }
    store.opsQuickRunLogs.unshift(row)
    if (store.opsQuickRunLogs.length > 500) {
      store.opsQuickRunLogs.length = 500
    }
    return row
  }

  Store.prototype.clearQuickRunLogs = function () {
    window.store.opsQuickRunLogs = []
  }

  Store.prototype.createOpsTask = function (task) {
    const { store } = window
    const row = {
      id: task.id || uid(),
      createdAt: Date.now(),
      updatedAt: Date.now(),
      ...task
    }
    store.opsTasks.unshift(row)
    store.addOpsAuditLog({
      action: 'task-create',
      taskId: row.id,
      type: row.type,
      detail: { status: row.status }
    })
    return row
  }

  Store.prototype.updateOpsTask = function (id, patch) {
    const { store } = window
    const item = store.opsTasks.find(t => t.id === id)
    if (!item) return null
    Object.assign(item, patch, { updatedAt: Date.now() })
    return item
  }

  Store.prototype.checkOpsApproval = function (command, ctx = {}) {
    const { store } = window
    return checkCommandNeedsApproval(command, {
      rules: store.opsApprovalRules,
      whitelist: store.opsApprovalWhitelist,
      ...ctx
    })
  }

  Store.prototype.createApprovalRequest = function (payload) {
    const { store } = window
    const timeoutMin = payload.timeoutMinutes ?? store.config.opsApprovalTimeoutMinutes ?? 30
    const row = {
      id: uid(),
      submitterId: payload.submitterId || 'local',
      command: payload.command,
      targets: payload.targets || [],
      riskMatchedRules: payload.riskMatchedRules || [],
      status: opsApprovalStatus.pending,
      approvalMode: payload.approvalMode || 'modal',
      approverId: '',
      comment: '',
      expiresAt: Date.now() + timeoutMin * 60 * 1000,
      payload: payload.payload || null,
      createdAt: Date.now(),
      decidedAt: 0,
      executedAt: 0
    }
    store.opsApprovalRequests.unshift(row)
    store.addOpsAuditLog({
      action: 'approval-submit',
      requestId: row.id,
      detail: { command: row.command, targets: row.targets }
    })
    store.notifyOpsApproval(row)
    return row
  }

  Store.prototype.decideApproval = function (id, decision, comment = '') {
    const { store } = window
    const row = store.opsApprovalRequests.find(r => r.id === id)
    if (!row || row.status !== opsApprovalStatus.pending) return null

    if (row.expiresAt && Date.now() > row.expiresAt) {
      row.status = opsApprovalStatus.timeout
      row.decidedAt = Date.now()
      row.comment = comment || 'timeout'
      store.addOpsAuditLog({ action: 'approval-timeout', requestId: id })
      return row
    }

    row.status = decision === 'approve'
      ? opsApprovalStatus.approved
      : opsApprovalStatus.rejected
    row.comment = comment
    row.approverId = 'local'
    row.decidedAt = Date.now()
    store.addOpsAuditLog({
      action: decision === 'approve' ? 'approval-approve' : 'approval-reject',
      requestId: id,
      detail: { comment }
    })
    return row
  }

  Store.prototype.expireApprovals = function () {
    const { store } = window
    const now = Date.now()
    for (const row of store.opsApprovalRequests) {
      if (row.status === opsApprovalStatus.pending && row.expiresAt && now > row.expiresAt) {
        row.status = opsApprovalStatus.timeout
        row.decidedAt = now
        row.comment = row.comment || 'timeout'
        store.addOpsAuditLog({ action: 'approval-timeout', requestId: row.id })
      }
    }
  }

  Store.prototype.saveApprovalRules = function (rules) {
    window.store.opsApprovalRules = rules
  }

  Store.prototype.saveApprovalWhitelist = function (list) {
    window.store.opsApprovalWhitelist = list
  }

  Store.prototype.notifyOpsApproval = function (request) {
    const { store } = window
    try {
      import('../components/common/message').then(mod => {
        const message = mod.default
        message.warning?.(
          (window.translate?.('needsApproval') || '需要审批') + ': ' + (request.command || '').slice(0, 80)
        )
      }).catch(() => {})
    } catch (e) {}

    const webhook = store.config?.opsApprovalWebhook || store.opsApprovalWebhook
    if (webhook) {
      const body = {
        type: 'ops-approval',
        id: request.id,
        command: request.command,
        targets: request.targets,
        expiresAt: request.expiresAt,
        createdAt: request.createdAt
      }
      fetch(webhook, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      }).catch(err => {
        console.error('approval webhook failed', err)
        store.addOpsAuditLog({
          action: 'approval-webhook-fail',
          requestId: request.id,
          detail: { error: err.message, webhook }
        })
      })
      store.addOpsAuditLog({
        action: 'approval-webhook-sent',
        requestId: request.id,
        detail: { webhook }
      })
    }
  }

  Store.prototype.ensureOpsDefaults = async function () {
    const { store } = window
    if (!store.opsApprovalRules?.length) {
      const rules = buildDefaultRules()
      store.opsApprovalRules = rules
      // seed once into DB so next cold start has them even before watch
      for (const rule of rules) {
        try {
          await insert('opsApprovalRules', { _id: rule.id, ...rule })
        } catch (e) {}
      }
    }
    store.expireApprovals()
  }

  Store.prototype.loadOpsData = async function () {
    // data already loaded via dbNames in initData; just ensure defaults
    await window.store.ensureOpsDefaults()
  }
}
