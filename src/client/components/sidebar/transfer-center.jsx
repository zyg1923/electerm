/**
 * Transfer queue and history. Same drawer as settings, without the settings tabs.
 */

import { createElement, useEffect, useMemo, useRef, useState } from 'react'
import { Button, Dropdown, Input, InputNumber, Modal as AntModal, Pagination, Progress, Space, Table, Tooltip } from 'antd'
import copy from 'json-deep-copy'
import uid from '../../common/uid'
import newTerm from '../../common/new-terminal'
import { refs, refsStatic, refsTransfers } from '../common/ref'
import message from '../common/message'
import time from '../../common/time'
import { formatBytes, formatBytesPair, formatSpeed } from '../../common/byte-format'
import { formatTransferSliceInfo, getDefaultDownloadDir } from '../../common/transfer-chunk'
import { statusMap, fileActions, paneMap } from '../../common/constants'
import { getFolderFromFilePath } from '../sftp/file-read'
import resolve from '../../common/resolve'
import { chooseSaveDirectory } from '../../common/choose-save-folder'
import { isLocalDirAvailable, checkDestExists } from '../../common/transfer-dest-guard'
import Modal from '../common/modal'
import './transfer-history.styl'

const TABLE_SCROLL_X_DEFAULT = 2200

function ResizableTitle (props) {
  const { onResize, width, children, ...rest } = props
  if (!width || !onResize) {
    return <th {...rest}>{children}</th>
  }
  return (
    <th {...rest} style={{ ...(rest.style || {}), position: 'relative', width }}>
      {children}
      <span
        className='transfer-col-resize'
        onClick={(e) => e.stopPropagation()}
        onMouseDown={(e) => {
          e.preventDefault()
          e.stopPropagation()
          const startX = e.clientX
          const startW = width
          const move = (ev) => {
            onResize(Math.max(56, startW + ev.clientX - startX))
          }
          const up = () => {
            window.removeEventListener('mousemove', move)
            window.removeEventListener('mouseup', up)
            document.body.classList.remove('transfer-col-resizing')
          }
          document.body.classList.add('transfer-col-resizing')
          window.addEventListener('mousemove', move)
          window.addEventListener('mouseup', up)
        }}
      />
    </th>
  )
}

const e = window.translate

function formatSize (n) {
  const v = Number(n)
  if (!Number.isFinite(v) || v <= 0) {
    return '-'
  }
  return formatBytes(v)
}

function formatProgress (row) {
  const total = rowSize(row)
  const done = Number(row.transferred) || 0
  if (!total) {
    return done > 0 ? formatBytes(done) : '-'
  }
  return formatBytesPair(done, total)
}

function formatEta (row) {
  if (queueStatus(row) !== '进行中') {
    return '-'
  }
  const eta = Number(row.etaTime)
  if (Number.isFinite(eta) && eta > 0) {
    return time(eta)
  }
  const left = Number(row.leftTimeInt)
  const start = Number(row.startTime)
  if (Number.isFinite(left) && left > 0 && Number.isFinite(start) && start > 0) {
    return time(Date.now() + left)
  }
  return '-'
}

function queueStatus (item) {
  if (item.error) {
    return '错误'
  }
  if (item.waitingConfirm) {
    return '等待确认'
  }
  if (item.pausing && item.inited) {
    return '暂停'
  }
  // Same-side copy/move also counts as running once scheduled
  if (item.inited) {
    return '进行中'
  }
  return '就绪'
}

function historyStatus (item) {
  if (item.error) {
    return '错误'
  }
  return item.statusText || '完成'
}

function isArchiveHistory (item) {
  return !!(item?.archiveOp || item?.operation === 'compress' || item?.operation === 'extract')
}

function isHistoryRunning (item) {
  const s = item?.statusText || ''
  return s === '进行中' || s === '压缩中' || s === '解压中'
}

function archiveOpLabel (item) {
  if (item?.operation === 'compress') {
    return '压缩'
  }
  if (item?.operation === 'extract') {
    return '解压'
  }
  return ''
}

function pathBasename (p) {
  const s = String(p || '').replace(/[\\/]+$/, '')
  if (!s) {
    return ''
  }
  const parts = s.split(/[\\/]/)
  return parts[parts.length - 1] || s
}

/** Display source file name: explicit field → fromFile.name → path basename */
function resolveFromName (row) {
  if (row.fromName) {
    return row.fromName
  }
  if (row.fromFile?.name) {
    return row.fromFile.name
  }
  const base = pathBasename(row.fromPathReal || row.fromPath)
  if (base && row.fromPathNote) {
    return `${base} ${row.fromPathNote}`
  }
  return base || '-'
}

/** Display target file name: explicit field → toFile.name → path basename */
function resolveToName (row) {
  if (row.toName) {
    return row.toName
  }
  if (row.toFile?.name) {
    return row.toFile.name
  }
  return pathBasename(row.toPathReal || row.toPath) || '-'
}

function queueUpdate (id, update) {
  refsStatic.get('transfer-queue')?.addToQueue('update', id, update)
}

/** Replace the queue item immediately so the transfer table repaints. */
function queueUpdateNow (id, update) {
  const list = window.store?.fileTransfers
  if (!Array.isArray(list)) {
    return
  }
  const index = list.findIndex(t => t.id === id)
  if (index < 0) {
    return
  }
  const next = list.slice()
  next[index] = { ...list[index], ...update }
  window.store.fileTransfers = next
}

/** Destination editable before real transfer bytes start. */
function canEditTransferPath (item) {
  if (!item?.id || isArchiveHistory(item)) {
    return false
  }
  if (item.error) {
    return false
  }
  const transferred = Number(item.transferred) || 0
  // Not started / still waiting
  if (!item.inited) {
    return true
  }
  // Paused or waiting confirm with nothing written yet
  if (transferred === 0 && (item.pausing || item.waitingConfirm)) {
    return true
  }
  return false
}

function joinDestPath (dir, name, isRemote) {
  const fileName = name || 'file'
  if (!dir) {
    return fileName
  }
  if (isRemote) {
    const base = String(dir).replace(/\/+$/, '') || '/'
    return base === '/' ? `/${fileName}` : `${base}/${fileName}`
  }
  try {
    return resolve(dir, fileName)
  } catch (e) {
    const sep = window.pre?.sep || '\\'
    return String(dir).replace(/[\\/]+$/, '') + sep + fileName
  }
}

function promptRemoteDirectory (initial) {
  return new Promise((resolvePromise) => {
    let settled = false
    let val = initial || '/'
    const finish = (v) => {
      if (settled) {
        return
      }
      settled = true
      resolvePromise(v)
    }
    AntModal.confirm({
      title: '修改远程目标目录',
      content: (
        <Input
          defaultValue={val}
          autoFocus
          placeholder='/path/to/dir'
          onChange={e => { val = e.target.value }}
        />
      ),
      okText: '确定',
      cancelText: '取消',
      onOk: () => {
        const next = String(val || '').trim()
        if (!next) {
          message.warning('请输入远程目录')
          return Promise.reject(new Error('empty'))
        }
        finish(next)
      },
      onCancel: () => finish(null)
    })
  })
}

/**
 * Change destination directory for not-started queue items.
 * Local dest → folder picker; remote dest → path input.
 */
async function editTransferDest (items) {
  const editable = (items || []).filter(canEditTransferPath)
  if (!editable.length) {
    message.warning('只能修改尚未开始传输的任务')
    return
  }
  const localItems = editable.filter(i => i.typeTo === 'local')
  const remoteItems = editable.filter(i => i.typeTo === 'remote')

  if (localItems.length) {
    const sample = localItems[0]
    const cur = getFolderFromFilePath(sample.toPathReal || sample.toPath || '', false)
    const dir = await chooseSaveDirectory({
      title: localItems.length > 1
        ? `选择目标文件夹（${localItems.length} 个文件）`
        : '选择目标文件夹',
      message: '选择目标文件夹',
      defaultPath: cur.path || getDefaultDownloadDir() || undefined
    })
    if (!dir) {
      return
    }
    const dirOk = await isLocalDirAvailable(dir)
    if (!dirOk) {
      message.warning(createElement(
        'span',
        null,
        `所选文件夹不可用：${dir}。`,
        createElement(
          'a',
          {
            className: 'transfer-toast-link',
            href: '#',
            onClick: (e) => {
              e.preventDefault()
              window.store.openDownloadPathSetting?.()
            }
          },
          '前往设置'
        )
      ), 6)
      return
    }
    let conflictCount = 0
    for (const item of localItems) {
      const name = resolveToName(item)
      const toPath = joinDestPath(dir, name === '-' ? pathBasename(item.toPath) : name, false)
      const exists = await checkDestExists({ ...item, toPath, typeTo: 'local' })
      const patch = {
        toPath,
        toPathReal: toPath,
        toName: pathBasename(toPath)
      }
      if (exists) {
        conflictCount += 1
        // Clear prior policy so start-time conflict modal asks again
        patch.resolvePolicy = ''
      }
      queueUpdateNow(item.id, patch)
    }
    message.success(
      conflictCount
        ? `已更新 ${localItems.length} 个本机目标路径（其中 ${conflictCount} 个目标已存在，开始传输时会确认是否覆盖）`
        : `已更新 ${localItems.length} 个本机目标路径`
    )
  }

  if (remoteItems.length && !localItems.length) {
    const sample = remoteItems[0]
    const cur = getFolderFromFilePath(sample.toPathReal || sample.toPath || '', true)
    const dir = await promptRemoteDirectory(cur.path || '/')
    if (!dir) {
      return
    }
    remoteItems.forEach(item => {
      const name = resolveToName(item)
      const toPath = joinDestPath(dir, name === '-' ? pathBasename(item.toPath) : name, true)
      queueUpdateNow(item.id, {
        toPath,
        toPathReal: toPath,
        toName: pathBasename(toPath)
      })
    })
    message.success(`已更新 ${remoteItems.length} 个远程目标路径`)
  } else if (remoteItems.length && localItems.length) {
    message.info('已改本机目标；远程目标请单独选中后再改')
  }
}

function queueDelete (id) {
  refsStatic.get('transfer-queue')?.addToQueue('delete', id)
}

function queueTop (id) {
  refsStatic.get('transfer-queue')?.addToQueue('moveTop', id)
}

function sameHost (a, b) {
  const x = String(a || '').trim().toLowerCase()
  const y = String(b || '').trim().toLowerCase()
  return !!x && !!y && x === y
}

function sessionAlive (item) {
  if (item.typeFrom !== 'remote' && item.typeTo !== 'remote') {
    return true
  }
  const sftp = refs.get('sftp-' + item.tabId)
  return !!(sftp && sftp.sftp)
}

function findLiveTabForTransfer (item) {
  if (item.typeFrom !== 'remote' && item.typeTo !== 'remote') {
    return item.tabId
  }
  if (sessionAlive(item)) {
    return item.tabId
  }
  const tabs = window.store.tabs || []
  const candidates = tabs.filter(tab => {
    if (tab.status && tab.status !== statusMap.success) {
      return false
    }
    if (!refs.get('sftp-' + tab.id)?.sftp) {
      return false
    }
    if (item.host && sameHost(item.host, tab.host)) {
      return true
    }
    if (item.title && (tab.title === item.title || createTitleMatch(tab, item.title))) {
      return true
    }
    return false
  })
  if (candidates.length === 1) {
    return candidates[0].id
  }
  if (item.host) {
    const byHost = candidates.find(tab => sameHost(item.host, tab.host))
    if (byHost) {
      return byHost.id
    }
  }
  return candidates[0]?.id || null
}

/** Prefer live SFTP; else any same-host connected tab (file manager can start). */
function findTabForOpenPath (item) {
  const live = findLiveTabForTransfer(item)
  if (live) {
    return live
  }
  if (item.typeFrom !== 'remote' && item.typeTo !== 'remote') {
    return item.tabId || window.store.activeTabId
  }
  const tabs = window.store.tabs || []
  const candidates = tabs.filter(tab => {
    if (tab.status && tab.status !== statusMap.success) {
      return false
    }
    if (!tab.host) {
      return false
    }
    if (item.host && sameHost(item.host, tab.host)) {
      return true
    }
    if (item.title && (tab.title === item.title || createTitleMatch(tab, item.title))) {
      return true
    }
    return false
  })
  if (item.host) {
    const byHost = candidates.find(tab => sameHost(item.host, tab.host))
    if (byHost) {
      return byHost.id
    }
  }
  return candidates[0]?.id || null
}

function createTitleMatch (tab, title) {
  try {
    const t = window.store?.getTabTitle?.(tab) || tab.title
    return t === title
  } catch (e) {
    return false
  }
}

function resolveTransferSide (item, side) {
  const full = side === 'from'
    ? (item.fromPathReal || item.fromPath)
    : (item.toPathReal || item.toPath)
  const type = side === 'from' ? item.typeFrom : item.typeTo
  if (!full || !type) {
    return null
  }
  const isRemote = type === 'remote'
  const isDir = !!(side === 'from' && item.fromFile?.isDirectory)
  let dir = full
  if (!isDir) {
    const folder = getFolderFromFilePath(full, isRemote)
    dir = folder.path || (isRemote ? '/' : full)
  }
  if (!dir && isRemote) {
    dir = '/'
  }
  return { full, dir, type, isRemote }
}

function findBookmarkForTransfer (item) {
  const bookmarks = window.store.bookmarks || []
  if (!bookmarks.length) {
    return null
  }
  const byHost = item.host
    ? bookmarks.filter(b => sameHost(b.host, item.host))
    : []
  if (byHost.length === 1) {
    return byHost[0]
  }
  if (item.title && byHost.length) {
    const hit = byHost.find(b => b.title === item.title)
    if (hit) {
      return hit
    }
  }
  if (byHost[0]) {
    return byHost[0]
  }
  if (item.title) {
    return bookmarks.find(b => b.title === item.title) || null
  }
  return null
}

function jumpSftpPath (tabId, type, dir) {
  const tryJump = (left = 25) => {
    const sftp = refs.get('sftp-' + tabId)
    if (sftp?.goToPath) {
      sftp.goToPath(type, dir)
      return
    }
    if (left > 0) {
      setTimeout(() => tryJump(left - 1), 200)
    } else {
      message.warning('文件管理器尚未就绪，请稍后再试')
    }
  }
  tryJump()
}

function activateFileManager (tabId) {
  const store = window.store
  const tab = (store.tabs || []).find(t => t.id === tabId)
  if (!tab) {
    return false
  }
  store.activeTabId = tabId
  if (typeof tab.batch === 'number') {
    store.currentLayoutBatch = tab.batch
    store[`activeTabId${tab.batch}`] = tabId
  }
  tab.pane = paneMap.fileManager
  tab.enableSftp = true
  return true
}

/**
 * Open transfer path: local → OS folder; remote → SSH file manager + cd.
 */
function openTransferSide (item, side) {
  const info = resolveTransferSide(item, side)
  if (!info) {
    message.warning('没有可用路径')
    return
  }
  const { full, dir, isRemote } = info
  const store = window.store
  store.hideSettingModal?.()

  if (!isRemote) {
    const target = full || dir
    let opened = false
    try {
      opened = !!window.pre?.showItemInFolder?.(target)
    } catch (e) {
      opened = false
    }
    if (opened) {
      message.info('已在资源管理器中打开本地目录')
      return
    }
    // Fallback: jump local pane of related or current tab
    let tabId = findTabForOpenPath(item) || store.activeTabId
    if (tabId && activateFileManager(tabId)) {
      jumpSftpPath(tabId, 'local', dir)
      message.info('已跳转到本地文件面板')
      return
    }
    message.error('无法打开本地目录（路径可能不存在）')
    return
  }

  let tabId = findTabForOpenPath(item)
  if (tabId) {
    const tab = (store.tabs || []).find(t => t.id === tabId)
    // Ensure new SFTP mounts at target dir if not yet created
    if (tab && !refs.get('sftp-' + tabId)?.sftp) {
      tab.startDirectory = dir
      tab.startDirectoryRemote = dir
    }
    activateFileManager(tabId)
    jumpSftpPath(tabId, 'remote', dir)
    message.info('已跳转到远程目录')
    return
  }

  const bm = findBookmarkForTransfer(item)
  if (!bm) {
    message.error('没有可用的同主机连接，请先打开该 SSH 后再定位')
    return
  }
  store.addTab({
    ...copy(bm),
    from: 'bookmarks',
    srcId: bm.id,
    startDirectory: dir,
    startDirectoryRemote: dir,
    pane: paneMap.fileManager,
    enableSftp: true,
    ...newTerm(true)
  })
  message.info('正在连接并跳转到远程目录')
}

function rebindAndContinue (item) {
  const tabId = findLiveTabForTransfer(item)
  if (!tabId) {
    message.error('没有可用的同主机连接，请先重新打开连接后再继续')
    return false
  }
  const tab = (window.store.tabs || []).find(t => t.id === tabId)
  const transferred = Number(item.transferred) || 0
  queueUpdate(item.id, {
    tabId,
    host: tab?.host || item.host,
    title: tab?.title || item.title,
    tabType: tab?.type || item.tabType,
    error: '',
    statusText: '',
    pausing: false,
    inited: false,
    waitingConfirm: false,
    // Always resume from partial .part / local bytes — never force full re-download
    transferred,
    resolvePolicy: fileActions.resume,
    startFrom: transferred
  })
  message.info(transferred > 0 ? '已绑定新连接，将断点续传' : '已绑定新连接，开始传输')
  return true
}

function retryItem (item) {
  const tabId = findLiveTabForTransfer(item)
  if (!tabId) {
    message.error('没有可用的同主机连接，请先重新打开连接后再续传')
    return
  }
  const tab = (window.store.tabs || []).find(t => t.id === tabId)
  const transferred = Number(item.transferred) || 0
  window.store.addTransferList([{
    id: uid(),
    typeFrom: item.typeFrom,
    typeTo: item.typeTo,
    fromPath: item.fromPath,
    toPath: item.toPath,
    fromName: item.fromName || item.fromFile?.name || '',
    toName: item.toName || '',
    host: tab?.host || item.host,
    tabId,
    tabType: tab?.type || item.tabType,
    title: tab?.title || item.title,
    fromFile: item.fromFile,
    operation: item.operation || '',
    inited: false,
    pausing: false,
    percent: Number(item.percent) || 0,
    transferred,
    size: item.size || item.fromFile?.size || 0,
    error: '',
    resolvePolicy: fileActions.resume,
    startFrom: transferred
  }])
  message.info(transferred > 0 ? '已重新加入队列，将断点续传' : '已重新加入队列')
}

function showError (item) {
  Modal.info({
    title: '错误信息',
    content: String(item?.error || '没有错误信息')
  })
}

function poolThreadMax () {
  return Math.max(1, Math.min(256, Number(window.store?.config?.transferConcurrency) || 8))
}

function currentDesiredThreads (item) {
  const n = Number(item?.desiredConcurrency) || Number(item?.assignedConcurrency) || Number(item?.concurrency) || 1
  return Math.max(1, n)
}

/**
 * Change per-task thread count. Keeps transferred bytes and requeues so the
 * remainder still finishes (including when shrinking 8 → 1).
 */
function setItemsThreads (items, threadCount) {
  const max = poolThreadMax()
  const threads = Math.max(1, Math.min(max, Number(threadCount) || 1))
  let changed = 0
  items.forEach((raw) => {
    const item = resolveLiveTransfer(raw)
    if (!item?.id) {
      return
    }
    if (item.fromFile?.isDirectory) {
      message.warning(`「${resolveFromName(item)}」是文件夹，只能单线程`)
      return
    }
    const transferred = Math.max(
      0,
      Number(item.transferred) || Number(item.startFrom) || 0
    )
    const wasPaused = !!item.pausing
    const wasRunning = !!item.inited && !item.pausing && !item.error
    const trid = `tr-${item.transferBatch || ''}-${item.id}`
    const inst = refsTransfers.get(trid)
    if (inst) {
      try {
        inst.transport?.destroy?.({ silent: true })
      } catch (e) {}
      inst.transport = null
      inst.started = false
      inst.onCancel = false
      if (transferred > 0) {
        inst.startFrom = transferred
      }
    }
    // Requeue with new desiredConcurrency; unfinished bytes resume via startFrom
    queueUpdateNow(item.id, {
      desiredConcurrency: threads,
      assignedConcurrency: undefined,
      concurrency: threads,
      inited: false,
      // Keep paused if user had paused; otherwise restart to finish remainder
      pausing: wasPaused && !wasRunning,
      error: '',
      statusText: '',
      startFrom: transferred,
      transferred,
      resolvePolicy: transferred > 0 ? fileActions.resume : item.resolvePolicy,
      transferSliceLabel: threads > 1 ? `多线程 × ${threads}` : '单线程',
      chunked: threads > 1
    })
    changed += 1
  })
  if (changed) {
    message.success(
      threads > 1
        ? `已设为 ${threads} 线程，未完成部分会继续传完`
        : '已设为单线程，未完成部分会继续传完'
    )
  }
}

function promptSetThreads (items) {
  if (!items?.length) {
    return
  }
  const max = poolThreadMax()
  const first = resolveLiveTransfer(items[0]) || {}
  let val = Math.min(max, currentDesiredThreads(first))
  AntModal.confirm({
    title: items.length > 1 ? `设置线程数（${items.length} 项）` : '设置线程数',
    content: (
      <div>
        <div style={{ marginBottom: 8, opacity: 0.75 }}>
          全局上限 {max}。默认 1（单线程）；可改为 2–{max} 做多线程。改完后未下完的部分会断点续传，不会丢。
        </div>
        <InputNumber
          min={1}
          max={max}
          defaultValue={val}
          style={{ width: '100%' }}
          onChange={(v) => { val = v }}
        />
      </div>
    ),
    okText: '应用',
    cancelText: '取消',
    onOk: () => {
      const n = Math.max(1, Math.min(max, Number(val) || 1))
      setItemsThreads(items, n)
    }
  })
}

function formatWhen (v) {
  const n = Number(v)
  if (!Number.isFinite(n) || n <= 0) {
    return '-'
  }
  return time(n)
}

function rowSize (row) {
  return Number(row.size) || Number(row.fromFile?.size) || 0
}

function liveRow (item) {
  return {
    ...item,
    fromName: resolveFromName(item),
    toName: resolveToName(item),
    size: rowSize(item),
    percent: Number(item.percent) || 0,
    speed: item.speed || '',
    transferred: Number(item.transferred) || 0,
    leftTime: item.leftTime || '',
    leftTimeInt: Number(item.leftTimeInt) || 0,
    etaTime: Number(item.etaTime) || 0,
    threadSpeeds: Array.isArray(item.threadSpeeds) ? item.threadSpeeds : [],
    threadBytes: Array.isArray(item.threadBytes) ? item.threadBytes : []
  }
}

function machineLabel (row, role) {
  const saved = role === 'from' ? row.sourceMachine : row.targetMachine
  if (saved) {
    return saved
  }
  const remote = row.title || row.host || '远程'
  const side = role === 'from' ? row.typeFrom : row.typeTo
  if (side === 'local') {
    return '本机'
  }
  if (side === 'remote') {
    return remote
  }
  return '-'
}

function renderPathLink (row, side) {
  const info = resolveTransferSide(row, side)
  const text = side === 'from'
    ? (row.fromPathReal || row.fromPath || '-')
    : (row.toPathReal || row.toPath || '-')
  if (!info) {
    return text
  }
  const tip = info.isRemote
    ? '点击定位到远程目录（SSH 文件管理器）'
    : '点击打开本地文件夹'
  return (
    <Tooltip title={tip}>
      <span
        className='transfer-path-link'
        onClick={(e) => {
          e.stopPropagation()
          openTransferSide(row, side)
        }}
      >
        {text}
      </span>
    </Tooltip>
  )
}

function sharedColumns (kind, colWidths = {}, onColResize) {
  const w = (key, def) => (Number(colWidths[key]) > 0 ? Number(colWidths[key]) : def)
  const resize = (key) => (next) => onColResize?.(key, next)
  const head = (key, defWidth) => ({
    width: w(key, defWidth),
    onHeaderCell: () => ({
      width: w(key, defWidth),
      onResize: resize(key)
    })
  })
  return [
    { key: 'startTime', title: '开始', dataIndex: 'startTime', ...head('startTime', 168), render: formatWhen },
    { key: 'finishTime', title: '结束', dataIndex: 'finishTime', ...head('finishTime', 168), render: formatWhen },
    { key: 'fromMachine', title: '发送机器', ...head('fromMachine', 140), ellipsis: true, render: (_, row) => machineLabel(row, 'from') },
    { key: 'toMachine', title: '目标机器', ...head('toMachine', 140), ellipsis: true, render: (_, row) => machineLabel(row, 'to') },
    {
      key: 'fromName',
      title: '文件名',
      ...head('fromName', 160),
      ellipsis: true,
      render: (_, row) => {
        const label = archiveOpLabel(row)
        const name = resolveFromName(row)
        if (!label) {
          return (
            <Tooltip title={name}>
              <span>{name}</span>
            </Tooltip>
          )
        }
        return (
          <Tooltip title={name}>
            <span>
              <span className='transfer-archive-tag'>[{label}] </span>
              {name}
            </span>
          </Tooltip>
        )
      }
    },
    {
      key: 'toName',
      title: '目标文件名',
      ...head('toName', 160),
      ellipsis: true,
      render: (_, row) => {
        const name = resolveToName(row)
        return (
          <Tooltip title={name}>
            <span>{name}</span>
          </Tooltip>
        )
      }
    },
    {
      key: 'fromPath',
      title: '源路径',
      dataIndex: 'fromPath',
      ...head('fromPath', 220),
      ellipsis: true,
      render: (_, row) => renderPathLink(row, 'from')
    },
    {
      key: 'toPath',
      title: '目标路径',
      dataIndex: 'toPath',
      ...head('toPath', 220),
      ellipsis: true,
      render: (_, row) => renderPathLink(row, 'to')
    },
    {
      key: 'size',
      title: '大小',
      ...head('size', 100),
      render: (_, row) => formatSize(rowSize(row))
    },
    {
      key: 'slice',
      title: '分片',
      ...head('slice', 110),
      ellipsis: true,
      render: (_, row) => {
        if (isArchiveHistory(row) || row.fromFile?.isDirectory) {
          return '-'
        }
        const text = formatTransferSliceInfo(row)
        return (
          <Tooltip title={text === '-' ? '未记录分片参数（改设置后新传的任务会显示）' : `分片大小 × 分段并发：${text}`}>
            <span>{text}</span>
          </Tooltip>
        )
      }
    },
    {
      key: 'progressBytes',
      title: '已传/总量',
      ...head('progressBytes', 130),
      render: (_, row) => (isArchiveHistory(row) ? '-' : formatProgress(row))
    },
    {
      key: 'percent',
      title: '进度',
      ...head('percent', 120),
      render: (_, row) => {
        let percent = Number(row.percent) || 0
        if (kind === 'history') {
          if (row.error) {
            percent = Number(row.percent) || 0
          } else if (isHistoryRunning(row)) {
            percent = Number(row.percent) || 0
          } else {
            percent = Number(row.percent) || 100
          }
        }
        return (
          <Tooltip title={`${percent}%`}>
            <span style={{ display: 'inline-block', width: '100%' }}>
              <Progress
                percent={percent}
                size='small'
                status={row.error ? 'exception' : (isHistoryRunning(row) ? 'active' : undefined)}
              />
            </span>
          </Tooltip>
        )
      }
    },
    {
      key: 'speed',
      title: '速度',
      dataIndex: 'speed',
      ...head('speed', 110),
      render: (v, row) => {
        let speed = v
        if (kind === 'queue' && queueStatus(row) !== '进行中') {
          speed = '-'
        } else if (kind === 'queue' && (Date.now() - (Number(row.speedAt) || 0)) > 1500) {
          speed = '0B/s'
        }
        const n = Array.isArray(row.threadSpeeds) ? row.threadSpeeds.length : 0
        const tip = n > 1
          ? `总速度 ${speed || '-'}（右键可看 ${n} 个线程明细）`
          : (speed || '-')
        return (
          <Tooltip title={tip}>
            <span className={n > 1 ? 'transfer-speed-cell' : undefined}>{speed || '-'}</span>
          </Tooltip>
        )
      }
    },
    {
      key: 'leftTime',
      title: '预估剩余',
      ...head('leftTime', 100),
      render: (_, row) => {
        if (kind === 'history') {
          return '-'
        }
        if (queueStatus(row) !== '进行中') {
          return '-'
        }
        return row.leftTime || '-'
      }
    },
    {
      key: 'etaEnd',
      title: '预估结束',
      ...head('etaEnd', 168),
      render: (_, row) => (kind === 'history' ? (row.finishTime ? formatWhen(row.finishTime) : '-') : formatEta(row))
    },
    {
      key: 'status',
      title: '状态',
      ...head('status', 80),
      render: (_, row) => (kind === 'history' ? historyStatus(row) : queueStatus(row))
    }
  ]
}

function stopItems (items) {
  const conflict = refsStatic.get('transfer-conflict')
  items.forEach(item => {
    conflict?.dismiss?.(item.id)
    window.store.addTransferHistory?.({
      ...item,
      finishTime: Date.now(),
      statusText: '已停止',
      error: item.error || ''
    })
    queueDelete(item.id)
  })
}

function removeQueueItems (items) {
  const conflict = refsStatic.get('transfer-conflict')
  items.forEach(item => {
    conflict?.dismiss?.(item.id)
    queueDelete(item.id)
  })
}

function resolveLiveTransfer (item) {
  if (!item?.id) {
    return item
  }
  const q = window.store?.fileTransfers || []
  const live = q.find(t => t.id === item.id)
  if (live) {
    return live
  }
  const h = window.store?.transferHistory || []
  return h.find(t => t.id === item.id) || item
}

function threadEta (t, bps) {
  const size = Number(t.size) || 0
  const done = Number(t.transferred) || 0
  const speed = Number(bps) || 0
  if (t.status === '完成' || (size > 0 && done >= size)) {
    return { left: '0s', end: time(Date.now()) }
  }
  if (!speed || size <= done) {
    return { left: '-', end: '-' }
  }
  const ms = ((size - done) / speed) * 1000
  if (ms < 1000) {
    return { left: '<1s', end: time(Date.now() + ms) }
  }
  return { left: formatDuration(ms), end: time(Date.now() + ms) }
}

function fileRunStatus (live) {
  if (!live?.id) {
    return ''
  }
  const q = window.store?.fileTransfers || []
  if (q.some(t => t.id === live.id)) {
    return queueStatus(live)
  }
  return historyStatus(live)
}

function buildThreadSpeedContent (item) {
  const live = resolveLiveTransfer(item) || item
  const threads = Array.isArray(live.threadSpeeds) ? live.threadSpeeds.filter(Boolean) : []
  const run = fileRunStatus(live)
  const active = run === '进行中'
  const fresh = active && (Date.now() - (Number(live.speedAt) || 0)) < 1500
  const shownThreads = threads.map(t => {
    const speedBps = fresh ? (Number(t.speedBps) || 0) : 0
    let status = t.status || '进行中'
    if (!active) {
      status = run || status
    } else if (status === '完成') {
      status = '完成'
    }
    return {
      ...t,
      speedBps,
      speed: speedBps > 0 ? formatSpeed(speedBps) : '0B/s',
      status
    }
  })
  const totalBps = shownThreads.reduce((sum, t) => sum + (Number(t.speedBps) || 0), 0)
  const total = fresh ? formatSpeed(totalBps) : '0B/s'
  return (
    <div className='transfer-thread-speed-modal'>
      <div className='pd1b transfer-thread-speed-meta'>文件总速度：{total} · {formatTransferSliceInfo(live)} · {run || '-'} · Esc 关闭</div>
      <div className='pd1b font12 transfer-thread-speed-meta' style={{ opacity: 0.75 }}>
        速度按最近 1 秒实际传了多少字节计算，各线程相加等于文件总速度。暂停或停止后速度归零，状态与队列一致。
      </div>
      {
        shownThreads.length
          ? (
            <div className='transfer-thread-speed-scroll'>
              <table className='transfer-thread-speed-table'>
                <thead>
                  <tr>
                    <th>线程</th>
                    <th>分片</th>
                    <th>已完成</th>
                    <th>大小</th>
                    <th>已传/总量</th>
                    <th>进度</th>
                    <th>速度</th>
                    <th>预估剩余</th>
                    <th>预估结束</th>
                    <th>状态</th>
                  </tr>
                </thead>
                <tbody>
                  {
                    shownThreads.map(t => {
                      const eta = active ? threadEta(t, t.speedBps) : { left: '-', end: '-' }
                      const size = Number(t.size) || 0
                      const transferredNow = Number(t.transferred) || 0
                      const percent = size > 0
                        ? Math.min(100, Math.floor(transferredNow * 100 / size))
                        : (Number(t.percent) || 0)
                      const finished = Array.isArray(t.doneChunks) ? t.doneChunks : []
                      const doneLabel = finished.length
                        ? finished.map(c => `#${c.chunkNo}`).join(' ')
                        : ''
                      return (
                        <tr key={t.id}>
                          <td>#{t.id}</td>
                          <td>{t.chunkNo ? `#${t.chunkNo}` : '-'}</td>
                          <td title={doneLabel}>
                            {
                              finished.length
                                ? `${finished.length}片 ${formatBytes(Number(t.doneBytes) || 0)}`
                                : '-'
                            }
                            {
                              doneLabel
                                ? <div className='transfer-thread-done'>{doneLabel}</div>
                                : null
                            }
                          </td>
                          <td>{size > 0 ? formatBytes(size) : '-'}</td>
                          <td>{size > 0 ? `${formatBytes(transferredNow)}/${formatBytes(size)}` : '-'}</td>
                          <td>
                            <Tooltip title={`${percent}%`}>
                              <span className='transfer-thread-progress'>
                                <Progress
                                  percent={percent}
                                  size='small'
                                  status={
                                    t.status === '失败' || t.status === '错误'
                                      ? 'exception'
                                      : (t.status === '完成' ? undefined : (active ? 'active' : undefined))
                                  }
                                />
                              </span>
                            </Tooltip>
                          </td>
                          <td>{t.speed}</td>
                          <td>{eta.left}</td>
                          <td>{eta.end}</td>
                          <td>{t.status || '进行中'}</td>
                        </tr>
                      )
                    })
                  }
                </tbody>
              </table>
            </div>
            )
          : <div className='pd1y'>暂无线程明细（重启应用后再传才会有各线程数据）</div>
      }
    </div>
  )
}

function formatDuration (ms) {
  if (!Number.isFinite(ms) || ms < 0) return '-'
  const s = Math.floor(ms / 1000)
  if (s < 60) return s + 's'
  const m = Math.floor(s / 60)
  const rs = s % 60
  if (m < 60) return `${m}m ${String(rs).padStart(2, '0')}s`
  const h = Math.floor(m / 60)
  return `${h}h ${m % 60}m`
}

function showThreadSpeeds (item) {
  const title = `线程速度 — ${resolveFromName(resolveLiveTransfer(item) || item) || '传输'}`
  let timer = null
  const stop = () => {
    if (timer) {
      clearInterval(timer)
      timer = null
    }
  }
  const inst = Modal.info({
    title,
    width: 980,
    okText: '知道了',
    content: buildThreadSpeedContent(item),
    onOk: stop,
    onCancel: stop
  })
  // 500ms: avoid flashing from rewriting the whole dialog every 200ms
  timer = setInterval(() => {
    try {
      const live = resolveLiveTransfer(item) || item
      const nextTitle = `线程速度 — ${resolveFromName(live) || '传输'}`
      inst.update({
        title: nextTitle,
        content: buildThreadSpeedContent(item)
      })
    } catch (e) {
      stop()
    }
  }, 500)
}

export default function TransferCenter (props) {
  const queue = Array.isArray(props.fileTransfers) ? props.fileTransfers : []
  const history = Array.isArray(props.transferHistory) ? props.transferHistory : []
  const [menu, setMenu] = useState(null)
  const menuCloseTimer = useRef(null)
  const cancelMenuClose = () => {
    if (menuCloseTimer.current) {
      clearTimeout(menuCloseTimer.current)
      menuCloseTimer.current = null
    }
  }
  const scheduleMenuClose = () => {
    cancelMenuClose()
    // Accidental pointer slide onto another row should not snap the menu shut
    menuCloseTimer.current = setTimeout(() => setMenu(null), 650)
  }
  useEffect(() => cancelMenuClose, [])
  const [queueKeys, setQueueKeys] = useState([])
  const [historyKeys, setHistoryKeys] = useState([])
  const [queuePage, setQueuePage] = useState({ current: 1, pageSize: 10 })
  const [historyPage, setHistoryPage] = useState({ current: 1, pageSize: 10 })
  const [colWidths, setColWidths] = useState({})
  const onColResize = (key, width) => {
    setColWidths(prev => ({ ...prev, [key]: width }))
  }
  const queueColumns = useMemo(
    () => sharedColumns('queue', colWidths, onColResize),
    [colWidths]
  )
  const historyColumns = useMemo(
    () => sharedColumns('history', colWidths, onColResize),
    [colWidths]
  )
  const tableScrollX = useMemo(() => {
    const cols = queueColumns
    const sum = cols.reduce((s, c) => s + (Number(c.width) || 0), 0)
    return Math.max(TABLE_SCROLL_X_DEFAULT, sum + 60)
  }, [queueColumns])
  const active = queue.filter(item => queueStatus(item) === '进行中')
  const waiting = queue.filter(item => queueStatus(item) !== '进行中')
  const threadMax = Math.max(1, Number(window.store?.config?.transferConcurrency) || 8)
  const threadUsed = queue.reduce((sum, item) => {
    if (item.typeFrom === item.typeTo || item.error || item.pausing || !item.inited) {
      return sum
    }
    return sum + Math.max(1, Number(item.assignedConcurrency) || Number(item.concurrency) || 1)
  }, 0)
  const threadFree = Math.max(0, threadMax - threadUsed)

  const applyQueue = (key, items) => {
    if (!items.length) {
      return
    }
    if (key === 'pause') {
      items.forEach(item => queueUpdate(item.id, { pausing: true }))
    } else if (key === 'resume') {
      items.forEach(item => {
        if (item.error || !sessionAlive(item)) {
          rebindAndContinue(item)
        } else {
          queueUpdate(item.id, { pausing: false, error: '', statusText: '' })
        }
      })
    } else if (key === 'stop') {
      stopItems(items)
      setQueueKeys([])
    } else if (key === 'remove') {
      removeQueueItems(items)
      setQueueKeys([])
    } else if (key === 'top' && items[0]) {
      queueTop(items[0].id)
    } else if (key === 'retry') {
      items.forEach(retryItem)
    } else if (key === 'error' && items[0]) {
      showError(items[0])
    } else if (key === 'threads' && items[0]) {
      showThreadSpeeds(items[0])
    } else if (key === 'openFrom' && items[0]) {
      openTransferSide(items[0], 'from')
    } else if (key === 'openTo' && items[0]) {
      openTransferSide(items[0], 'to')
    } else if (key === 'editDest') {
      editTransferDest(items)
    } else if (key === 'setThreads') {
      promptSetThreads(items)
    } else if (key === 'singleThread') {
      setItemsThreads(items, 1)
    } else if (String(key).startsWith('setThreads:')) {
      const n = Number(String(key).slice('setThreads:'.length))
      if (Number.isFinite(n) && n > 0) {
        setItemsThreads(items, n)
      }
    }
  }

  const applyHistory = (key, items) => {
    if (!items.length) {
      return
    }
    if (key === 'retry') {
      items.filter(item => !isArchiveHistory(item)).forEach(retryItem)
    } else if (key === 'error' && items[0]) {
      showError(items[0])
    } else if (key === 'threads' && items[0]) {
      showThreadSpeeds(items[0])
    } else if (key === 'openFrom' && items[0]) {
      openTransferSide(items[0], 'from')
    } else if (key === 'openTo' && items[0]) {
      openTransferSide(items[0], 'to')
    } else if (key === 'deleteHistory') {
      const ids = new Set(items.map(item => item.id).filter(Boolean))
      window.store.transferHistory = (window.store.transferHistory || []).filter(row => {
        return !ids.has(row.id) && !items.includes(row)
      })
      setHistoryKeys([])
    }
  }

  const onMenu = ({ key }) => {
    const records = menu?.records || []
    const kind = menu?.kind
    setMenu(null)
    if (!records.length) {
      return
    }
    if (kind === 'history') {
      applyHistory(key, records)
    } else {
      applyQueue(key, records)
    }
  }

  const pathMenuItems = (item) => {
    const items = []
    if (resolveTransferSide(item, 'from')) {
      const fromRemote = item.typeFrom === 'remote'
      items.push({
        key: 'openFrom',
        label: fromRemote ? '打开源目录（SSH）' : '打开源目录（本地）'
      })
    }
    if (resolveTransferSide(item, 'to')) {
      const toRemote = item.typeTo === 'remote'
      items.push({
        key: 'openTo',
        label: toRemote ? '打开目标目录（SSH）' : '打开目标目录（本地）'
      })
    }
    return items
  }

  const queueItems = (records) => {
    const many = records.length > 1
    const item = records[0] || {}
    const status = queueStatus(item)
    const items = []
    if (!many) {
      items.push(...pathMenuItems(item))
      if (Array.isArray(item.threadSpeeds) && item.threadSpeeds.length) {
        items.push({ key: 'threads', label: `查看线程速度 (${item.threadSpeeds.length})` })
      } else if (Number(item.concurrency) > 1 || status === '进行中') {
        items.push({ key: 'threads', label: '查看线程速度' })
      }
    }
    const editable = records.filter(canEditTransferPath)
    if (editable.length) {
      items.push({
        key: 'editDest',
        label: editable.length > 1
          ? `修改目标路径 (${editable.length})`
          : '修改目标路径…'
      })
    }
    const threadable = records.filter(r => !r?.fromFile?.isDirectory)
    if (threadable.length) {
      const max = threadMax
      const cur = many ? null : currentDesiredThreads(item)
      const quickMax = Math.min(max, 8)
      const children = []
      for (let n = 1; n <= quickMax; n++) {
        children.push({
          key: `setThreads:${n}`,
          label: n === 1
            ? (cur === 1 ? '1（单线程）✓' : '1（单线程）')
            : (cur === n ? `${n} 线程 ✓` : `${n} 线程`)
        })
      }
      if (max > quickMax) {
        children.push({ key: 'setThreads', label: `自定义（最高 ${max}）…` })
      }
      items.push({
        key: 'threadMenu',
        label: many
          ? `设置线程数 (${threadable.length})`
          : `设置线程数${cur ? `（当前 ${cur}）` : ''}`,
        children
      })
      if (!many && cur > 1) {
        items.push({ key: 'singleThread', label: '转为单线程' })
      }
    }
    if (many || status === '进行中') {
      items.push({ key: 'pause', label: many ? `暂停 (${records.length})` : '暂停' })
    }
    if (many || status === '暂停' || status === '就绪' || status === '等待确认' || status === '错误') {
      items.push({ key: 'resume', label: many ? `断点续传 (${records.length})` : '断点续传' })
    }
    if (!many && (status === '暂停' || status === '就绪')) {
      items.push({ key: 'top', label: '移到队首' })
    }
    items.push({ key: 'stop', label: many ? `停止 (${records.length})` : '停止' })
    items.push({ key: 'remove', label: many ? `删除 (${records.length})` : '删除' })
    if (!many && item.error) {
      items.push({ key: 'error', label: '查看错误' })
    }
    return items
  }

  const historyItems = (records) => {
    const many = records.length > 1
    const item = records[0] || {}
    const items = []
    if (!many) {
      items.push(...pathMenuItems(item))
      if (Array.isArray(item.threadSpeeds) && item.threadSpeeds.length) {
        items.push({ key: 'threads', label: `查看线程速度 (${item.threadSpeeds.length})` })
      }
    }
    if (!many && item.error) {
      items.push({ key: 'error', label: '查看错误' })
    }
    const canRetry = many
      ? records.some(r => !isArchiveHistory(r))
      : !isArchiveHistory(item)
    if (canRetry) {
      items.push({ key: 'retry', label: many ? `断点续传 (${records.length})` : '断点续传' })
    }
    items.push({ key: 'deleteHistory', label: many ? `删除记录 (${records.length})` : '删除记录' })
    return items
  }

  const openMenu = (event, record, kind, rows) => {
    event.preventDefault()
    cancelMenuClose()
    const keys = kind === 'history' ? historyKeys : queueKeys
    const picked = keys.includes(record.id) && keys.length > 1
      ? rows.filter(row => keys.includes(row.id))
      : [record]
    setMenu({
      x: event.clientX,
      y: event.clientY,
      record,
      records: picked,
      kind
    })
  }

  const queueRows = queue.map(liveRow)
  const historyRows = history.map(liveRow)
  void props.tick

  const menuItems = menu?.kind === 'history'
    ? historyItems(menu.records || [])
    : queueItems(menu?.records || [])
  const queueSelected = queueRows.filter(row => queueKeys.includes(row.id))
  const historySelected = historyRows.filter(row => historyKeys.includes(row.id))

  const slicePage = (rows, page) => {
    const start = (page.current - 1) * page.pageSize
    return rows.slice(start, start + page.pageSize)
  }
  const queuePageRows = slicePage(queueRows, queuePage)
  const historyPageRows = slicePage(historyRows, historyPage)

  const renderPagedTable = ({
    kind,
    rows,
    pageRows,
    page,
    setPage,
    rowKey,
    emptyText,
    selectedKeys,
    setSelectedKeys
  }) => (
    <div className='transfer-table-block'>
      {/* Only the table scrolls horizontally; pager stays in the visible area */}
      <div className='table-scroll-wrap transfer-table-scroll'>
        <div className='transfer-table-inner' style={{ minWidth: tableScrollX }}>
          <Table
            size='small'
            pagination={false}
            rowKey={rowKey}
            dataSource={pageRows}
            columns={kind === 'history' ? historyColumns : queueColumns}
            locale={{ emptyText }}
            tableLayout='fixed'
            components={{
              header: {
                cell: ResizableTitle
              }
            }}
            rowSelection={{
              selectedRowKeys: selectedKeys,
              onChange: setSelectedKeys
            }}
            onRow={(record) => ({
              onContextMenu: (event) => openMenu(event, record, kind === 'history' ? 'history' : 'queue', rows)
            })}
          />
        </div>
      </div>
      <div className='transfer-history-pager'>
        <Pagination
          size='small'
          current={page.current}
          pageSize={page.pageSize}
          total={rows.length}
          showSizeChanger
          pageSizeOptions={['10', '20', '50', '100', '200']}
          onChange={(current, pageSize) => setPage({ current, pageSize })}
          onShowSizeChange={(current, pageSize) => setPage({ current: 1, pageSize })}
        />
      </div>
    </div>
  )

  return (
    <div className='pd2 transfer-history-body'>
      <div className='pd1b bold'>传输队列</div>
      <div className='pd1b'>
        进行中 {active.length} · 等待 {waiting.length}
        {' · '}
        线程池 {threadUsed}/{threadMax}，剩余 {threadFree}
        （全局上限；任务默认单线程，右键可改多线程）
      </div>
      <Space className='pd1b' wrap>
        <Button size='small' disabled={!queueSelected.length} onClick={() => applyQueue('pause', queueSelected)}>暂停</Button>
        <Button size='small' disabled={!queueSelected.length} onClick={() => applyQueue('resume', queueSelected)}>断点续传</Button>
        <Button size='small' disabled={!queueSelected.length} onClick={() => applyQueue('stop', queueSelected)}>停止</Button>
        <Button size='small' disabled={!queueSelected.length} onClick={() => applyQueue('remove', queueSelected)}>删除</Button>
        <Button
          size='small'
          disabled={!queueSelected.some(canEditTransferPath)}
          onClick={() => applyQueue('editDest', queueSelected.filter(canEditTransferPath))}
        >
          修改目标路径
        </Button>
        <Button
          size='small'
          disabled={!queueSelected.some(r => !r?.fromFile?.isDirectory)}
          onClick={() => applyQueue('setThreads', queueSelected.filter(r => !r?.fromFile?.isDirectory))}
        >
          设置线程数
        </Button>
        <span>{queueSelected.length ? `已选 ${queueSelected.length}` : '勾选后可批量操作'}</span>
      </Space>
      {
        renderPagedTable({
          kind: 'queue',
          rows: queueRows,
          pageRows: queuePageRows,
          page: queuePage,
          setPage: setQueuePage,
          rowKey: (row) => row.id,
          emptyText: '队列是空的',
          selectedKeys: queueKeys,
          setSelectedKeys: setQueueKeys
        })
      }
      <div className='pd1y bold'>传输历史</div>
      <div className='transfer-history-toolbar'>
        <span
          className='iblock pointer'
          onClick={() => window.store.clearTransferHistory?.()}
        >
          {e('clear')}
        </span>
        <span className='transfer-history-total'>{history.length}</span>
      </div>
      <Space className='pd1b' wrap>
        <Button size='small' disabled={!historySelected.length} onClick={() => applyHistory('retry', historySelected)}>断点续传</Button>
        <Button size='small' disabled={!historySelected.length} onClick={() => applyHistory('deleteHistory', historySelected)}>删除记录</Button>
        <span>{historySelected.length ? `已选 ${historySelected.length}` : '勾选后可批量操作'}</span>
      </Space>
      {
        renderPagedTable({
          kind: 'history',
          rows: historyRows,
          pageRows: historyPageRows,
          page: historyPage,
          setPage: setHistoryPage,
          rowKey: (row, index) => row.id || `h-${row.finishTime}-${index}`,
          emptyText: '暂无记录',
          selectedKeys: historyKeys,
          setSelectedKeys: setHistoryKeys
        })
      }
      {
        menu
          ? (
            <Dropdown
              open
              mouseLeaveDelay={0.65}
              menu={{
                items: menuItems,
                onClick: onMenu,
                subMenuOpenDelay: 0.12,
                subMenuCloseDelay: 0.65
              }}
              dropdownRender={(node) => (
                <div
                  onMouseEnter={cancelMenuClose}
                  onMouseLeave={scheduleMenuClose}
                >
                  {node}
                </div>
              )}
              onOpenChange={(open) => {
                if (!open) {
                  scheduleMenuClose()
                } else {
                  cancelMenuClose()
                }
              }}
            >
              <span
                style={{
                  position: 'fixed',
                  left: menu.x,
                  top: menu.y,
                  width: 1,
                  height: 1
                }}
              />
            </Dropdown>
            )
          : null
      }
    </div>
  )
}
