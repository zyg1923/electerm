/**
 * pass transfer list from props
 * when list changes, do transfer and other op
 */

import { Component } from 'react'
import Transports from './transports-ui-store'
import { statusMap } from '../../common/constants'
import { planFileTransfer } from '../../common/transfer-chunk'
import { refs, refsStatic, refsTransfers } from '../common/ref'

export default class TransportsActionStore extends Component {
  constructor (props) {
    super(props)
    this.pendingInitIds = new Set()
  }

  componentDidMount () {
    this.control()
    this._sessionWatch = setInterval(() => {
      this.failDeadSessionTransfers()
    }, 1500)
  }

  componentWillUnmount () {
    clearInterval(this._sessionWatch)
    this._sessionWatch = null
  }

  componentDidUpdate (prevProps) {
    const prevPool = Number(prevProps.config?.transferConcurrency)
    const nextPool = Number(this.props.config?.transferConcurrency)
    if (
      prevProps.fileTransferChanged !== this.props.fileTransferChanged ||
      prevPool !== nextPool
    ) {
      this.control()
    }
  }

  failDeadSessionTransfers = () => {
    const { store } = window
    const list = store.fileTransfers || []
    for (const t of list) {
      if (t.error || t.pausing || !t.inited) {
        continue
      }
      if (t.typeFrom !== 'remote' && t.typeTo !== 'remote') {
        continue
      }
      const tab = (store.tabs || []).find(row => row.id === t.tabId)
      const sftp = refs.get('sftp-' + t.tabId)
      const sftpDead = !sftp || !sftp.sftp
      const tabDead = !tab || tab.status === statusMap.error
      if (!sftpDead && !tabDead) {
        continue
      }
      const trid = `tr-${t.transferBatch || ''}-${t.id}`
      const inst = refsTransfers.get(trid)
      if (inst && typeof inst.onError === 'function') {
        inst.onError(new Error('连接已断开'))
      } else {
        refsStatic.get('transfer-queue')?.addToQueue('update', t.id, {
          error: '连接已断开',
          statusText: '错误',
          pausing: true,
          inited: false,
          waitingConfirm: false,
          speed: ''
        })
      }
    }
  }

  patchTransfer = (id, update) => {
    const q = refsStatic.get('transfer-queue')
    if (q && typeof q.addToQueue === 'function') {
      q.addToQueue('update', id, update)
      return
    }
    // Fallback if queue not mounted yet — still must start transfers
    window.store.updateTransfer?.(id, update)
  }

  control = async () => {
    const { store } = window
    const {
      fileTransfers
    } = store
    const now = Date.now()
    if (!this.pendingInitAt) {
      this.pendingInitAt = new Map()
    }
    // Drop stale pending locks (>3s) so a failed queue update cannot block forever
    this.pendingInitIds = new Set(
      Array.from(this.pendingInitIds).filter(id => {
        const transfer = fileTransfers.find(t => t.id === id)
        if (!transfer || transfer.inited === true) {
          this.pendingInitAt.delete(id)
          return false
        }
        const since = this.pendingInitAt.get(id) || now
        if (now - since > 3000) {
          this.pendingInitAt.delete(id)
          return false
        }
        return true
      })
    )

    // First loop: Handle same type transfers
    for (const t of fileTransfers) {
      const {
        typeTo,
        typeFrom,
        inited,
        id
      } = t
      if (typeTo === typeFrom && !inited && t.pausing !== true && !t.error) {
        this.patchTransfer(id, {
          inited: true
        })
      }
    }

    // Global thread pool cap. Each file defaults to 1 thread (desiredConcurrency);
    // multi-thread is opt-in per task and still clamped by free slots.
    const threadBudget = Math.max(1, Math.min(256, Number(store.config?.transferConcurrency) || 8))
    let usedThreads = 0
    for (const t of fileTransfers) {
      const running = t.typeTo !== t.typeFrom &&
        !t.error &&
        (t.inited || this.pendingInitIds.has(t.id)) &&
        t.pausing !== true
      if (!running) continue
      usedThreads += Math.max(1, Number(t.assignedConcurrency) || Number(t.concurrency) || 1)
    }

    // Oversell (e.g. pool shrunk 8→1 while a file still holds 8) must not
    // drop waiting tasks — just wait for slots. Never cancel unfinished work.
    if (usedThreads >= threadBudget) {
      return
    }

    const len = fileTransfers.length

    for (let i = 0; i < len; i++) {
      const tr = fileTransfers[i]
      const {
        typeTo,
        typeFrom,
        inited,
        id
      } = tr

      const isTransfer = typeTo !== typeFrom

      if (
        inited ||
        this.pendingInitIds.has(id) ||
        !isTransfer ||
        tr.pausing === true ||
        tr.error
      ) {
        continue
      }

      if (usedThreads >= threadBudget) {
        break
      }

      // Folders stay single-thread; files default to 1 unless user set more
      const isDir = !!(tr.fromFile?.isDirectory)
      const rawDesired = Number(tr.desiredConcurrency)
      const desired = isDir
        ? 1
        : (Number.isFinite(rawDesired) && rawDesired > 0 ? rawDesired : 1)
      const fileSize = Number(tr.size) || Number(tr.fromFile?.size) || 0
      const plan = planFileTransfer(store.config || {}, fileSize, {
        desiredConcurrency: desired
      })
      const free = threadBudget - usedThreads
      // Prefer user's desired count, but never above free pool slots
      const grant = Math.max(1, Math.min(plan.threads, free))
      if (grant <= 0 || free <= 0) {
        break
      }
      usedThreads += grant
      this.pendingInitIds.add(id)
      this.pendingInitAt.set(id, now)
      const label = grant > 1
        ? `${plan.chunkSizeValue}${plan.chunkSizeUnit} × ${grant}`
        : (plan.chunked ? `${plan.chunkSizeValue}${plan.chunkSizeUnit} × 1` : '不分片')
      this.patchTransfer(
        id,
        {
          inited: true,
          desiredConcurrency: desired,
          assignedConcurrency: grant,
          concurrency: grant,
          chunkSize: plan.chunkSize,
          chunked: grant > 1,
          chunkSizeValue: plan.chunkSizeValue,
          chunkSizeUnit: plan.chunkSizeUnit,
          transferSliceLabel: label
        }
      )
    }
  }

  render () {
    return (
      <Transports {...this.props} />
    )
  }
}
