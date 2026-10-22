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
    if (
      prevProps.fileTransferChanged !== this.props.fileTransferChanged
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

  control = async () => {
    const { store } = window
    const {
      fileTransfers
    } = store
    this.pendingInitIds = new Set(
      Array.from(this.pendingInitIds).filter(id => {
        const transfer = fileTransfers.find(t => t.id === id)
        return transfer && transfer.inited !== true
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
      if (typeTo === typeFrom && !inited) {
        refsStatic.get('transfer-queue')?.addToQueue(
          'update',
          id,
          {
            inited: true
          }
        )
      }
    }

    // Global thread pool: one file that takes all slots blocks the next files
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

      const fileSize = Number(tr.size) || Number(tr.fromFile?.size) || 0
      const plan = planFileTransfer(store.config || {}, fileSize)
      const free = threadBudget - usedThreads
      const grant = Math.max(1, Math.min(plan.threads, free))
      if (grant <= 0 || free <= 0) {
        break
      }
      usedThreads += grant
      this.pendingInitIds.add(id)
      const label = plan.chunked
        ? `${plan.chunkSizeValue}${plan.chunkSizeUnit} × ${grant}`
        : '不分片'
      refsStatic.get('transfer-queue')?.addToQueue(
        'update',
        id,
        {
          inited: true,
          assignedConcurrency: grant,
          concurrency: grant,
          chunkSize: plan.chunkSize,
          chunked: plan.chunked,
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
