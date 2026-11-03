/**
 * Instant hover details for sftp files
 */

import { filesize } from 'filesize'
import time from '../../common/time'
import { mode2rwx } from '../../common/mode2permission'
import {
  isSymlinkFile,
  resolveSymlinkAbsolute
} from '../../common/resolve-symlink-target'

const e = window.translate

export default function FileHoverTip ({ file }) {
  if (!file || file.isParent || file.isEmpty) {
    return null
  }
  const linked = isSymlinkFile(file)
  const abs = linked ? resolveSymlinkAbsolute(file) : ''
  const sizeText = file.isDirectory
    ? '-'
    : filesize(Number(file.size) || 0, {
      standard: 'iec',
      round: 1
    }).replace(' ', '')
  return (
    <div className='sftp-file-hover-tip'>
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
              <div>类型: {file.isDirectory ? e('folder') : e('file')}</div>
            </>
            )
          : null
      }
      <div>{e('size')}: {sizeText}</div>
      <div>{e('mode')}: {mode2rwx(file.mode)}</div>
      <div>{e('accessTime')}: {file.accessTime ? time(file.accessTime) : '-'}</div>
      <div>{e('modifyTime')}: {file.modifyTime ? time(file.modifyTime) : '-'}</div>
    </div>
  )
}
