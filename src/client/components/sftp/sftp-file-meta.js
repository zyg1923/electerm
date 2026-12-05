/**
 * SFTP file/folder metadata: custom icon, tags, notes, KV fields,
 * pin/favorite, access heat, smart folders, filters, batch ops.
 *
 * Key: `${host||'local'}::${type}::${normalizedPath}`
 * Electron：只写 localKv（DB）；读时顺带迁出并清空残留 localStorage。
 * 单测无 window.pre 时走内存。不静态依赖 safe-local-storage（便于 node 单测）。
 */

export const SFTP_FILE_META_LS_KEY = 'sftp-file-meta-v1'
export const SFTP_SMART_FOLDERS_LS_KEY = 'sftp-smart-folders-v1'

function useDbKv () {
  try {
    return !!(
      typeof window !== 'undefined' &&
      window.pre &&
      typeof window.pre.runSync === 'function' &&
      !(window.et && window.et.isWebApp)
    )
  } catch (e) {
    return false
  }
}

function persistGetRaw (key) {
  if (useDbKv()) {
    try {
      let v = window.pre.runSync('localKvGet', key)
      if (v == null) {
        try {
          const legacy = window.localStorage.getItem(key)
          if (legacy != null) {
            window.pre.runSync('localKvSet', key, legacy)
            window.localStorage.removeItem(key)
            v = legacy
          }
        } catch (e) {}
      }
      return v
    } catch (e) {
      return null
    }
  }
  // 非 Electron：禁止作为本项目配置落盘；单测走 memoryStore
  return null
}

function persistSetRaw (key, str) {
  if (useDbKv()) {
    window.pre.runSync('localKvSet', key, str == null ? '' : String(str))
    try { window.localStorage.removeItem(key) } catch (e) {}
    return
  }
  // 非 DB 环境不写浏览器存储（符合项目规则）；由 memoryStore 承接单测
}

export const STATUS_TAGS = [
  { id: 'important', label: '重要', color: '#ff4d4f', emoji: '🔴' },
  { id: 'pending', label: '待处理', color: '#faad14', emoji: '🟡' },
  { id: 'done', label: '已完成', color: '#52c41a', emoji: '🟢' },
  { id: 'prod', label: '生产环境', color: '#722ed1', emoji: '🟣' },
  { id: 'temp', label: '临时文件', color: '#8c8c8c', emoji: '⚪' },
  { id: 'cleanup', label: '待清理', color: '#fa8c16', emoji: '🟠' }
]

export const ICON_PRESETS = [
  '📁', '📂', '📋', '🚀', '⚙️', '🔒', '🗄️', '📝', '🧪', '🔥',
  '⭐', '💡', '🐛', '📦', '🌐', '🔑', '📊', '🧹', '⚠️', '✅'
]

/** 旧版色板 id → hex（兼容已存数据） */
export const LEGACY_COLOR_MAP = {
  red: '#ff4d4f',
  orange: '#fa8c16',
  gold: '#faad14',
  green: '#52c41a',
  blue: '#1677ff',
  purple: '#722ed1',
  gray: '#8c8c8c'
}

/** 默认快捷色；运行时请用 loadColorSwatches()（可自定义，存 DB） */
export const COLOR_SWATCHES = [
  '#ff4d4f', '#fa8c16', '#faad14', '#52c41a',
  '#1677ff', '#722ed1', '#eb2f96', '#13c2c2',
  '#000000', '#8c8c8c', '#ffffff'
]

/**
 * 解析自由颜色：#rgb / #rrggbb / rgb(r,g,b) / 旧版 id
 * @returns {{ hex: string, r: number, g: number, b: number } | null}
 */
export function parseColor (input) {
  if (input == null) return null
  let s = String(input).trim()
  if (!s) return null
  if (LEGACY_COLOR_MAP[s]) s = LEGACY_COLOR_MAP[s]
  const rgbMatch = s.match(/^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})/i)
  if (rgbMatch) {
    const r = Math.min(255, Number(rgbMatch[1]))
    const g = Math.min(255, Number(rgbMatch[2]))
    const b = Math.min(255, Number(rgbMatch[3]))
    return { hex: rgbToHex(r, g, b), r, g, b }
  }
  let hex = s.startsWith('#') ? s.slice(1) : s
  if (/^[0-9a-fA-F]{3}$/.test(hex)) {
    hex = hex.split('').map(c => c + c).join('')
  }
  if (!/^[0-9a-fA-F]{6}$/.test(hex)) return null
  const n = parseInt(hex, 16)
  const r = (n >> 16) & 255
  const g = (n >> 8) & 255
  const b = n & 255
  return { hex: '#' + hex.toLowerCase(), r, g, b }
}

export function rgbToHex (r, g, b) {
  const h = (n) => Math.max(0, Math.min(255, Number(n) || 0)).toString(16).padStart(2, '0')
  return `#${h(r)}${h(g)}${h(b)}`
}

/** RGB → HSL，h∈[0,360), s/l∈[0,1] */
export function rgbToHsl (r, g, b) {
  const rr = r / 255
  const gg = g / 255
  const bb = b / 255
  const max = Math.max(rr, gg, bb)
  const min = Math.min(rr, gg, bb)
  const l = (max + min) / 2
  if (max === min) return { h: 0, s: 0, l }
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  let h = 0
  if (max === rr) h = ((gg - bb) / d + (gg < bb ? 6 : 0)) / 6
  else if (max === gg) h = ((bb - rr) / d + 2) / 6
  else h = ((rr - gg) / d + 4) / 6
  return { h: h * 360, s, l }
}

/**
 * 无颜色排到最后；返回 [h,s,l] 便于比较。
 * h>330 的近红/品红折到色环起点（红→橙→黄→绿→青→蓝→紫）。
 */
export function colorSortKey (colorInput) {
  const parsed = parseColor(colorInput)
  if (!parsed) return [9999, 0, 0]
  const { h, s, l } = rgbToHsl(parsed.r, parsed.g, parsed.b)
  const hue = h > 330 ? h - 360 : h
  return [hue, s, l]
}

function weightValue (meta) {
  const w = meta?.sortWeight
  if (w == null || w === '') return 1e9
  const n = Number(w)
  return Number.isFinite(n) ? n : 1e9
}

/**
 * 置顶组在前 → 手动权重（小在前）→ 色相→饱和度→明度 → 目录 → 名称
 */
export function comparePinThenColor (metaA, metaB, nameA = '', nameB = '', dirA = false, dirB = false) {
  const pinA = metaA?.pinned ? 1 : 0
  const pinB = metaB?.pinned ? 1 : 0
  if (pinA !== pinB) return pinB - pinA

  const wa = weightValue(metaA)
  const wb = weightValue(metaB)
  if (wa !== wb) return wa - wb

  const [ha, sa, la] = colorSortKey(metaA?.color)
  const [hb, sb, lb] = colorSortKey(metaB?.color)
  if (ha !== hb) return ha - hb
  if (sa !== sb) return sa - sb
  if (la !== lb) return la - lb

  if (dirA !== dirB) return dirA ? -1 : 1
  return String(nameA).localeCompare(String(nameB), undefined, { sensitivity: 'base' })
}

/** 归一化成 #rrggbb，写库用 */
export function normalizeColorInput (input) {
  return parseColor(input)?.hex || ''
}

const LANG_ICONS = [
  { re: /\.(js|mjs|cjs|jsx)$/i, icon: '🟨', lang: 'JS' },
  { re: /\.(ts|tsx)$/i, icon: '🔷', lang: 'TS' },
  { re: /\.(py)$/i, icon: '🐍', lang: 'Py' },
  { re: /\.(go)$/i, icon: '🐹', lang: 'Go' },
  { re: /\.(rs)$/i, icon: '🦀', lang: 'Rust' },
  { re: /\.(java|kt)$/i, icon: '☕', lang: 'JVM' },
  { re: /\.(css|scss|less)$/i, icon: '🎨', lang: 'CSS' },
  { re: /\.(html?|vue|svelte)$/i, icon: '🌐', lang: 'Web' },
  { re: /\.(md|markdown)$/i, icon: '📄', lang: 'MD' },
  { re: /\.(json|ya?ml|toml|ini|conf)$/i, icon: '⚙️', lang: 'Cfg' },
  { re: /\.(sh|bash|zsh|ps1)$/i, icon: '💻', lang: 'Shell' },
  { re: /\.(png|jpe?g|gif|webp|svg|ico)$/i, icon: '🖼️', lang: 'Img' },
  { re: /\.(zip|tar|gz|tgz|rar|7z)$/i, icon: '📦', lang: 'Arch' },
  { re: /\.(log)$/i, icon: '📋', lang: 'Log' }
]

const DEFAULT_META = () => ({
  icon: '',
  color: '',
  /** 手动排序权重，越小越靠前；空则只按色相 */
  sortWeight: null,
  tags: [],
  note: '',
  fields: {},
  pinned: false,
  accessCount: 0,
  lastAccessAt: 0,
  updatedAt: 0
})

/** In-memory fallback for unit tests / no window.pre */
let memoryStore = { meta: {}, smartFolders: [] }

function readJson (key, fallback) {
  if (useDbKv()) {
    try {
      const raw = persistGetRaw(key)
      if (raw == null || raw === '') return fallback
      const parsed = JSON.parse(raw)
      return parsed == null ? fallback : parsed
    } catch (err) {
      return fallback
    }
  }
  if (key === SFTP_FILE_META_LS_KEY) return memoryStore.meta || fallback
  if (key === SFTP_SMART_FOLDERS_LS_KEY) return memoryStore.smartFolders || fallback
  return fallback
}

function writeJson (key, value) {
  if (useDbKv()) {
    try {
      persistSetRaw(key, JSON.stringify(value))
      return
    } catch (err) {}
  }
  if (key === SFTP_FILE_META_LS_KEY) memoryStore.meta = value
  if (key === SFTP_SMART_FOLDERS_LS_KEY) memoryStore.smartFolders = value
}

/** Normalize path for stable keys (posix-ish). */
export function normalizeMetaPath (p) {
  let s = String(p || '').replace(/\\/g, '/')
  if (!s) return '/'
  // Windows 盘符统一小写，避免 F: / f: 键不一致
  if (/^[a-zA-Z]:/.test(s)) {
    s = s.charAt(0).toLowerCase() + s.slice(1)
  } else if (!s.startsWith('/') && !s.startsWith('//')) {
    s = '/' + s
  }
  s = s.replace(/\/+/g, '/')
  if (s.length > 1 && s.endsWith('/')) s = s.slice(0, -1)
  return s
}

/** 解析文件/文件夹的绝对路径（优先 fullPath，否则 path+name） */
export function resolveFileMetaPath (file) {
  if (!file) return ''
  if (file.fullPath) return String(file.fullPath)
  const parent = String(file.path || '')
  const name = String(file.name || '')
  if (parent && name) {
    const base = parent.replace(/[/\\]+$/, '')
    // 若 path 已以 name 结尾（少数接口直接给全路径），不再拼接
    const normBase = normalizeMetaPath(base)
    const normName = name.replace(/\\/g, '/')
    if (
      normBase === normalizeMetaPath(name) ||
      normBase.endsWith('/' + normName)
    ) {
      return base
    }
    return `${base}/${name}`
  }
  return parent || name || ''
}

export function buildMetaKey ({ host = '', type = 'local', path = '' } = {}) {
  const t = type === 'remote' ? 'remote' : 'local'
  // 本地文件/文件夹固定 host=local，避免 SSH 标签的 remote host 污染绑定
  const h = t === 'remote'
    ? String(host || 'remote')
    : 'local'
  return `${h}::${t}::${normalizeMetaPath(path)}`
}

export function fileToMetaKey (file, tab = {}) {
  if (!file || file.isParent || file.isEmpty) return ''
  const type = file.type === 'remote' ? 'remote' : 'local'
  const path = resolveFileMetaPath(file)
  if (!path) return ''
  return buildMetaKey({
    host: type === 'remote' ? (tab.host || file.host || '') : 'local',
    type,
    path
  })
}

export function loadAllMeta () {
  const data = readJson(SFTP_FILE_META_LS_KEY, {})
  return data && typeof data === 'object' ? data : {}
}

export function saveAllMeta (map) {
  writeJson(SFTP_FILE_META_LS_KEY, map || {})
}

/** 兼容：本地项曾误存成 `${remoteHost}::local::path` */
function migrateLegacyLocalKey (all, key) {
  if (!key || all[key]) return all[key]
  const parts = String(key).split('::')
  if (parts.length < 3 || parts[1] !== 'local' || parts[0] !== 'local') {
    return null
  }
  const pathPart = parts.slice(2).join('::')
  const suffix = `::local::${pathPart}`
  const hit = Object.keys(all).find(k => k !== key && k.endsWith(suffix))
  if (!hit) return null
  all[key] = all[hit]
  delete all[hit]
  saveAllMeta(all)
  return all[key]
}

export function getFileMeta (key) {
  if (!key) return { ...DEFAULT_META() }
  const all = loadAllMeta()
  const hit = all[key] || migrateLegacyLocalKey(all, key)
  return { ...DEFAULT_META(), ...(hit || {}) }
}

export function setFileMeta (key, patch) {
  if (!key) return getFileMeta(key)
  const all = loadAllMeta()
  const prev = { ...DEFAULT_META(), ...(all[key] || {}) }
  const next = {
    ...prev,
    ...patch,
    fields: patch.fields !== undefined ? (patch.fields || {}) : prev.fields,
    tags: patch.tags !== undefined ? (patch.tags || []) : prev.tags,
    updatedAt: Date.now()
  }
  if (Object.prototype.hasOwnProperty.call(patch, 'color')) {
    next.color = normalizeColorInput(patch.color)
  } else if (next.color) {
    next.color = normalizeColorInput(next.color) || next.color
  }
  if (Object.prototype.hasOwnProperty.call(patch, 'sortWeight')) {
    if (patch.sortWeight == null || patch.sortWeight === '') {
      next.sortWeight = null
    } else {
      const n = Number(patch.sortWeight)
      next.sortWeight = Number.isFinite(n) ? n : null
    }
  }
  // drop empty records
  const empty = !next.icon && !next.color && !(next.tags || []).length &&
    !String(next.note || '').trim() && !next.pinned &&
    next.sortWeight == null &&
    !(next.fields && Object.keys(next.fields).length) &&
    !(next.accessCount > 0)
  if (empty) {
    delete all[key]
  } else {
    all[key] = next
  }
  saveAllMeta(all)
  return next
}

export function touchFileAccess (key) {
  if (!key) return
  const m = getFileMeta(key)
  return setFileMeta(key, {
    accessCount: (Number(m.accessCount) || 0) + 1,
    lastAccessAt: Date.now()
  })
}

export function heatLevel (meta, now = Date.now()) {
  const count = Number(meta?.accessCount) || 0
  const last = Number(meta?.lastAccessAt) || 0
  if (!count && !last) return 0
  const days = last ? (now - last) / 86400000 : 999
  // 0..4
  if (count >= 20 && days < 3) return 4
  if (count >= 10 && days < 7) return 3
  if (count >= 5 && days < 14) return 2
  if (count >= 1 && days < 30) return 1
  if (days > 60) return -1 // cold / gray
  return 0
}

export function detectLangIcon (name) {
  const n = String(name || '')
  for (const item of LANG_ICONS) {
    if (item.re.test(n)) return item
  }
  return null
}

export function isImageName (name) {
  return /\.(png|jpe?g|gif|webp|svg|ico|bmp)$/i.test(String(name || ''))
}

/** Built-in + user smart folder rules */
export function loadSmartFolders () {
  const list = readJson(SFTP_SMART_FOLDERS_LS_KEY, null)
  if (Array.isArray(list) && list.length) return list
  return defaultSmartFolders()
}

export function saveSmartFolders (list) {
  writeJson(SFTP_SMART_FOLDERS_LS_KEY, Array.isArray(list) ? list : [])
}

export function defaultSmartFolders () {
  return [
    {
      id: 'sf-conf',
      name: '所有配置文件',
      icon: '⚙️',
      rule: { extIn: ['.conf', '.ini', '.yml', '.yaml', '.toml', '.json', '.env'] }
    },
    {
      id: 'sf-week',
      name: '最近7天修改',
      icon: '🕒',
      rule: { mtimeWithinDays: 7 }
    },
    {
      id: 'sf-big',
      name: '大于 100MB',
      icon: '📦',
      rule: { minSize: 100 * 1024 * 1024 }
    },
    {
      id: 'sf-pinned',
      name: '已置顶',
      icon: '📌',
      rule: { pinned: true }
    },
    {
      id: 'sf-important',
      name: '标记重要',
      icon: '🔴',
      rule: { tagIn: ['important'] }
    }
  ]
}

/** 统一查询：文件名 + 备注 + 标签 + 自定义字段 + 颜色 + 图标 */
function metaSearchBlob (file, meta) {
  const tagLabels = (meta?.tags || []).map(id => {
    const t = STATUS_TAGS.find(x => x.id === id)
    return t ? `${t.id} ${t.label} ${t.emoji}` : id
  }).join(' ')
  const fields = meta?.fields || {}
  const fieldText = Object.entries(fields)
    .map(([k, v]) => `${k} ${v}`)
    .join(' ')
  return [
    file?.name || '',
    meta?.note || '',
    meta?.icon || '',
    normalizeColorInput(meta?.color) || meta?.color || '',
    meta?.sortWeight != null ? String(meta.sortWeight) : '',
    tagLabels,
    fieldText
  ].join('\n').toLowerCase()
}

/**
 * Filter files by smart rule + optional quick filter.
 * `getMeta` optional: (file) => meta
 * 多条件默认 AND；`q` 在名称与元数据中联合匹配。
 */
export function matchFileFilter (file, filter = {}, getMeta) {
  if (!file || file.isParent || file.isEmpty) return false
  const name = String(file.name || '')
  const meta = getMeta ? getMeta(file) : null

  const q = filter.q || filter.keyword || ''
  if (q) {
    const k = String(q).toLowerCase().trim()
    if (k && !metaSearchBlob(file, meta).includes(k)) return false
  }
  // 兼容旧分栏：name / note 仍可用（智能文件夹规则）
  if (filter.name) {
    const k = String(filter.name).toLowerCase()
    if (!name.toLowerCase().includes(k)) return false
  }
  if (filter.note) {
    const k = String(filter.note).toLowerCase()
    if (!(meta?.note || '').toLowerCase().includes(k)) return false
  }
  // 自定义字段：支持「关键字」或「key:值 / key=值」
  if (filter.field || filter.fields) {
    const raw = String(filter.field || filter.fields || '').trim()
    if (raw) {
      const fields = meta?.fields && typeof meta.fields === 'object' ? meta.fields : {}
      const entries = Object.entries(fields)
      if (!entries.length) return false
      const m = raw.match(/^([^:=]+)[:=]([\s\S]*)$/)
      if (m) {
        const wantKey = m[1].trim().toLowerCase()
        const wantVal = m[2].trim().toLowerCase()
        const ok = entries.some(([k, v]) => {
          const keyHit = String(k).toLowerCase().includes(wantKey)
          const valHit = String(v ?? '').toLowerCase().includes(wantVal)
          return keyHit && (wantVal === '' || valHit)
        })
        if (!ok) return false
      } else {
        const k = raw.toLowerCase()
        const ok = entries.some(([fk, fv]) =>
          String(fk).toLowerCase().includes(k) ||
          String(fv ?? '').toLowerCase().includes(k)
        )
        if (!ok) return false
      }
    }
  }
  if (filter.extIn?.length) {
    const ok = filter.extIn.some(ext => name.toLowerCase().endsWith(String(ext).toLowerCase()))
    if (!ok) return false
  }
  if (filter.tagIn?.length) {
    const tags = meta?.tags || []
    if (!filter.tagIn.every(t => tags.includes(t))) return false
  }
  if (filter.color) {
    const raw = String(filter.color).trim().toLowerCase().replace(/^#/, '')
    const want = normalizeColorInput(filter.color)
    const got = (normalizeColorInput(meta?.color) || String(meta?.color || '')).toLowerCase().replace(/^#/, '')
    if (!got) return false
    if (want) {
      if (got !== want.replace(/^#/, '')) return false
    } else if (raw && !got.includes(raw)) {
      return false
    }
  }
  if (filter.pinned) {
    if (!meta?.pinned) return false
  }
  if (filter.minSize != null) {
    if (!(Number(file.size) >= Number(filter.minSize))) return false
  }
  if (filter.maxSize != null) {
    if (!(Number(file.size) <= Number(filter.maxSize))) return false
  }
  if (filter.mtimeWithinDays != null) {
    const ms = Number(file.modifyTime || file.mtime || 0)
    if (!ms) return false
    const days = (Date.now() - ms) / 86400000
    if (days > Number(filter.mtimeWithinDays)) return false
  }
  if (filter.heatMin != null) {
    if (heatLevel(meta) < Number(filter.heatMin)) return false
  }
  if (filter.onlyDirs && !file.isDirectory) return false
  if (filter.onlyFiles && file.isDirectory) return false
  return true
}

export function filterFileList (files, filter, getMeta) {
  if (!filter || !Object.keys(filter).length) return files
  const hasRule = Object.keys(filter).some(k => {
    const v = filter[k]
    if (v == null || v === '' || v === false) return false
    if (Array.isArray(v) && !v.length) return false
    return true
  })
  if (!hasRule) return files
  return (files || []).filter(f => {
    if (f.isParent || f.isEmpty) return true
    return matchFileFilter(f, filter, getMeta)
  })
}

export function listPinnedMetas (host, type) {
  const all = loadAllMeta()
  const prefix = `${host || 'local'}::${type === 'remote' ? 'remote' : 'local'}::`
  return Object.entries(all)
    .filter(([k, v]) => k.startsWith(prefix) && v?.pinned)
    .map(([key, meta]) => ({
      key,
      path: key.slice(prefix.length),
      meta
    }))
    .sort((a, b) => (b.meta.updatedAt || 0) - (a.meta.updatedAt || 0))
}

export function batchPatchMeta (keys, patch) {
  const results = []
  for (const key of keys || []) {
    if (!key) continue
    if (patch.mergeTags?.length) {
      const cur = getFileMeta(key)
      const tags = Array.from(new Set([...(cur.tags || []), ...patch.mergeTags]))
      results.push(setFileMeta(key, { ...patch, tags, mergeTags: undefined }))
    } else if (patch.mergeFields) {
      const cur = getFileMeta(key)
      results.push(setFileMeta(key, {
        ...patch,
        fields: { ...(cur.fields || {}), ...patch.mergeFields },
        mergeFields: undefined
      }))
    } else {
      results.push(setFileMeta(key, patch))
    }
  }
  return results
}

/** Test helper: reset memory store */
export function __resetMetaStoreForTest () {
  memoryStore = { meta: {}, smartFolders: [] }
}
