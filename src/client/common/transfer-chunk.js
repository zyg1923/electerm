/**
 * Transfer slice / segment options from user settings.
 */

const UNIT_FACTOR = {
  KB: 1024,
  MB: 1024 * 1024,
  GB: 1024 * 1024 * 1024
}

export const TRANSFER_CHUNK_UNITS = ['KB', 'MB', 'GB']

/** Clamp and normalize unit. */
export function normalizeChunkUnit (unit) {
  const u = String(unit || 'KB').toUpperCase()
  return UNIT_FACTOR[u] ? u : 'KB'
}

/**
 * Resolve chunk bytes + concurrency from config.
 * Supports legacy `transferChunkSizeKb`.
 */
export function resolveTransferChunkOptions (config = {}) {
  const unit = normalizeChunkUnit(
    config.transferChunkSizeUnit ||
    (config.transferChunkSizeKb != null && !config.transferChunkSize ? 'KB' : 'KB')
  )
  let value = Number(config.transferChunkSize)
  if (!Number.isFinite(value) || value <= 0) {
    // migrate old KB-only setting
    value = Number(config.transferChunkSizeKb)
  }
  if (!Number.isFinite(value) || value <= 0) {
    value = 32
  }
  const factor = UNIT_FACTOR[unit]
  // Cap at 8GB equivalent in bytes for safety
  const chunkSize = Math.max(4096, Math.min(8 * UNIT_FACTOR.GB, Math.round(value * factor)))
  // Global thread-pool cap (not per-file default)
  const concurrency = Math.max(1, Math.min(256, Number(config.transferConcurrency) || 8))
  return {
    chunkSize,
    concurrency,
    chunkSizeValue: value,
    chunkSizeUnit: unit,
    /** e.g. "32KB × 8" */
    label: `${formatChunkLabel(value, unit)} × ${concurrency}`
  }
}

export function formatChunkLabel (value, unit) {
  const u = normalizeChunkUnit(unit)
  const v = Number(value)
  if (!Number.isFinite(v) || v <= 0) {
    return '-'
  }
  const s = Number.isInteger(v) ? String(v) : String(Math.round(v * 100) / 100)
  return s + u
}

export function formatTransferSliceInfo (row) {
  if (row?.chunked === false || row?.transferSliceLabel === '不分片') {
    return '不分片'
  }
  if (row?.transferSliceLabel) {
    return row.transferSliceLabel
  }
  if (row?.chunkSizeValue && row?.chunkSizeUnit) {
    return formatChunkLabel(row.chunkSizeValue, row.chunkSizeUnit) +
      (row.concurrency ? ` × ${row.concurrency}` : '')
  }
  if (row?.chunkSize) {
    const bytes = Number(row.chunkSize)
    let label = formatBytesAuto(bytes)
    if (row.concurrency) {
      label += ` × ${row.concurrency}`
    }
    return label
  }
  return '-'
}

/**
 * How one file should be transferred.
 * - chunking off, or file <= one chunk → single thread, no split
 * - otherwise threads = min(desiredConcurrency, poolMax, ceil(size / chunk))
 * Default desiredConcurrency is 1 (single-thread); multi-thread is opt-in per task.
 */
export function planFileTransfer (config = {}, fileSize = 0, opts = {}) {
  const slice = resolveTransferChunkOptions(config)
  const size = Number(fileSize) || 0
  const enabled = config.transferChunkEnabled !== false
  const tooSmall = size > 0 && size <= slice.chunkSize
  const chunked = enabled && !tooSmall
  const pieces = chunked && size > 0
    ? Math.ceil(size / slice.chunkSize)
    : 1
  const poolMax = slice.concurrency
  const rawWant = Number(opts.desiredConcurrency)
  const want = Math.max(
    1,
    Math.min(poolMax, Number.isFinite(rawWant) && rawWant > 0 ? rawWant : 1)
  )
  const threads = chunked
    ? Math.min(want, Math.max(1, pieces))
    : 1
  const effectivelyChunked = chunked && threads > 1
  const label = effectivelyChunked
    ? `${formatChunkLabel(slice.chunkSizeValue, slice.chunkSizeUnit)} × ${threads}`
    : (chunked && threads === 1 ? `${formatChunkLabel(slice.chunkSizeValue, slice.chunkSizeUnit)} × 1` : '不分片')
  return {
    ...slice,
    chunked: effectivelyChunked || (chunked && threads === 1),
    threads,
    pieces,
    label,
    fileSize: size,
    desiredConcurrency: want,
    poolMax
  }
}

function formatBytesAuto (bytes) {
  const n = Number(bytes)
  if (!Number.isFinite(n) || n <= 0) return '-'
  if (n >= UNIT_FACTOR.GB && n % UNIT_FACTOR.GB === 0) {
    return (n / UNIT_FACTOR.GB) + 'GB'
  }
  if (n >= UNIT_FACTOR.MB && n % UNIT_FACTOR.MB === 0) {
    return (n / UNIT_FACTOR.MB) + 'MB'
  }
  if (n >= UNIT_FACTOR.KB) {
    const kb = n / UNIT_FACTOR.KB
    return (Number.isInteger(kb) ? kb : Math.round(kb * 100) / 100) + 'KB'
  }
  return n + 'B'
}

/**
 * Local download directory fallback:
 * config.defaultDownloadPath → startDirectoryLocal → user home.
 */
export function getDefaultDownloadDir () {
  const cfg = window.store?.config || {}
  const raw = String(
    cfg.defaultDownloadPath ||
    cfg.startDirectoryLocal ||
    window.pre?.homeOrTmp ||
    ''
  ).trim()
  return raw
}
