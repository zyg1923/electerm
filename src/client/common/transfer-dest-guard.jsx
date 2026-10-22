/**
 * Download-path health check + destination conflict prompt when enqueueing.
 */

import { createElement, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Button, Checkbox, Modal as AntModal } from 'antd'
import { getLocalFileInfo, getRemoteFileInfo, getFolderFromFilePath } from '../components/sftp/file-read'
import { refs } from '../components/common/ref'
import resolve from './resolve'
import { fileActions, typeMap } from './constants'
import { getDefaultDownloadDir } from './transfer-chunk'
import message from '../components/common/message'

let pathWarnAt = 0

export async function isLocalDirAvailable (dir) {
  const p = String(dir || '').trim()
  if (!p) {
    return false
  }
  try {
    const info = await getLocalFileInfo(p)
    return !!(info && info.isDirectory)
  } catch (e) {
    return false
  }
}

export async function checkDestExists (item) {
  const toPath = item?.toPathReal || item?.toPath
  if (!toPath || !item?.typeTo) {
    return null
  }
  if (item.typeTo === typeMap.local) {
    try {
      return await getLocalFileInfo(toPath)
    } catch (e) {
      return null
    }
  }
  const sftp = refs.get('sftp-' + item.tabId)?.sftp
  if (!sftp) {
    return null
  }
  try {
    return await getRemoteFileInfo(sftp, toPath)
  } catch (e) {
    return null
  }
}

function renamePath (toPath, isRemote, index = 2) {
  const { path, base, ext } = getFolderFromFilePath(toPath, isRemote)
  const newName = ext
    ? `${base} (${index}).${ext}`
    : `${base} (${index})`
  return {
    newPath: resolve(path, newName),
    newName
  }
}

async function pickFreeRenamePath (toPath, typeTo, tabId) {
  const isRemote = typeTo === typeMap.remote
  for (let i = 2; i < 100; i++) {
    const picked = renamePath(toPath, isRemote, i)
    const hit = await checkDestExists({
      toPath: picked.newPath,
      typeTo,
      tabId
    })
    if (!hit) {
      return picked
    }
  }
  return renamePath(toPath, isRemote, Date.now() % 100000)
}

/**
 * Warn if default download dir is missing / not a folder.
 * Throttled to once / 30s unless force.
 */
export async function warnIfDownloadPathBad (opts = {}) {
  const { force = false } = opts
  const dir = getDefaultDownloadDir()
  if (!dir) {
    return true
  }
  const ok = await isLocalDirAvailable(dir)
  if (ok) {
    return true
  }
  const now = Date.now()
  if (!force && now - pathWarnAt < 30000) {
    return false
  }
  pathWarnAt = now
  message.warning(createElement(
    'span',
    { className: 'download-path-warn' },
    `默认下载目录不可用：${dir}。`,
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
      '点击前往设置修改'
    )
  ), 6)
  return false
}

function promptOneConflict ({ item, toFile, remain }) {
  return new Promise((resolvePromise) => {
    const fromFile = item.fromFile || {}
    const name = fromFile.name || item.fromName || item.toName || '文件'
    const sizeFrom = Number(fromFile.size) || Number(item.size) || 0
    const sizeTo = Number(toFile?.size) || 0
    const canResume = !fromFile.isDirectory && sizeTo > 0 && sizeFrom > 0 && sizeTo < sizeFrom
    let settled = false
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)

    const finish = (policy, applyRest) => {
      if (settled) {
        return
      }
      settled = true
      try {
        root.unmount()
      } catch (e) {}
      if (host.parentNode) {
        host.parentNode.removeChild(host)
      }
      resolvePromise({ policy, applyRest })
    }

    function ConflictBox () {
      const [applyRest, setApplyRest] = useState(false)
      return (
        <AntModal
          open
          width={560}
          zIndex={1400}
          title='目标已有同名文件'
          onCancel={() => finish('cancel', applyRest)}
          footer={(
            <div className='alignright'>
              <div className='pd1b alignleft'>
                <Checkbox
                  checked={applyRest}
                  onChange={ev => setApplyRest(ev.target.checked)}
                >
                  {
                    remain > 0
                      ? `对后续冲突都这样处理（还有 ${remain} 个）`
                      : '对后续冲突都这样处理'
                  }
                </Checkbox>
              </div>
              <Button className='mg1l' onClick={() => finish(fileActions.skip, applyRest)}>跳过</Button>
              <Button className='mg1l' onClick={() => finish(fileActions.rename, applyRest)}>保留两者</Button>
              {
                canResume
                  ? (
                    <Button
                      type='primary'
                      className='mg1l'
                      onClick={() => finish(fileActions.resume, applyRest)}
                    >
                      断点续传
                    </Button>
                    )
                  : null
              }
              <Button
                type='primary'
                danger
                className='mg1l'
                onClick={() => finish(fileActions.mergeOrOverwrite, applyRest)}
              >
                {fromFile.isDirectory ? '合并' : '替换'}
              </Button>
            </div>
          )}
        >
          <p className='pd1b'>
            「{name}」在目标位置已存在。选择替换、跳过，或保留两者（自动改名）。
            若加入队列后目标才出现同名文件，开始传输时仍会再确认。
          </p>
          <p className='font12' style={{ opacity: 0.75 }}>
            目标：{item.toPathReal || item.toPath}
          </p>
          <p className='font12' style={{ opacity: 0.75 }}>
            已有大小：{sizeTo || '-'} · 将传大小：{sizeFrom || '-'}
          </p>
        </AntModal>
      )
    }

    root.render(<ConflictBox />)
  })
}

/**
 * Scan items for existing destinations; ask user per conflict.
 * Returns filtered items ready to enqueue, or null if user cancelled.
 */
export async function resolveConflictsBeforeAdd (items) {
  if (!items?.length) {
    return items
  }
  const conflicts = []
  for (const item of items) {
    if (item.resolvePolicy || item.fromFile?.isDirectory) {
      continue
    }
    const toFile = await checkDestExists(item)
    if (toFile) {
      conflicts.push({ item, toFile })
    }
  }
  if (!conflicts.length) {
    return items
  }

  const skipIds = new Set()
  let batchPolicy = null
  for (let i = 0; i < conflicts.length; i++) {
    const { item, toFile } = conflicts[i]
    let policy = batchPolicy
    if (!policy) {
      const remain = conflicts.length - i - 1
      const res = await promptOneConflict({ item, toFile, remain })
      if (res.policy === 'cancel') {
        return null
      }
      policy = res.policy
      if (res.applyRest) {
        batchPolicy = policy
      }
    }
    if (policy === fileActions.skip) {
      skipIds.add(item.id)
      continue
    }
    if (policy === fileActions.rename) {
      const picked = await pickFreeRenamePath(item.toPath, item.typeTo, item.tabId)
      item.toPath = picked.newPath
      item.toPathReal = picked.newPath
      item.toName = picked.newName
      continue
    }
    item.resolvePolicy = policy
  }

  return items.filter(item => !skipIds.has(item.id))
}
