/**
 * Instant hover details for sftp files
 */

import { filesize } from 'filesize'
import time from '../../common/time'
import { mode2rwx } from '../../common/mode2permission'
import resolve, { osResolve, normalizeWinLocalPath } from '../../common/resolve'
import {
  isSymlinkFile,
  resolveSymlinkAbsolute
} from '../../common/resolve-symlink-target'
import { typeMap } from '../../common/constants'
import {
  STATUS_TAGS,
  heatLevel
} from './sftp-file-meta'
import { ColorPreviewBlock } from './sftp-color-preview'

const e = window.translate

function fullPathOf (file) {
  if (!file) return ''
  if (file.fullPath) return file.fullPath
  try {
    if (file.type === typeMap.local) {
      return osResolve(normalizeWinLocalPath(file.path) || file.path, file.name)
    }
    return resolve(file.path, file.name)
  } catch {
    return `${file.path || ''}/${file.name || ''}`
  }
}

function tagLabel (id) {
  const t = STATUS_TAGS.find(x => x.id === id)
  return t ? `${t.emoji} ${t.label}` : id
}

export default function FileHoverTip ({ file, meta }) {
  if (!file || file.isParent || file.isEmpty) {
    return null
  }
  const linked = isSymlinkFile(file)
  const abs = linked ? resolveSymlinkAbsolute(file) : ''
  let sizeText = '-'
  try {
    sizeText = file.isDirectory
      ? '-'
      : filesize(Number(file.size) || 0, {
        standard: 'iec',
        round: 1
      }).replace(' ', '')
  } catch {
    sizeText = String(file.size ?? '-')
  }
  const pathText = fullPathOf(file)
  const heat = meta ? heatLevel(meta) : 0
  const fields = meta?.fields && typeof meta.fields === 'object'
    ? Object.entries(meta.fields).filter(([, v]) => v != null && String(v).trim() !== '')
    : []
  const name = file.name || '(未命名)'
  return (
    <div className='sftp-file-hover-tip'>
      <div className='sftp-hover-name'>{name}</div>
      {pathText
        ? <div className='sftp-hover-path'>{pathText}</div>
        : null}
      {
        linked
          ? (
            <>
              <div className='sftp-hover-link-row'>软链接</div>
              <div>链接目标: {file.target || '-'}</div>
              {
                abs && abs !== file.target
                  ? <div>绝对路径: {abs}</div>
                  : null
              }
            </>
            )
          : null
      }
      <div>类型: {file.isDirectory ? e('folder') : e('file')}</div>
      <div>{e('size')}: {sizeText}</div>
      <div>{e('mode')}: {mode2rwx(file.mode)}</div>
      <div>{e('accessTime')}: {file.accessTime ? time(file.accessTime) : '-'}</div>
      <div>{e('modifyTime')}: {file.modifyTime ? time(file.modifyTime) : '-'}</div>
      {
        meta
          ? (
            <>
              <div className='sftp-hover-sep' />
              <div>置顶: {meta.pinned ? '是' : '否'}</div>
              {meta.sortWeight != null ? <div>权重: {meta.sortWeight}</div> : null}
              {heat !== 0
                ? <div>热度: {heat < 0 ? '久未访问' : heat}</div>
                : null}
              {meta.tags?.length
                ? <div>标签: {meta.tags.map(tagLabel).join('、')}</div>
                : null}
              {meta.note
                ? <div className='sftp-hover-note'>备注: {meta.note}</div>
                : null}
              <ColorPreviewBlock color={meta.color} />
              {fields.length
                ? (
                  <div className='sftp-hover-fields'>
                    <div className='sftp-hover-fields-title'>字段 · {fields.length}</div>
                    <ol className='sftp-hover-fields-list'>
                      {fields.map(([k, v], i) => (
                        <li key={k}>
                          <span className='sftp-hover-fields-idx'>{i + 1}.</span>
                          <span className='sftp-hover-fields-kv'>{k}: {String(v)}</span>
                        </li>
                      ))}
                    </ol>
                  </div>
                  )
                : null}
            </>
            )
          : null
      }
    </div>
  )
}
