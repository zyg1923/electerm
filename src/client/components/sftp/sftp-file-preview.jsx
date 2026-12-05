/**
 * SFTP file preview — text / markdown / html / image / audio / video / office / pdf
 */

import { Modal, Spin, Button, message, Alert } from 'antd'
import ReactMarkdown from 'react-markdown'
import { formatBytes } from '../../common/byte-format'
import { MediaPreviewPlayer } from './sftp-media-preview'
import { OfficeDocViewer, OFFICE_LIGHT_KINDS } from './sftp-office-preview'

/** 文本预览扩展名（小写，含点） */
export const TEXT_PREVIEW_EXTS = [
  '.txt', '.log',
  '.json', '.json5', '.jsonc',
  '.js', '.mjs', '.cjs', '.jsx', '.ts', '.tsx',
  '.css', '.scss', '.less', '.sass',
  '.xml',
  '.yml', '.yaml', '.toml', '.ini', '.conf', '.cfg', '.env',
  '.sh', '.bash', '.zsh', '.ps1', '.bat', '.cmd',
  '.py', '.go', '.rs', '.java', '.kt', '.c', '.h', '.cpp', '.hpp', '.cs',
  '.sql', '.graphql', '.vue', '.svelte',
  '.dockerfile', '.gitignore', '.editorconfig', '.npmrc'
]

export const MARKDOWN_PREVIEW_EXTS = ['.md', '.markdown']
export const HTML_PREVIEW_EXTS = ['.html', '.htm']

/** 图片预览 */
export const IMAGE_PREVIEW_EXTS = [
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.ico', '.svg'
]

export const AUDIO_PREVIEW_EXTS = [
  '.mp3', '.wav', '.ogg', '.flac', '.m4a', '.aac', '.oga'
]

export const VIDEO_PREVIEW_EXTS = [
  '.mp4', '.webm', '.ogv', '.mov', '.m4v'
]

/** 轻量纯前端可预览（表格类含 csv/tsv） */
export const OFFICE_LIGHT_EXTS = [
  '.docx', '.xlsx', '.xls', '.pptx', '.pdf'
]

export const CSV_PREVIEW_EXTS = ['.csv', '.tsv']

/** 老格式 / 无轻量引擎：仅提示系统打开 */
export const OFFICE_LEGACY_EXTS = [
  '.doc', '.ppt', '.odt', '.ods', '.odp', '.rtf'
]

/** @deprecated 兼容旧引用 */
export const OFFICE_PREVIEW_EXTS = [
  ...OFFICE_LIGHT_EXTS,
  ...OFFICE_LEGACY_EXTS
]

export const TEXT_PREVIEW_MAX_BYTES = 2 * 1024 * 1024
export const IMAGE_PREVIEW_MAX_BYTES = 8 * 1024 * 1024
export const MEDIA_PREVIEW_MAX_BYTES = 64 * 1024 * 1024
export const OFFICE_PREVIEW_MAX_BYTES = 24 * 1024 * 1024

function officeLightKind (ext) {
  if (ext === '.pdf') return 'pdf'
  if (ext === '.docx') return 'docx'
  if (ext === '.pptx') return 'pptx'
  if (ext === '.xlsx' || ext === '.xls') return 'xlsx'
  return ''
}

const TEXT_NAME_EXACT = new Set([
  'dockerfile', 'makefile', 'gemfile', 'rakefile',
  'license', 'licence', 'readme', 'changelog', 'authors'
])

const IMAGE_MIME = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon',
  '.svg': 'image/svg+xml'
}

const AUDIO_MIME = {
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.oga': 'audio/ogg',
  '.flac': 'audio/flac',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac'
}

const VIDEO_MIME = {
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.ogv': 'video/ogg',
  '.mov': 'video/quicktime',
  '.m4v': 'video/mp4'
}

export function getFileExt (name = '') {
  const n = String(name).trim()
  const i = n.lastIndexOf('.')
  if (i <= 0) return ''
  return n.slice(i).toLowerCase()
}

export function imageMimeOf (name) {
  return IMAGE_MIME[getFileExt(name)] || 'application/octet-stream'
}

export function audioMimeOf (name) {
  return AUDIO_MIME[getFileExt(name)] || 'audio/mpeg'
}

export function videoMimeOf (name) {
  return VIDEO_MIME[getFileExt(name)] || 'video/mp4'
}

/**
 * @returns {{ ok: true, kind: string } | { ok: false, reason: string }}
 */
export function resolvePreviewCapability (file) {
  if (!file || file.isDirectory || file.isParent || file.isEmpty) {
    return { ok: false, reason: '不可预览' }
  }
  const size = Number(file.size) || 0
  const name = String(file.name || '')
  const ext = getFileExt(name)
  const base = name.toLowerCase()

  if (IMAGE_PREVIEW_EXTS.includes(ext)) {
    if (size > IMAGE_PREVIEW_MAX_BYTES) {
      return { ok: false, reason: `图片过大（>${formatBytes(IMAGE_PREVIEW_MAX_BYTES)}），不可预览` }
    }
    return { ok: true, kind: 'image' }
  }

  if (AUDIO_PREVIEW_EXTS.includes(ext)) {
    if (size > MEDIA_PREVIEW_MAX_BYTES) {
      return { ok: false, reason: `音频过大（>${formatBytes(MEDIA_PREVIEW_MAX_BYTES)}）` }
    }
    return { ok: true, kind: 'audio' }
  }

  if (VIDEO_PREVIEW_EXTS.includes(ext)) {
    if (size > MEDIA_PREVIEW_MAX_BYTES) {
      return { ok: false, reason: `视频过大（>${formatBytes(MEDIA_PREVIEW_MAX_BYTES)}）` }
    }
    return { ok: true, kind: 'video' }
  }

  if (MARKDOWN_PREVIEW_EXTS.includes(ext)) {
    if (size > TEXT_PREVIEW_MAX_BYTES) {
      return { ok: false, reason: `文件过大（>${formatBytes(TEXT_PREVIEW_MAX_BYTES)}）` }
    }
    return { ok: true, kind: 'markdown' }
  }

  if (HTML_PREVIEW_EXTS.includes(ext)) {
    if (size > TEXT_PREVIEW_MAX_BYTES) {
      return { ok: false, reason: `文件过大（>${formatBytes(TEXT_PREVIEW_MAX_BYTES)}）` }
    }
    return { ok: true, kind: 'html' }
  }

  if (CSV_PREVIEW_EXTS.includes(ext)) {
    if (size > OFFICE_PREVIEW_MAX_BYTES) {
      return {
        ok: false,
        reason: `表格过大（>${formatBytes(OFFICE_PREVIEW_MAX_BYTES)}），请用系统程序打开`
      }
    }
    return { ok: true, kind: 'csv' }
  }

  if (OFFICE_LIGHT_EXTS.includes(ext)) {
    if (size > OFFICE_PREVIEW_MAX_BYTES) {
      return {
        ok: false,
        reason: `文档过大（>${formatBytes(OFFICE_PREVIEW_MAX_BYTES)}），请用系统程序打开`
      }
    }
    return { ok: true, kind: officeLightKind(ext) }
  }

  if (OFFICE_LEGACY_EXTS.includes(ext)) {
    return {
      ok: true,
      kind: 'office-unsupported',
      reason: officeReason(ext)
    }
  }

  if (size > TEXT_PREVIEW_MAX_BYTES) {
    return { ok: false, reason: `文件过大（>${formatBytes(TEXT_PREVIEW_MAX_BYTES)}），不可预览` }
  }
  if (TEXT_PREVIEW_EXTS.includes(ext) || TEXT_NAME_EXACT.has(base)) {
    return { ok: true, kind: 'text' }
  }
  if (!ext && size > 0 && size < 512 * 1024) {
    return { ok: true, kind: 'text' }
  }
  return { ok: false, reason: '不可预览（不支持该格式）' }
}

function officeReason (ext) {
  return (
    `${ext} 为老格式或缺少轻量解析器，应用内暂不支持真预览。` +
    '请用系统默认程序（Word / WPS / Excel 等）打开。'
  )
}

export function canPreviewAsText (file) {
  const k = resolvePreviewCapability(file).kind
  return k === 'text' || k === 'markdown' || k === 'html'
}

const KIND_LABEL = {
  text: '文本预览',
  markdown: 'Markdown 预览',
  html: 'HTML 预览',
  image: '图片预览',
  audio: '音频预览',
  video: '视频预览',
  docx: 'Word 预览',
  xlsx: 'Excel 预览',
  pptx: 'PPT 预览',
  pdf: 'PDF 预览',
  csv: '表格预览',
  'office-unsupported': 'Office（不支持）'
}

function modalWidth (kind) {
  if (kind === 'video' || OFFICE_LIGHT_KINDS.has(kind)) return 980
  if (kind === 'image' || kind === 'audio') return 920
  if (kind === 'html' || kind === 'markdown') return 900
  return 860
}

export function FilePreviewModal ({
  open,
  file,
  kind = 'text',
  content = '',
  loading = false,
  error = '',
  onClose
}) {
  if (!open || !file) return null
  const title = `预览 · ${file.name || ''}`
  const kindLabel = KIND_LABEL[kind] || '预览'

  return (
    <Modal
      open={open}
      title={title}
      onCancel={onClose}
      width={modalWidth(kind)}
      zIndex={1200}
      footer={[
        <Button key='close' type='primary' onClick={onClose}>关闭</Button>
      ]}
      destroyOnClose
    >
      <div className='sftp-file-preview'>
        <div className='sftp-file-preview-meta'>
          {file.name}
          {file.size != null ? ` · ${formatBytes(Number(file.size) || 0)}` : ''}
          <span className='sftp-file-preview-kind'>{kindLabel}</span>
        </div>
        {loading
          ? <div className='pd2 aligncenter'><Spin tip='读取中…' /></div>
          : null}
        {!loading && error
          ? <div className='sftp-file-preview-error'>{error}</div>
          : null}
        {!loading && !error && kind === 'image'
          ? (
            <div className='sftp-file-preview-image-wrap'>
              <img
                className='sftp-file-preview-image'
                src={content}
                alt={file.name || 'preview'}
              />
            </div>
            )
          : null}
        {!loading && !error && kind === 'audio'
          ? (
            <MediaPreviewPlayer
              kind='audio'
              src={content}
              fileName={file.name}
            />
            )
          : null}
        {!loading && !error && kind === 'video'
          ? (
            <MediaPreviewPlayer
              kind='video'
              src={content}
              fileName={file.name}
            />
            )
          : null}
        {!loading && !error && kind === 'markdown'
          ? (
            <div className='sftp-file-preview-markdown'>
              <ReactMarkdown>
                {content == null || content === '' ? '_（空文件）_' : content}
              </ReactMarkdown>
            </div>
            )
          : null}
        {!loading && !error && kind === 'html'
          ? (
            <iframe
              className='sftp-file-preview-html'
              title={file.name || 'html-preview'}
              sandbox=''
              srcDoc={content || '<p>（空文件）</p>'}
            />
            )
          : null}
        {!loading && !error && OFFICE_LIGHT_KINDS.has(kind) && content != null
          ? (
            <OfficeDocViewer
              kind={kind}
              data={content}
              fileName={file.name}
            />
            )
          : null}
        {!loading && !error && kind === 'office-unsupported'
          ? (
            <Alert
              type='warning'
              showIcon
              message='暂不支持真预览'
              description={content || officeReason(getFileExt(file.name))}
            />
            )
          : null}
        {!loading && !error && kind === 'text'
          ? (
            <pre className='sftp-file-preview-body'>
              {content == null || content === '' ? '（空文件）' : content}
            </pre>
            )
          : null}
      </div>
    </Modal>
  )
}

/** 尝试预览；不可预览时提示并返回 false */
export function warnIfCannotPreview (file) {
  const cap = resolvePreviewCapability(file)
  if (!cap.ok) {
    message.warning(cap.reason || '不可预览')
    return false
  }
  return true
}
