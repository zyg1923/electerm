/**
 * 轻量 Office / PDF / CSV 预览（纯前端）
 * docx → docx-preview
 * xlsx/xls → @js-preview/excel
 * pptx → pptx-preview
 * pdf → pdfjs-dist（无 worker 回退）
 * csv/tsv → 表格 HTML（类 Excel 浏览）
 */

import { useEffect, useRef, useState } from 'react'
import { Spin, Alert } from 'antd'
import { renderAsync as renderDocx } from 'docx-preview'
import jsPreviewExcel from '@js-preview/excel'
import { init as initPptx } from 'pptx-preview'
import '@js-preview/excel/lib/index.css'

export const OFFICE_LIGHT_KINDS = new Set(['docx', 'xlsx', 'pptx', 'pdf', 'csv'])

function copyPdfBytes (data) {
  if (!data) return new Uint8Array()
  if (data instanceof Uint8Array) return data.slice()
  if (data instanceof ArrayBuffer) return new Uint8Array(data.slice(0))
  if (ArrayBuffer.isView(data)) {
    return new Uint8Array(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength))
  }
  return new Uint8Array()
}

let _pdfjsReady = null

async function loadPdfjs () {
  if (_pdfjsReady) return _pdfjsReady
  _pdfjsReady = (async () => {
    const pdfjs = await import('pdfjs-dist')
    // Vite 原生 Worker：在 Electron 里比 ?url / 相对路径稳
    try {
      const PdfWorker = (await import('pdfjs-dist/build/pdf.worker.min.mjs?worker')).default
      if (typeof PdfWorker === 'function') {
        pdfjs.GlobalWorkerOptions.workerPort = new PdfWorker()
      }
    } catch (e) {
      try {
        const urlMod = await import('pdfjs-dist/build/pdf.worker.min.mjs?url')
        pdfjs.GlobalWorkerOptions.workerSrc = urlMod.default || urlMod
      } catch (e2) {
        pdfjs.GlobalWorkerOptions.workerSrc = new URL(
          'pdfjs-dist/build/pdf.worker.min.mjs',
          import.meta.url
        ).toString()
      }
    }
    return pdfjs
  })()
  return _pdfjsReady
}

async function renderPdf (container, data) {
  const pdfjsLib = await loadPdfjs()
  const bytes = copyPdfBytes(data)
  if (!bytes.length) throw new Error('PDF 数据为空')

  const pdf = await pdfjsLib.getDocument({
    data: bytes,
    useSystemFonts: true,
    isEvalSupported: false,
    disableAutoFetch: true,
    disableStream: true
  }).promise

  const wrap = document.createElement('div')
  wrap.className = 'sftp-pdf-pages'
  container.appendChild(wrap)
  const maxPages = Math.min(pdf.numPages, 40)
  for (let i = 1; i <= maxPages; i++) {
    const page = await pdf.getPage(i)
    const viewport = page.getViewport({ scale: 1.15 })
    const canvas = document.createElement('canvas')
    canvas.className = 'sftp-pdf-page'
    canvas.width = viewport.width
    canvas.height = viewport.height
    wrap.appendChild(canvas)
    const canvasContext = canvas.getContext('2d')
    const params = { canvasContext, viewport, canvas }
    await page.render(params).promise
  }
  if (pdf.numPages > maxPages) {
    const tip = document.createElement('p')
    tip.className = 'sftp-office-preview-tip'
    tip.textContent = `仅预览前 ${maxPages} 页（共 ${pdf.numPages} 页）`
    wrap.appendChild(tip)
  }
  return () => {
    try { pdf.destroy() } catch (e) {}
  }
}

/** 简易 CSV/TSV 解析（支持引号字段） */
export function parseDelimitedText (text, delimiter) {
  const src = String(text || '').replace(/^\uFEFF/, '')
  const rows = []
  let row = []
  let cell = ''
  let i = 0
  let inQuotes = false
  while (i < src.length) {
    const ch = src[i]
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"'
          i += 2
          continue
        }
        inQuotes = false
        i += 1
        continue
      }
      cell += ch
      i += 1
      continue
    }
    if (ch === '"') {
      inQuotes = true
      i += 1
      continue
    }
    if (ch === delimiter) {
      row.push(cell)
      cell = ''
      i += 1
      continue
    }
    if (ch === '\n') {
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
      i += 1
      continue
    }
    if (ch === '\r') {
      i += 1
      continue
    }
    cell += ch
    i += 1
  }
  if (cell.length || row.length) {
    row.push(cell)
    rows.push(row)
  }
  // 去掉末尾全空行
  while (rows.length && rows[rows.length - 1].every(c => !String(c || '').trim())) {
    rows.pop()
  }
  return rows
}

function detectDelimiter (text, fileName = '') {
  const ext = String(fileName || '').toLowerCase()
  if (ext.endsWith('.tsv')) return '\t'
  const sample = String(text || '').slice(0, 4000)
  const commas = (sample.match(/,/g) || []).length
  const semis = (sample.match(/;/g) || []).length
  const tabs = (sample.match(/\t/g) || []).length
  if (tabs >= commas && tabs >= semis && tabs > 0) return '\t'
  if (semis > commas) return ';'
  return ','
}

function escapeHtml (s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function renderCsvTable (container, text, fileName = '') {
  const delimiter = detectDelimiter(text, fileName)
  const rows = parseDelimitedText(text, delimiter)
  if (!rows.length) {
    container.innerHTML = '<p class="sftp-office-preview-tip">（空表格）</p>'
    return () => {}
  }
  const maxRows = Math.min(rows.length, 500)
  const colCount = rows.reduce((m, r) => Math.max(m, r.length), 0)
  const head = rows[0] || []
  const body = rows.slice(1, maxRows)

  let html = '<div class="sftp-csv-table-wrap"><table class="sftp-csv-table"><thead><tr>'
  html += '<th class="sftp-csv-idx">#</th>'
  for (let c = 0; c < colCount; c++) {
    html += `<th>${escapeHtml(head[c] ?? '')}</th>`
  }
  html += '</tr></thead><tbody>'
  for (let r = 0; r < body.length; r++) {
    html += `<tr><td class="sftp-csv-idx">${r + 1}</td>`
    for (let c = 0; c < colCount; c++) {
      html += `<td>${escapeHtml(body[r][c] ?? '')}</td>`
    }
    html += '</tr>'
  }
  html += '</tbody></table></div>'
  if (rows.length > maxRows) {
    html += `<p class="sftp-office-preview-tip">仅显示前 ${maxRows} 行（共 ${rows.length} 行）</p>`
  }
  container.innerHTML = html
  return () => {}
}

/**
 * @param {{ kind: string, data: ArrayBuffer|string, fileName?: string }} props
 */
export function OfficeDocViewer ({ kind, data, fileName = '' }) {
  const hostRef = useRef(null)
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let dead = false
    let cleanup = () => {}
    const host = hostRef.current

    async function run () {
      if (!host || data == null || data === '') return
      setBusy(true)
      setError('')
      host.innerHTML = ''
      try {
        if (kind === 'docx') {
          await renderDocx(data, host, undefined, {
            inWrapper: true,
            ignoreWidth: true,
            breakPages: true,
            useBase64URL: true
          })
        } else if (kind === 'xlsx') {
          const previewer = jsPreviewExcel.init(host, {
            minColLength: 0,
            minRowLength: 0
          })
          cleanup = () => {
            try { previewer.destroy() } catch (e) {}
          }
          await previewer.preview(data)
        } else if (kind === 'pptx') {
          const previewer = initPptx(host, {
            mode: 'list',
            width: Math.max(480, Math.min(880, host.clientWidth || 800))
          })
          cleanup = () => {
            try { previewer.destroy() } catch (e) {}
          }
          await previewer.preview(data)
        } else if (kind === 'pdf') {
          cleanup = await renderPdf(host, data)
        } else if (kind === 'csv') {
          cleanup = renderCsvTable(host, typeof data === 'string' ? data : '', fileName)
        } else {
          throw new Error(`不支持的预览类型: ${kind}`)
        }
        if (dead) cleanup()
      } catch (e) {
        if (!dead) {
          setError(e?.message || String(e) || '渲染失败')
        }
      } finally {
        if (!dead) setBusy(false)
      }
    }

    run()
    return () => {
      dead = true
      try { cleanup() } catch (e) {}
      if (host) host.innerHTML = ''
    }
  }, [kind, data, fileName])

  return (
    <div className='sftp-office-preview'>
      {busy
        ? <div className='pd2 aligncenter'><Spin tip='解析文档…' /></div>
        : null}
      {error
        ? (
          <Alert
            type='error'
            showIcon
            message='预览失败'
            description={`${error}。可改用系统默认程序打开。`}
          />
          )
        : null}
      <div
        ref={hostRef}
        className='sftp-office-preview-host'
        style={{ display: busy || error ? 'none' : 'block' }}
      />
    </div>
  )
}

/** base64（可带 data: 前缀）→ ArrayBuffer */
export function base64ToArrayBuffer (b64) {
  const raw = String(b64 || '').replace(/^data:[^;]+;base64,/, '')
  const bin = atob(raw)
  const len = bin.length
  const bytes = new Uint8Array(len)
  for (let i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i)
  return bytes.buffer
}
