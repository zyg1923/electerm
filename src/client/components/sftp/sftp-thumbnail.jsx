/**
 * 列表真缩略图（通用缓存）：
 * - 类型/色块同步渲染，首帧不错位
 * - 图片/视频结果进内存缓存；滑走再回来直接命中，不再「先占位再刷新」
 * - 视频首次解码后转成静态海报图再缓存，避免 <video> 反复挂载闪一下
 * - 同文件并发加载合并为一次读盘
 */

import { Component } from 'react'
import { getFileExt, imageMimeOf, IMAGE_PREVIEW_EXTS } from './sftp-file-preview'
import FileIcon from './file-icon'
import {
  isSftpListScrolling,
  subscribeSftpScrollActivity
} from './sftp-scroll-activity'

const THUMB_MAX_BYTES = 2 * 1024 * 1024
const VIDEO_EXTS = new Set(['.mp4', '.webm', '.ogg', '.mov', '.mkv', '.avi'])
const AUDIO_EXTS = new Set(['.mp3', '.wav', '.flac', '.aac', '.m4a', '.ogg'])
const OFFICE_EXTS = {
  '.doc': { label: 'DOC', color: '#2b579a' },
  '.docx': { label: 'DOCX', color: '#2b579a' },
  '.xls': { label: 'XLS', color: '#1d6f42' },
  '.xlsx': { label: 'XLSX', color: '#1d6f42' },
  '.csv': { label: 'CSV', color: '#1d6f42' },
  '.ppt': { label: 'PPT', color: '#c43e1c' },
  '.pptx': { label: 'PPTX', color: '#c43e1c' },
  '.pdf': { label: 'PDF', color: '#b30b00' },
  '.rtf': { label: 'RTF', color: '#2b579a' },
  '.odt': { label: 'ODT', color: '#0c5a9e' },
  '.ods': { label: 'ODS', color: '#0c5a9e' },
  '.odp': { label: 'ODP', color: '#0c5a9e' }
}
const TEXT_EXTS = new Set([
  '.txt', '.md', '.log', '.json', '.yml', '.yaml', '.ini', '.conf',
  '.js', '.ts', '.jsx', '.tsx', '.py', '.go', '.rs', '.java', '.css', '.html', '.xml', '.sh'
])

/**
 * 缓存条目：
 * - { mode:'img', src } 静态图（图片原图或视频海报）—— 回滑首帧直接用
 * - { mode:'icon' } 已尝试过但无法稳定展示，固定走图标，禁止反复读盘闪烁
 */
const memCache = new Map()
/** @type {Map<string, Promise<{ mode: string, src?: string } | null>>} */
const inflight = new Map()
const MAX_CACHE = 500
const DEFER_MS = 80
const DEFER_SCROLL_MS = 160
const POSTER_SIZE = 64

function thumbKey (file) {
  if (!file) return ''
  return [
    file.type || 'local',
    file.fullPath || file.id || '',
    file.name || '',
    file.size || 0,
    file.modifyTime || file.mtime || ''
  ].join('::')
}

function cacheGet (key) {
  if (!key || !memCache.has(key)) return null
  const val = memCache.get(key)
  // LRU：读后挪到末尾
  memCache.delete(key)
  memCache.set(key, val)
  return val
}

function cacheSet (key, val) {
  if (!key || !val?.mode) return
  if (val.mode === 'img' && !val.src) return
  if (memCache.has(key)) memCache.delete(key)
  memCache.set(key, val)
  while (memCache.size > MAX_CACHE) {
    const first = memCache.keys().next().value
    memCache.delete(first)
  }
}

function kindOf (file) {
  if (!file || file.isDirectory || file.isParent || file.isEmpty) return 'icon'
  const ext = getFileExt(file.name)
  const size = Number(file.size) || 0
  if (IMAGE_PREVIEW_EXTS.includes(ext) && size > 0 && size <= THUMB_MAX_BYTES) return 'image'
  if (VIDEO_EXTS.has(ext) && size > 0 && size <= THUMB_MAX_BYTES * 4) return 'video'
  if (AUDIO_EXTS.has(ext)) return 'audio'
  if (OFFICE_EXTS[ext]) return 'office'
  if (TEXT_EXTS.has(ext)) return 'text'
  return 'icon'
}

function tileInfo (file, kind) {
  const ext = getFileExt(file?.name)
  if (kind === 'office') return OFFICE_EXTS[ext] || { label: 'FILE', color: '#595959' }
  if (kind === 'audio') return { label: (ext || '.MP3').replace('.', '').slice(0, 4).toUpperCase() || 'AUD', color: '#722ed1' }
  if (kind === 'text') {
    return {
      label: (ext || '.TXT').replace('.', '').slice(0, 4).toUpperCase() || 'TXT',
      color: '#595959'
    }
  }
  return null
}

async function readBase64 (file, sftp) {
  const full = file.fullPath || `${String(file.path || '').replace(/[/\\]+$/, '')}/${file.name}`
  const isRemote = file.type === 'remote'
  if (isRemote && sftp?.readFileAsBase64) {
    return sftp.readFileAsBase64(full)
  }
  if (window.fs?.readFileAsBase64) {
    return window.fs.readFileAsBase64(full)
  }
  throw new Error('no reader')
}

/** 把视频 dataUrl 画成静态海报，回滑时用 <img>，不再闪 */
function videoToPoster (dataUrl, size = POSTER_SIZE) {
  return new Promise((resolve) => {
    const video = document.createElement('video')
    let done = false
    const finish = (src) => {
      if (done) return
      done = true
      video.removeAttribute('src')
      video.load?.()
      resolve(src || null)
    }
    video.muted = true
    video.playsInline = true
    video.preload = 'metadata'
    video.onloadeddata = () => {
      try {
        video.currentTime = Math.min(0.1, (video.duration || 1) * 0.01)
      } catch (e) {
        // ignore seek errors, try draw anyway
      }
    }
    const draw = () => {
      try {
        const canvas = document.createElement('canvas')
        canvas.width = size
        canvas.height = size
        const ctx = canvas.getContext('2d')
        if (!ctx || !video.videoWidth) {
          finish(null)
          return
        }
        const vw = video.videoWidth
        const vh = video.videoHeight
        const scale = Math.max(size / vw, size / vh)
        const w = vw * scale
        const h = vh * scale
        ctx.drawImage(video, (size - w) / 2, (size - h) / 2, w, h)
        finish(canvas.toDataURL('image/jpeg', 0.72))
      } catch (e) {
        finish(null)
      }
    }
    video.onseeked = draw
    video.onerror = () => finish(null)
    // 部分格式 seek 不触发，超时直接画
    setTimeout(() => {
      if (!done && video.readyState >= 2) draw()
      else if (!done) finish(null)
    }, 800)
    video.src = dataUrl
  })
}

/**
 * 加载媒体缩略并写入缓存。
 * 视频只缓存静态海报：回滑用 <img>，不再挂载 <video> 闪一下。
 */
function loadMediaThumb (file, sftp, kind) {
  const key = thumbKey(file)
  const hit = cacheGet(key)
  if (hit) return Promise.resolve(hit)
  if (inflight.has(key)) return inflight.get(key)

  const task = (async () => {
    try {
      const b64 = await readBase64(file, sftp)
      const ext = getFileExt(file.name)
      if (kind === 'image') {
        const mime = imageMimeOf(file.name)
        const dataUrl = String(b64).startsWith('data:') ? b64 : `data:${mime};base64,${b64}`
        const entry = { mode: 'img', src: dataUrl }
        cacheSet(key, entry)
        return entry
      }
      const mime = ext === '.webm' ? 'video/webm' : ext === '.ogg' ? 'video/ogg' : 'video/mp4'
      const dataUrl = String(b64).startsWith('data:') ? b64 : `data:${mime};base64,${b64}`
      const poster = await videoToPoster(dataUrl)
      if (poster) {
        const entry = { mode: 'img', src: poster }
        cacheSet(key, entry)
        return entry
      }
      // 抽帧失败：记住走图标，禁止回滑反复读盘 + 闪烁
      const iconEntry = { mode: 'icon' }
      cacheSet(key, iconEntry)
      return iconEntry
    } catch (e) {
      cacheSet(key, { mode: 'icon' })
      return { mode: 'icon' }
    } finally {
      inflight.delete(key)
    }
  })()

  inflight.set(key, task)
  return task
}

function TypeTile ({ label, color, size }) {
  return (
    <span
      className='sftp-thumb-tile'
      style={{
        width: size,
        height: size,
        background: color,
        fontSize: Math.max(7, Math.floor(size / 4))
      }}
      title={label}
    >
      {label}
    </span>
  )
}

function initialMediaState (file) {
  const kind = kindOf(file)
  if (kind !== 'image' && kind !== 'video') {
    return { src: '', err: false, pending: false }
  }
  const hit = cacheGet(thumbKey(file))
  if (hit?.mode === 'img' && hit.src) {
    return { src: hit.src, err: false, pending: false }
  }
  if (hit?.mode === 'icon') {
    // 已确认无法稳定缩略：固定图标，pending=false 不再加载
    return { src: '', err: false, pending: false, lockedIcon: true }
  }
  return { src: '', err: false, pending: true }
}

export default class FileThumbnail extends Component {
  constructor (props) {
    super(props)
    // 首帧就用缓存，避免 mount 后再 setState 造成「又更新了」
    this.state = initialMediaState(props.file)
  }

  componentDidMount () {
    this._unsubScroll = subscribeSftpScrollActivity((on) => {
      if (!on && this.state.pending && !this.state.src && !this.state.lockedIcon) {
        this.ensureMedia(true)
      }
    })
    this.ensureMedia()
  }

  componentDidUpdate (prev) {
    const a = prev.file
    const b = this.props.file
    const fileChanged = a?.id !== b?.id ||
      a?.name !== b?.name ||
      a?.size !== b?.size ||
      a?.fullPath !== b?.fullPath ||
      a?.modifyTime !== b?.modifyTime

    if (fileChanged) {
      this.clearDefer()
      this.setState(initialMediaState(b), () => this.ensureMedia())
    }
  }

  componentWillUnmount () {
    this._dead = true
    this.clearDefer()
    this._unsubScroll?.()
    this._unsubScroll = null
  }

  clearDefer = () => {
    clearTimeout(this._deferTimer)
    this._deferTimer = null
  }

  ensureMedia = (force = false) => {
    const { file, sftp } = this.props
    const kind = kindOf(file)
    if (kind !== 'image' && kind !== 'video') return
    if (this.state.lockedIcon) return

    const key = thumbKey(file)
    const hit = cacheGet(key)
    if (hit?.mode === 'img' && hit.src) {
      if (this.state.src !== hit.src || this.state.pending) {
        this.setState({ src: hit.src, err: false, pending: false, lockedIcon: false })
      }
      return
    }
    if (hit?.mode === 'icon') {
      if (this.state.pending || this.state.src) {
        this.setState({ src: '', err: false, pending: false, lockedIcon: true })
      }
      return
    }
    if (this.state.src && !force) return

    this.clearDefer()
    // 滑动中再延后；停住后由 scroll activity 回调补加载
    const wait = isSftpListScrolling() ? DEFER_SCROLL_MS : DEFER_MS
    this._deferTimer = setTimeout(() => {
      this._deferTimer = null
      if (this._dead) return
      if (isSftpListScrolling()) {
        // 仍在滑：等停稳，不读盘
        return
      }
      loadMediaThumb(file, sftp, kind).then((entry) => {
        if (this._dead) return
        if (entry?.mode === 'img' && entry.src) {
          this.setState({ src: entry.src, err: false, pending: false, lockedIcon: false })
        } else {
          this.setState({ src: '', err: false, pending: false, lockedIcon: true })
        }
      })
    }, wait)
  }

  render () {
    const { file, size = 28, customIcon, metaKey, className } = this.props
    const { src, err } = this.state
    if (!file) return null

    const kind = kindOf(file)
    const boxCls = 'sftp-thumb' + (className ? ` ${className}` : '')

    // 色块类型：纯同步，回滑不会再变
    const tile = tileInfo(file, kind)
    if (tile) {
      return <TypeTile label={tile.label} color={tile.color} size={size} />
    }

    // 图片 / 视频海报：一律 <img>，缓存命中时构造函数已带 src，首帧即最终态
    if ((kind === 'image' || kind === 'video') && src && !err) {
      return (
        <img
          className={boxCls}
          src={src}
          alt=''
          draggable={false}
          style={{ width: size, height: size, objectFit: 'cover' }}
        />
      )
    }

    return (
      <span className={boxCls} style={{ width: size, height: size }}>
        <FileIcon
          file={file}
          customIcon={customIcon}
          metaKey={metaKey}
        />
      </span>
    )
  }
}

export function supportsThumbnail (file) {
  const k = kindOf(file)
  return k === 'image' || k === 'video' || k === 'audio' || k === 'office' || k === 'text'
}

/** 测试/调试用 */
export function __clearThumbCacheForTest () {
  memCache.clear()
  inflight.clear()
}
