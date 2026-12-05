/**
 * file/folder icon by ext or name;
 * supports: custom emoji, custom SVG (path/ext/nameRule/default), system icon for local exe
 */

import { useEffect, useState } from 'react'
import { getIconForFile, getIconForFolder } from 'electerm-icons'
import { detectLangIcon, isImageName } from './sftp-file-meta'
import {
  loadIconAssets,
  resolveIconDecision,
  subscribeVisualAssets,
  builtinIconSrc
} from './sftp-visual-assets'

// names covered by the built-in rounded icon set (src/client/entry/rounded-icons)
const ROUNDED_ICON_NAMES = new Set([
  'default_file.svg',
  'default_folder.svg',
  'default_folder_opened.svg',
  'default_root_folder.svg',
  'default_root_folder_opened.svg',
  'file_type_c.svg',
  'file_type_cmake.svg',
  'file_type_cpp.svg',
  'file_type_csharp.svg',
  'file_type_css.svg',
  'file_type_docker.svg',
  'file_type_excel.svg',
  'file_type_git.svg',
  'file_type_go.svg',
  'file_type_html.svg',
  'file_type_ini.svg',
  'file_type_java.svg',
  'file_type_js.svg',
  'file_type_json.svg',
  'file_type_kotlin.svg',
  'file_type_license.svg',
  'file_type_log.svg',
  'file_type_markdown.svg',
  'file_type_package.svg',
  'file_type_pdf.svg',
  'file_type_php.svg',
  'file_type_powershell.svg',
  'file_type_python.svg',
  'file_type_ruby.svg',
  'file_type_rust.svg',
  'file_type_shell.svg',
  'file_type_sql.svg',
  'file_type_svg.svg',
  'file_type_swift.svg',
  'file_type_toml.svg',
  'file_type_typescript.svg',
  'file_type_xml.svg',
  'file_type_yaml.svg',
  'file_type_zip.svg'
])

const systemIconCache = new Map()
const SYSTEM_CACHE_MAX = 300

function cacheSystemIcon (key, val) {
  if (systemIconCache.size >= SYSTEM_CACHE_MAX) {
    const first = systemIconCache.keys().next().value
    systemIconCache.delete(first)
  }
  systemIconCache.set(key, val)
}

function resolveLocalFullPath (file) {
  if (!file) return ''
  if (file.fullPath) return String(file.fullPath)
  const base = String(file.path || '').replace(/[/\\]+$/, '')
  const name = String(file.name || '')
  if (!base || !name) return ''
  const sep = /\\/.test(base) ? '\\' : '/'
  return `${base}${sep}${name}`
}

function BuiltinImg ({ file, ...extra }) {
  const { extIconPath, roundedIconPath } = window.pre || {}
  const name = file.isDirectory
    ? getIconForFolder(file.name)
    : getIconForFile(file.name)
  const src = ROUNDED_ICON_NAMES.has(name)
    ? builtinIconSrc(name)
    : (extIconPath || roundedIconPath || '') + name
  return (
    <img
      src={src}
      height={16}
      alt=''
      {...extra}
    />
  )
}

function SystemFileIcon ({ file, ...extra }) {
  const full = resolveLocalFullPath(file)
  const [src, setSrc] = useState(() => (full && systemIconCache.get(full)) || '')

  useEffect(() => {
    let dead = false
    if (!full) {
      setSrc('')
      return undefined
    }
    const cached = systemIconCache.get(full)
    if (cached) {
      setSrc(cached)
      return undefined
    }
    const run = window.pre?.runGlobalAsync
    if (typeof run !== 'function') {
      setSrc('')
      return undefined
    }
    run('getFileIcon', full, 'small')
      .then((dataUrl) => {
        if (dead) return
        if (dataUrl) {
          cacheSystemIcon(full, dataUrl)
          setSrc(dataUrl)
        } else {
          setSrc('')
        }
      })
      .catch(() => {
        if (!dead) setSrc('')
      })
    return () => { dead = true }
  }, [full])

  if (!src) {
    return <BuiltinImg file={file} {...extra} />
  }
  const { className, ...rest } = extra
  return (
    <img
      src={src}
      height={16}
      width={16}
      alt=''
      className={'sftp-system-file-icon' + (className ? ` ${className}` : '')}
      title={file?.name || ''}
      {...rest}
    />
  )
}

export default function FileIcon ({
  file,
  customIcon,
  showLangHint = false,
  metaKey = '',
  ...extra
}) {
  const [, setTick] = useState(0)
  useEffect(() => subscribeVisualAssets(() => setTick(t => t + 1)), [])

  const emoji = customIcon || file?.metaIcon || file?.customIcon
  if (emoji) {
    const { className, ...rest } = extra
    return (
      <span
        className={'sftp-meta-custom-icon' + (className ? ` ${className}` : '')}
        title={file?.name || ''}
        {...rest}
      >
        {emoji}
      </span>
    )
  }

  const assets = loadIconAssets()
  const decision = resolveIconDecision({ file, metaKey, assets })
  if (decision?.mode === 'url' && decision.src) {
    const { className, ...rest } = extra
    return (
      <img
        src={decision.src}
        height={16}
        width={16}
        alt=''
        className={'sftp-custom-svg-icon' + (className ? ` ${className}` : '')}
        title={file?.name || ''}
        {...rest}
      />
    )
  }
  if (decision?.mode === 'system') {
    return <SystemFileIcon file={file} {...extra} />
  }

  // folder language / image hint badge (lightweight fallback when no thumb)
  if (showLangHint && file && !file.isDirectory) {
    if (isImageName(file.name)) {
      return <span className='sftp-meta-custom-icon' title='图片'>🖼️</span>
    }
    const lang = detectLangIcon(file.name)
    if (lang && extra.preferLangEmoji) {
      return <span className='sftp-meta-custom-icon' title={lang.lang}>{lang.icon}</span>
    }
  }

  return <BuiltinImg file={file} {...extra} />
}
