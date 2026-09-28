/**
 * Reusable input helpers: EnhancedInput / EnhancedTextArea with a quick
 * action toolbar (clear / copy / paste / paste-plain / insert timestamp /
 * JSON format+compress). Clipboard prefers navigator.clipboard and falls
 * back to document.execCommand for copying.
 *
 * EnhancedInput uses antd Input.suffix so layout/width behave exactly like
 * a plain Input; EnhancedTextArea wraps TextArea with a floating toolbar at
 * the top-right corner.
 */

import { useState } from 'react'
import { Input, message } from 'antd'
import {
  AlignLeftOutlined,
  ClearOutlined,
  CompressOutlined,
  CopyOutlined,
  FieldTimeOutlined,
  FileTextOutlined,
  ImportOutlined
} from '@ant-design/icons'
import './input-tools.styl'

const DEFAULT_TOOLS = ['clear', 'copy', 'paste', 'pastePlain', 'timestamp']

async function readClipboardText () {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.readText === 'function') {
      return await navigator.clipboard.readText()
    }
  } catch (err) {
    // permission denied or browser limitation
  }
  return ''
}

async function writeClipboardText (text) {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch (err) {
    // fall through to legacy copy
  }
  try {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.setAttribute('readonly', '')
    ta.style.position = 'fixed'
    ta.style.top = '-9999px'
    document.body.appendChild(ta)
    ta.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(ta)
    return ok
  } catch (err) {
    return false
  }
}

function nowText () {
  const d = new Date()
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ` +
    `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

function ToolButton ({ title, icon, disabled, onClick }) {
  return (
    <span
      className={'ops-input-tool-btn' + (disabled ? ' disabled' : '')}
      title={title}
      onClick={(e) => {
        e.stopPropagation()
        if (!disabled) onClick()
      }}
    >
      {icon}
    </span>
  )
}

export function InputToolbar ({ value, onChange, tools, onAction }) {
  const [busy, setBusy] = useState(false)
  const text = String(value ?? '')
  const enabled = (key) => (tools || DEFAULT_TOOLS).includes(key)

  async function paste () {
    setBusy(true)
    try {
      const t = await readClipboardText()
      if (!t) {
        message.warning('剪贴板为空或无法读取')
        return
      }
      onChange(t)
      onAction?.('paste')
    } finally {
      setBusy(false)
    }
  }

  function insertTimestamp () {
    const ts = nowText()
    onChange(text ? `${text}\n${ts}` : ts)
    onAction?.('timestamp')
  }

  function jsonFormat (compress) {
    const raw = text.trim()
    if (!raw) {
      return message.warning('内容为空')
    }
    try {
      const obj = JSON.parse(raw)
      onChange(compress ? JSON.stringify(obj) : JSON.stringify(obj, null, 2))
      onAction?.('json')
    } catch (err) {
      message.error('JSON 无效: ' + (err?.message || err))
    }
  }

  return (
    <span className='ops-input-tools-bar'>
      {enabled('clear')
        ? <ToolButton title='清空' disabled={!text || busy} icon={<ClearOutlined />} onClick={() => onChange('')} />
        : null}
      {enabled('copy')
        ? (
          <ToolButton
            title='复制'
            disabled={!text || busy}
            icon={<CopyOutlined />}
            onClick={async () => {
              const ok = await writeClipboardText(text)
              message[ok ? 'success' : 'error'](ok ? '已复制' : '复制失败')
            }}
          />
          )
        : null}
      {enabled('paste')
        ? <ToolButton title='粘贴' disabled={busy} icon={<ImportOutlined />} onClick={paste} />
        : null}
      {enabled('pastePlain')
        ? <ToolButton title='粘贴纯文本' disabled={busy} icon={<FileTextOutlined />} onClick={paste} />
        : null}
      {enabled('timestamp')
        ? <ToolButton title='插入时间戳' disabled={busy} icon={<FieldTimeOutlined />} onClick={insertTimestamp} />
        : null}
      {enabled('jsonFormat')
        ? <ToolButton title='JSON 格式化' disabled={!text || busy} icon={<AlignLeftOutlined />} onClick={() => jsonFormat(false)} />
        : null}
      {enabled('jsonCompress')
        ? <ToolButton title='JSON 压缩' disabled={!text || busy} icon={<CompressOutlined />} onClick={() => jsonFormat(true)} />
        : null}
    </span>
  )
}

export function EnhancedInput ({ tools, onAction, suffix, onChange, ...rest }) {
  const { value } = rest
  const setValue = (v) => onChange({ target: { value: v } })
  return (
    <Input
      {...rest}
      onChange={onChange}
      suffix={(
        <span className='ops-input-tools-inline'>
          {suffix}
          <InputToolbar value={value} onChange={setValue} tools={tools} onAction={onAction} />
        </span>
      )}
    />
  )
}

export function EnhancedTextArea ({ tools, onAction, className, style, onChange, ...rest }) {
  const { value } = rest
  const setValue = (v) => onChange({ target: { value: v } })
  return (
    <div className={'ops-input-tools' + (className ? ` ${className}` : '')} style={style}>
      <Input.TextArea {...rest} onChange={onChange} />
      <InputToolbar value={value} onChange={setValue} tools={tools} onAction={onAction} />
    </div>
  )
}
