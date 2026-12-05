/**
 * SFTP 视觉资产：快捷色板、SVG 图标包、默认/指定映射。
 * 一律经 safe-local-storage → Electron localKv（DB），禁止裸 localStorage。
 *
 * 图标解析优先级：
 * 路径指定 > 文件名规则 > 后缀指定 > 默认(ext/folder/file) > 本地系统图标(.exe 等) > 内置
 */

import {
  getItemJSON,
  setItemJSON,
  removeItem
} from '../../common/safe-local-storage'

export const SFTP_COLOR_SWATCHES_KEY = 'sftp-color-swatches-v1'
export const SFTP_ICON_ASSETS_KEY = 'sftp-icon-assets-v1'
export const SFTP_VISUAL_EXPORT_VERSION = 1

export const DEFAULT_COLOR_SWATCHES = [
  '#ff4d4f', '#fa8c16', '#faad14', '#52c41a',
  '#1677ff', '#722ed1', '#eb2f96', '#13c2c2',
  '#000000', '#8c8c8c', '#ffffff'
]

const EMPTY_ICON_ASSETS = () => ({
  packs: [],
  /** 覆盖内置 rounded SVG：{ 'default_folder.svg': dataUrl } */
  builtinOverrides: {},
  defaultFolder: null,
  defaultFile: null,
  defaultExt: {},
  extPin: {},
  pathPin: {},
  /**
   * 文件名规则（高于后缀）：
   * [{ id, pattern, match: 'exact'|'contains'|'glob', iconRef, enabled }]
   * iconRef 可为 SVG 引用，或 { kind: 'system' } 使用本机文件图标
   */
  nameRules: []
})

/** 引用：跟随本机/系统文件图标（本地 .exe 等） */
export const SYSTEM_ICON_REF = { kind: 'system' }

/** 无自定义规则时，本地这些后缀默认走系统图标 */
export const LOCAL_SYSTEM_ICON_EXTS = new Set([
  '.exe', '.lnk', '.msi', '.dll', '.app', '.dmg', '.pkg'
])

/** 内置 rounded 图标（可展示 / 替换 / 映射） */
export const BUILTIN_ROUNDED_ICONS = [
  { name: 'default_folder.svg', label: '文件夹', group: 'default' },
  { name: 'default_folder_opened.svg', label: '文件夹开', group: 'default' },
  { name: 'default_file.svg', label: '默认文件', group: 'default' },
  { name: 'default_root_folder.svg', label: '根目录', group: 'default' },
  { name: 'default_root_folder_opened.svg', label: '根目录开', group: 'default' },
  { name: 'file_type_log.svg', label: 'log', group: 'type', ext: '.log' },
  { name: 'file_type_ini.svg', label: 'ini', group: 'type', ext: '.ini' },
  { name: 'file_type_js.svg', label: 'js', group: 'type', ext: '.js' },
  { name: 'file_type_json.svg', label: 'json', group: 'type', ext: '.json' },
  { name: 'file_type_typescript.svg', label: 'ts', group: 'type', ext: '.ts' },
  { name: 'file_type_python.svg', label: 'py', group: 'type', ext: '.py' },
  { name: 'file_type_go.svg', label: 'go', group: 'type', ext: '.go' },
  { name: 'file_type_rust.svg', label: 'rs', group: 'type', ext: '.rs' },
  { name: 'file_type_java.svg', label: 'java', group: 'type', ext: '.java' },
  { name: 'file_type_markdown.svg', label: 'md', group: 'type', ext: '.md' },
  { name: 'file_type_html.svg', label: 'html', group: 'type', ext: '.html' },
  { name: 'file_type_css.svg', label: 'css', group: 'type', ext: '.css' },
  { name: 'file_type_yaml.svg', label: 'yaml', group: 'type', ext: '.yaml', alsoExt: ['.yml'] },
  { name: 'file_type_toml.svg', label: 'toml', group: 'type', ext: '.toml' },
  { name: 'file_type_xml.svg', label: 'xml', group: 'type', ext: '.xml' },
  { name: 'file_type_shell.svg', label: 'sh', group: 'type', ext: '.sh' },
  { name: 'file_type_powershell.svg', label: 'ps1', group: 'type', ext: '.ps1' },
  { name: 'file_type_sql.svg', label: 'sql', group: 'type', ext: '.sql' },
  { name: 'file_type_excel.svg', label: 'excel', group: 'type', ext: '.xlsx' },
  { name: 'file_type_pdf.svg', label: 'pdf', group: 'type', ext: '.pdf' },
  { name: 'file_type_zip.svg', label: 'zip', group: 'type', ext: '.zip' },
  { name: 'file_type_svg.svg', label: 'svg', group: 'type', ext: '.svg' },
  { name: 'file_type_docker.svg', label: 'docker', group: 'type' },
  { name: 'file_type_git.svg', label: 'git', group: 'type' },
  { name: 'file_type_c.svg', label: 'c', group: 'type', ext: '.c' },
  { name: 'file_type_cpp.svg', label: 'cpp', group: 'type', ext: '.cpp' },
  { name: 'file_type_csharp.svg', label: 'cs', group: 'type', ext: '.cs' },
  { name: 'file_type_php.svg', label: 'php', group: 'type', ext: '.php' },
  { name: 'file_type_ruby.svg', label: 'rb', group: 'type', ext: '.rb' },
  { name: 'file_type_kotlin.svg', label: 'kt', group: 'type', ext: '.kt' },
  { name: 'file_type_swift.svg', label: 'swift', group: 'type', ext: '.swift' },
  { name: 'file_type_cmake.svg', label: 'cmake', group: 'type' },
  { name: 'file_type_package.svg', label: 'pkg', group: 'type' },
  { name: 'file_type_license.svg', label: 'license', group: 'type' }
]

export function builtinIconSrc (name) {
  const a = loadIconAssets()
  const override = a.builtinOverrides?.[name]
  if (override) return override
  const base = (typeof window !== 'undefined' && window.pre?.roundedIconPath) || '/rounded-icons/'
  return base + name
}

export function makeBuiltinRef (name) {
  return { kind: 'builtin', name }
}

export function makeSystemRef () {
  return { ...SYSTEM_ICON_REF }
}

let memoryColors = null
let memoryIcons = null
let bumpListeners = new Set()

function canPersist () {
  try {
    return typeof window !== 'undefined' && !!window
  } catch (e) {
    return false
  }
}

function uid (prefix = 'id') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
}

export function subscribeVisualAssets (fn) {
  if (typeof fn !== 'function') return () => {}
  bumpListeners.add(fn)
  return () => bumpListeners.delete(fn)
}

function bump () {
  bumpListeners.forEach(fn => {
    try { fn() } catch (e) {}
  })
}

// ─── Color swatches ──────────────────────────────────────────────────────────

export function loadColorSwatches () {
  if (!canPersist()) {
    return memoryColors || [...DEFAULT_COLOR_SWATCHES]
  }
  const raw = getItemJSON(SFTP_COLOR_SWATCHES_KEY, null)
  if (!Array.isArray(raw) || !raw.length) {
    return [...DEFAULT_COLOR_SWATCHES]
  }
  return raw.filter(c => typeof c === 'string' && c.trim()).map(c => c.trim())
}

export function saveColorSwatches (list) {
  const next = (Array.isArray(list) ? list : [])
    .filter(c => typeof c === 'string' && /^#?[0-9a-fA-F]{3,8}$/.test(c.trim()))
    .map(c => (c.startsWith('#') ? c : '#' + c).toLowerCase())
  if (!canPersist()) {
    memoryColors = next.length ? next : [...DEFAULT_COLOR_SWATCHES]
    bump()
    return memoryColors
  }
  setItemJSON(SFTP_COLOR_SWATCHES_KEY, next.length ? next : [...DEFAULT_COLOR_SWATCHES])
  bump()
  return loadColorSwatches()
}

export function resetColorSwatches () {
  if (!canPersist()) {
    memoryColors = [...DEFAULT_COLOR_SWATCHES]
    bump()
    return memoryColors
  }
  removeItem(SFTP_COLOR_SWATCHES_KEY)
  bump()
  return [...DEFAULT_COLOR_SWATCHES]
}

// ─── Icon assets ─────────────────────────────────────────────────────────────

export function loadIconAssets () {
  if (!canPersist()) {
    return memoryIcons || EMPTY_ICON_ASSETS()
  }
  const raw = getItemJSON(SFTP_ICON_ASSETS_KEY, null)
  if (!raw || typeof raw !== 'object') return EMPTY_ICON_ASSETS()
  return {
    packs: Array.isArray(raw.packs) ? raw.packs : [],
    builtinOverrides: raw.builtinOverrides && typeof raw.builtinOverrides === 'object'
      ? raw.builtinOverrides
      : {},
    defaultFolder: raw.defaultFolder || null,
    defaultFile: raw.defaultFile || null,
    defaultExt: raw.defaultExt && typeof raw.defaultExt === 'object' ? raw.defaultExt : {},
    extPin: raw.extPin && typeof raw.extPin === 'object' ? raw.extPin : {},
    pathPin: raw.pathPin && typeof raw.pathPin === 'object' ? raw.pathPin : {},
    nameRules: normalizeNameRules(raw.nameRules)
  }
}

export function saveIconAssets (assets) {
  const next = {
    packs: Array.isArray(assets?.packs) ? assets.packs : [],
    builtinOverrides: assets?.builtinOverrides || {},
    defaultFolder: assets?.defaultFolder || null,
    defaultFile: assets?.defaultFile || null,
    defaultExt: assets?.defaultExt || {},
    extPin: assets?.extPin || {},
    pathPin: assets?.pathPin || {},
    nameRules: normalizeNameRules(assets?.nameRules)
  }
  if (!canPersist()) {
    memoryIcons = next
    bump()
    return next
  }
  setItemJSON(SFTP_ICON_ASSETS_KEY, next)
  bump()
  return next
}

export function normalizeExtKey (ext) {
  let e = String(ext || '').trim().toLowerCase()
  if (!e) return ''
  if (!e.startsWith('.')) e = '.' + e
  return e
}

function normalizeNameRules (list) {
  if (!Array.isArray(list)) return []
  return list
    .filter(r => r && typeof r === 'object' && String(r.pattern || '').trim())
    .map(r => ({
      id: r.id || uid('nr'),
      pattern: String(r.pattern || '').trim(),
      match: ['exact', 'contains', 'glob'].includes(r.match) ? r.match : 'exact',
      iconRef: r.iconRef || null,
      enabled: r.enabled !== false
    }))
}

/** 文件名是否命中规则（忽略大小写） */
export function matchNameRule (fileName, rule) {
  if (!rule || !fileName) return false
  const name = String(fileName)
  const pat = String(rule.pattern || '').trim()
  if (!pat) return false
  const n = name.toLowerCase()
  const p = pat.toLowerCase()
  const mode = rule.match || 'exact'
  if (mode === 'contains') return n.includes(p)
  if (mode === 'glob') {
    const esc = p.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')
    try {
      return new RegExp('^' + esc + '$', 'i').test(name)
    } catch (e) {
      return false
    }
  }
  return n === p
}

/** @returns {{ kind, dataUrl, name?, ... } | null } */
export function findIconByRef (assets, ref) {
  if (!ref) return null
  const a = assets || loadIconAssets()
  if (ref.kind === 'system') {
    return { kind: 'system', label: '系统图标' }
  }
  if (ref.kind === 'data' && ref.dataUrl) return ref
  if (ref.kind === 'builtin' && ref.name) {
    return {
      kind: 'builtin',
      name: ref.name,
      dataUrl: builtinIconSrc(ref.name),
      overridden: !!(a.builtinOverrides && a.builtinOverrides[ref.name])
    }
  }
  if (ref.kind === 'custom' && ref.packId && ref.iconId) {
    const pack = (a.packs || []).find(p => p.id === ref.packId)
    const icon = pack?.icons?.find(i => i.id === ref.iconId)
    if (icon?.dataUrl) {
      return { kind: 'data', dataUrl: icon.dataUrl, name: icon.name, packId: pack.id, iconId: icon.id }
    }
  }
  return null
}

function decisionFromRef (assets, ref) {
  if (!ref) return null
  if (ref.kind === 'system') return { mode: 'system' }
  const hit = findIconByRef(assets, ref)
  if (hit?.dataUrl) return { mode: 'url', src: hit.dataUrl }
  return null
}

function isLocalFile (file) {
  if (!file) return false
  if (file.type === 'remote') return false
  if (file.type === 'local') return true
  const p = String(file.fullPath || file.path || '')
  return /^[a-zA-Z]:[\\/]/.test(p) || p.startsWith('\\\\') || (p.startsWith('/') && !p.startsWith('//'))
}

export function setBuiltinOverride (name, dataUrl) {
  const a = loadIconAssets()
  if (!name) return a
  if (!dataUrl) {
    delete a.builtinOverrides[name]
  } else {
    a.builtinOverrides = { ...(a.builtinOverrides || {}), [name]: dataUrl }
  }
  return saveIconAssets(a)
}

export function getFileExtName (name = '') {
  const n = String(name || '')
  const i = n.lastIndexOf('.')
  if (i <= 0) return ''
  return n.slice(i).toLowerCase()
}

/**
 * 解析图标决策。
 * @returns {{ mode: 'url', src: string } | { mode: 'system' } | null}
 */
export function resolveIconDecision ({ file, metaKey = '', assets } = {}) {
  if (!file) return null
  const a = assets || loadIconAssets()
  const pathKey = metaKey || ''

  if (pathKey && a.pathPin?.[pathKey]) {
    const d = decisionFromRef(a, a.pathPin[pathKey])
    if (d) return d
  }

  if (file.isDirectory) {
    return decisionFromRef(a, a.defaultFolder)
  }

  const rules = a.nameRules || []
  for (const rule of rules) {
    if (!rule.enabled) continue
    if (!matchNameRule(file.name, rule)) continue
    const d = decisionFromRef(a, rule.iconRef)
    if (d) return d
  }

  const ext = getFileExtName(file.name)
  if (ext && a.extPin?.[ext]) {
    const d = decisionFromRef(a, a.extPin[ext])
    if (d) return d
  }
  if (ext && a.defaultExt?.[ext]) {
    const d = decisionFromRef(a, a.defaultExt[ext])
    if (d) return d
  }
  if (a.defaultFile) {
    const d = decisionFromRef(a, a.defaultFile)
    if (d) return d
  }

  // 本地可执行/快捷方式：默认跟随系统图标（可被上面规则覆盖）
  if (isLocalFile(file) && ext && LOCAL_SYSTEM_ICON_EXTS.has(ext)) {
    return { mode: 'system' }
  }
  return null
}

/**
 * 解析应显示的自定义 SVG dataUrl；无则 null（走内置）。
 * 不含 system 模式（请用 resolveIconDecision）。
 */
export function resolveCustomIconSrc (opts = {}) {
  const d = resolveIconDecision(opts)
  return d?.mode === 'url' ? d.src : null
}

// ─── Pack CRUD ───────────────────────────────────────────────────────────────

export function createIconPack (name = '未命名图标包') {
  const a = loadIconAssets()
  const pack = { id: uid('pack'), name: String(name || '未命名图标包'), createdAt: Date.now(), icons: [] }
  a.packs = [...(a.packs || []), pack]
  saveIconAssets(a)
  return pack
}

export function deleteIconPack (packId) {
  const a = loadIconAssets()
  a.packs = (a.packs || []).filter(p => p.id !== packId)
  const scrub = (ref) => {
    if (ref?.kind === 'custom' && ref.packId === packId) return null
    return ref
  }
  a.defaultFolder = scrub(a.defaultFolder)
  a.defaultFile = scrub(a.defaultFile)
  for (const k of Object.keys(a.defaultExt || {})) {
    a.defaultExt[k] = scrub(a.defaultExt[k])
    if (!a.defaultExt[k]) delete a.defaultExt[k]
  }
  for (const k of Object.keys(a.extPin || {})) {
    a.extPin[k] = scrub(a.extPin[k])
    if (!a.extPin[k]) delete a.extPin[k]
  }
  for (const k of Object.keys(a.pathPin || {})) {
    a.pathPin[k] = scrub(a.pathPin[k])
    if (!a.pathPin[k]) delete a.pathPin[k]
  }
  a.nameRules = (a.nameRules || []).map(r => ({
    ...r,
    iconRef: scrub(r.iconRef)
  })).filter(r => r.iconRef)
  saveIconAssets(a)
  return a
}

export function renameIconPack (packId, name) {
  const a = loadIconAssets()
  const pack = (a.packs || []).find(p => p.id === packId)
  if (!pack) return null
  pack.name = String(name || pack.name)
  saveIconAssets(a)
  return pack
}

export function addIconsToPack (packId, files = []) {
  const a = loadIconAssets()
  const pack = (a.packs || []).find(p => p.id === packId)
  if (!pack) return null
  const added = []
  for (const f of files) {
    if (!f?.dataUrl) continue
    const icon = {
      id: uid('ico'),
      name: String(f.name || 'icon.svg').replace(/\.svg$/i, ''),
      dataUrl: f.dataUrl
    }
    pack.icons.push(icon)
    added.push(icon)
  }
  saveIconAssets(a)
  return added
}

export function removeIconFromPack (packId, iconId) {
  const a = loadIconAssets()
  const pack = (a.packs || []).find(p => p.id === packId)
  if (!pack) return null
  pack.icons = (pack.icons || []).filter(i => i.id !== iconId)
  const scrub = (ref) => {
    if (ref?.kind === 'custom' && ref.packId === packId && ref.iconId === iconId) return null
    return ref
  }
  a.defaultFolder = scrub(a.defaultFolder)
  a.defaultFile = scrub(a.defaultFile)
  for (const k of Object.keys(a.defaultExt || {})) {
    a.defaultExt[k] = scrub(a.defaultExt[k])
    if (!a.defaultExt[k]) delete a.defaultExt[k]
  }
  for (const k of Object.keys(a.extPin || {})) {
    a.extPin[k] = scrub(a.extPin[k])
    if (!a.extPin[k]) delete a.extPin[k]
  }
  for (const k of Object.keys(a.pathPin || {})) {
    a.pathPin[k] = scrub(a.pathPin[k])
    if (!a.pathPin[k]) delete a.pathPin[k]
  }
  a.nameRules = (a.nameRules || []).map(r => ({
    ...r,
    iconRef: scrub(r.iconRef)
  })).filter(r => r.iconRef)
  saveIconAssets(a)
  return a
}

export function makeCustomRef (packId, iconId) {
  return { kind: 'custom', packId, iconId }
}

/** 新增/更新文件名规则；传 id 则更新 */
export function upsertNameRule ({ id, pattern, match = 'exact', iconRef, enabled = true } = {}) {
  const a = loadIconAssets()
  const pat = String(pattern || '').trim()
  if (!pat || !iconRef) return a
  const rule = {
    id: id || uid('nr'),
    pattern: pat,
    match: ['exact', 'contains', 'glob'].includes(match) ? match : 'exact',
    iconRef,
    enabled: enabled !== false
  }
  const list = [...(a.nameRules || [])]
  const idx = list.findIndex(r => r.id === rule.id)
  if (idx >= 0) list[idx] = rule
  else list.push(rule)
  a.nameRules = list
  return saveIconAssets(a)
}

export function removeNameRule (id) {
  const a = loadIconAssets()
  a.nameRules = (a.nameRules || []).filter(r => r.id !== id)
  return saveIconAssets(a)
}

export function moveNameRule (id, dir) {
  const a = loadIconAssets()
  const list = [...(a.nameRules || [])]
  const i = list.findIndex(r => r.id === id)
  if (i < 0) return a
  const j = dir < 0 ? i - 1 : i + 1
  if (j < 0 || j >= list.length) return a
  ;[list[i], list[j]] = [list[j], list[i]]
  a.nameRules = list
  return saveIconAssets(a)
}

export function setDefaultFolderIcon (ref) {
  const a = loadIconAssets()
  a.defaultFolder = ref || null
  return saveIconAssets(a)
}

export function setDefaultFileIcon (ref) {
  const a = loadIconAssets()
  a.defaultFile = ref || null
  return saveIconAssets(a)
}

export function setDefaultExtIcon (ext, ref) {
  const a = loadIconAssets()
  const e = normalizeExtKey(ext)
  if (!e) return a
  if (!ref) delete a.defaultExt[e]
  else a.defaultExt[e] = ref
  return saveIconAssets(a)
}

/** 后缀指定（置顶）：所有 .log → 某 SVG */
export function setExtPinIcon (ext, ref) {
  const a = loadIconAssets()
  const e = normalizeExtKey(ext)
  if (!e) return a
  if (!ref) delete a.extPin[e]
  else a.extPin[e] = ref
  return saveIconAssets(a)
}

/** 路径指定：某个文件夹/文件 → 某 SVG */
export function setPathPinIcon (metaKey, ref) {
  const a = loadIconAssets()
  if (!metaKey) return a
  if (!ref) delete a.pathPin[metaKey]
  else a.pathPin[metaKey] = ref
  return saveIconAssets(a)
}

// ─── File helpers (import SVG from browser File) ─────────────────────────────

export function readSvgFileAsDataUrl (file) {
  return new Promise((resolve, reject) => {
    if (!file) return reject(new Error('no file'))
    const name = String(file.name || '').toLowerCase()
    if (!name.endsWith('.svg') && file.type !== 'image/svg+xml') {
      return reject(new Error('仅支持 SVG'))
    }
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(reader.error || new Error('read fail'))
    reader.readAsDataURL(file)
  })
}

export async function importSvgFilesToPack (packId, fileList) {
  const files = Array.from(fileList || [])
  const payloads = []
  for (const f of files) {
    try {
      const dataUrl = await readSvgFileAsDataUrl(f)
      payloads.push({ name: f.name, dataUrl })
    } catch (e) {
      // skip invalid
    }
  }
  return addIconsToPack(packId, payloads)
}

/** 成套导入：选多个 SVG → 自动建包或追加到指定包 */
export async function importSvgPackFromFiles (packName, fileList) {
  const pack = createIconPack(packName || `图标包 ${new Date().toLocaleString()}`)
  await importSvgFilesToPack(pack.id, fileList)
  return loadIconAssets().packs.find(p => p.id === pack.id)
}

// ─── Export / Import ─────────────────────────────────────────────────────────

export function exportVisualConfig () {
  return {
    version: SFTP_VISUAL_EXPORT_VERSION,
    exportedAt: Date.now(),
    colorSwatches: loadColorSwatches(),
    iconAssets: loadIconAssets()
  }
}

export function importVisualConfig (payload, { merge = true } = {}) {
  if (!payload || typeof payload !== 'object') {
    throw new Error('无效配置')
  }
  if (Array.isArray(payload.colorSwatches)) {
    saveColorSwatches(payload.colorSwatches)
  }
  if (payload.iconAssets && typeof payload.iconAssets === 'object') {
    if (!merge) {
      saveIconAssets(payload.iconAssets)
    } else {
      const cur = loadIconAssets()
      const incoming = payload.iconAssets
      const packMap = new Map((cur.packs || []).map(p => [p.id, p]))
      for (const p of (incoming.packs || [])) {
        if (!packMap.has(p.id)) packMap.set(p.id, p)
        else {
          const old = packMap.get(p.id)
          const iconMap = new Map((old.icons || []).map(i => [i.id, i]))
          for (const ic of (p.icons || [])) iconMap.set(ic.id, ic)
          packMap.set(p.id, { ...old, ...p, icons: [...iconMap.values()] })
        }
      }
      const nameMap = new Map((cur.nameRules || []).map(r => [r.id, r]))
      for (const r of normalizeNameRules(incoming.nameRules)) {
        nameMap.set(r.id, r)
      }
      saveIconAssets({
        packs: [...packMap.values()],
        builtinOverrides: { ...(cur.builtinOverrides || {}), ...(incoming.builtinOverrides || {}) },
        defaultFolder: incoming.defaultFolder ?? cur.defaultFolder,
        defaultFile: incoming.defaultFile ?? cur.defaultFile,
        defaultExt: { ...cur.defaultExt, ...(incoming.defaultExt || {}) },
        extPin: { ...cur.extPin, ...(incoming.extPin || {}) },
        pathPin: { ...cur.pathPin, ...(incoming.pathPin || {}) },
        nameRules: [...nameMap.values()]
      })
    }
  }
  bump()
  return exportVisualConfig()
}

/** 单测用 */
export function __resetVisualAssetsForTest () {
  memoryColors = null
  memoryIcons = null
}
