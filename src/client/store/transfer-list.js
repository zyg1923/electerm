/**
 * file transfer list related functions
 */

import { createElement } from 'react'
import uid from '../common/uid'
import message from '../components/common/message'
import {
  resolveConflictsBeforeAdd,
  warnIfDownloadPathBad,
  isLocalDirAvailable
} from '../common/transfer-dest-guard'
import { getFolderFromFilePath } from '../components/sftp/file-read'
import { typeMap } from '../common/constants'

const { assign } = Object

function pathBasename (p) {
  const s = String(p || '').replace(/[\\/]+$/, '')
  if (!s) {
    return ''
  }
  const parts = s.split(/[\\/]/)
  return parts[parts.length - 1] || s
}

function ensureTransferNames (t) {
  if (!t.fromName) {
    t.fromName = t.fromFile?.name || pathBasename(t.fromPathReal || t.fromPath)
  }
  if (!t.toName) {
    t.toName = t.toFile?.name || pathBasename(t.toPathReal || t.toPath)
  }
  return t
}

async function warnLocalDestParents (items) {
  const dirs = new Set()
  for (const item of items || []) {
    if (item.typeTo !== typeMap.local) {
      continue
    }
    const full = item.toPathReal || item.toPath
    if (!full) {
      continue
    }
    const { path: dir } = getFolderFromFilePath(full, false)
    if (dir) {
      dirs.add(dir)
    }
  }
  for (const dir of dirs) {
    const ok = await isLocalDirAvailable(dir)
    if (!ok) {
      message.warning(createElement(
        'span',
        null,
        `目标文件夹不可用：${dir}。`,
        createElement(
          'a',
          {
            className: 'transfer-toast-link',
            href: '#',
            onClick: (e) => {
              e.preventDefault()
              e.stopPropagation()
              window.store.openDownloadPathSetting?.()
            }
          },
          '前往设置 / 修改默认下载目录'
        )
      ), 6)
      return false
    }
  }
  return true
}

export default Store => {
  Store.prototype.handleTransferTab = function (tab) {
    window.store.transferTab = tab
  }

  Store.prototype.updateTransfer = function (id, update) {
    const { fileTransfers } = window.store
    const index = fileTransfers.findIndex(t => t.id === id)
    if (index < 0) {
      return
    }
    assign(fileTransfers[index], update)
    if (update && (update.toPath || update.toPathReal || update.fromPath || update.fromPathReal)) {
      ensureTransferNames(fileTransfers[index])
    }
  }

  Store.prototype.addTransferList = function (items) {
    if (!items?.length) {
      return
    }
    const transferBatch = uid()
    const nextItems = items.map(t => {
      t.transferBatch = transferBatch
      // Default single-thread; multi-thread via transfer-queue context menu
      if (!(Number(t.desiredConcurrency) > 0)) {
        t.desiredConcurrency = 1
      }
      return ensureTransferNames(t)
    })

    // Async guards: path health + dest conflict — then push + toast
    ;(async () => {
      await warnIfDownloadPathBad()
      const parentOk = await warnLocalDestParents(nextItems)
      if (!parentOk) {
        // still allow enqueue — user may fix path via 修改目标路径
      }
      const resolved = await resolveConflictsBeforeAdd(nextItems)
      if (!resolved) {
        message.info('已取消加入传输队列')
        return
      }
      if (!resolved.length) {
        message.info('没有可加入的文件（均已跳过）')
        return
      }
      const { fileTransfers } = window.store
      fileTransfers.push(...resolved)
      const n = resolved.length
      message.info(createElement(
        'span',
        { className: 'transfer-added-toast' },
        `已加入传输队列（${n}）· `,
        createElement(
          'a',
          {
            className: 'transfer-toast-link',
            href: '#',
            onClick: (e) => {
              e.preventDefault()
              e.stopPropagation()
              window.store.openTransferPanel?.()
            }
          },
          '点击查看传输记录'
        )
      ), 3)
    })().catch(err => {
      console.error('[addTransferList]', err)
      message.error('加入传输队列失败')
    })
  }

  Store.prototype.pauseAll = function () {
    const { fileTransfers } = window.store
    window.store.pauseAllTransfer = true
    const len = fileTransfers.length
    for (let i = 0; i < len; i++) {
      fileTransfers[i].pausing = true
    }
  }

  Store.prototype.resumeAll = function () {
    const { fileTransfers } = window.store
    window.store.pauseAllTransfer = false
    const len = fileTransfers.length
    for (let i = 0; i < len; i++) {
      fileTransfers[i].pausing = false
    }
  }

  Store.prototype.cancelAll = function () {
    window.store.fileTransfers = []
  }
}
