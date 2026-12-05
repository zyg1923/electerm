/**
 * 运维工具 · 数据资产
 * - 整库备份/分享（拷贝 .db 给别人）
 * - SFTP 图标包 / 默认 SVG / 映射 / 快捷色（存 DB）
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Alert,
  Button,
  Input,
  Popconfirm,
  Select,
  Space,
  Tabs,
  Tooltip,
  Typography,
  message
} from 'antd'
import {
  DatabaseOutlined,
  ExportOutlined,
  FolderOpenOutlined,
  ImportOutlined,
  ReloadOutlined,
  SettingOutlined
} from '@ant-design/icons'
import { chooseSaveDirectory } from '../../common/choose-save-folder'
import {
  BUILTIN_ROUNDED_ICONS,
  loadColorSwatches,
  saveColorSwatches,
  resetColorSwatches,
  loadIconAssets,
  createIconPack,
  deleteIconPack,
  renameIconPack,
  removeIconFromPack,
  importSvgFilesToPack,
  importSvgPackFromFiles,
  makeCustomRef,
  makeBuiltinRef,
  makeSystemRef,
  builtinIconSrc,
  setBuiltinOverride,
  setDefaultFolderIcon,
  setDefaultFileIcon,
  setDefaultExtIcon,
  setExtPinIcon,
  upsertNameRule,
  removeNameRule,
  moveNameRule,
  findIconByRef,
  normalizeExtKey,
  readSvgFileAsDataUrl,
  subscribeVisualAssets
} from '../sftp/sftp-visual-assets'
import { writeOpsField } from './ops-form-state'
import './ops-data-assets.styl'

const { Text } = Typography

function loadPaths () {
  try {
    return window.pre.runSync('getDbPaths') || {}
  } catch (e) {
    return {}
  }
}

function openOpsDataAssets () {
  writeOpsField('tools.tab', 'assets')
  writeOpsField('opsCenterTab', 'tools')
  window.store?.openOpsCenter?.('tools')
}

export { openOpsDataAssets }

function DbShareCard () {
  const [paths, setPaths] = useState(() => loadPaths())
  const [busy, setBusy] = useState(false)
  const [lastExport, setLastExport] = useState('')

  function refresh () {
    setPaths(loadPaths())
  }

  useEffect(() => { refresh() }, [])

  const mainPath = paths.mainDbPath || paths.configuredMainDbPath || ''
  const dataPath = paths.dataDbPath || paths.configuredDataDbPath || ''
  const folder = paths.dbFolder || ''

  async function exportBackup () {
    try {
      setBusy(true)
      const dir = await chooseSaveDirectory({
        title: '选择导出目录（将生成 electerm-db-时间戳 文件夹）'
      })
      if (!dir) return
      const r = window.pre.runSync('exportDbBackup', dir)
      if (!r?.ok) {
        message.error('导出失败')
        return
      }
      setLastExport(r.folder)
      message.success(`已导出 ${r.files?.length || 0} 个文件`)
      window.pre.showItemInFolder?.(r.folder)
    } catch (e) {
      message.error(e?.message || String(e))
    } finally {
      setBusy(false)
    }
  }

  async function useBackupFolder () {
    try {
      const dir = await chooseSaveDirectory({
        title: '选择别人给你的备份文件夹'
      })
      if (!dir) return
      const list = await window.fs.readdirWithStats?.(dir).catch(() => [])
      const names = (list || []).map(x => x.name || x)
      const mainName = names.find(n => /electerm\.db$/i.test(n)) ||
        names.find(n => /\.db$/i.test(n) && !/data/i.test(n))
      const dataName = names.find(n => /electerm_data\.db$/i.test(n)) ||
        names.find(n => /_data\.db$/i.test(n))
      if (!mainName && !dataName) {
        message.warning('该文件夹里没找到 electerm.db / electerm_data.db')
        return
      }
      const sep = window.pre?.sep || '\\'
      window.pre.runSync('setDbPaths', {
        mainDbPath: mainName ? `${dir}${sep}${mainName}` : '',
        dataDbPath: dataName ? `${dir}${sep}${dataName}` : ''
      })
      message.success('已指向该备份，正在重启以加载…')
      setTimeout(() => window.store?.restart?.(), 500)
    } catch (e) {
      message.error(e?.message || String(e))
    }
  }

  async function pickDbFile (which) {
    try {
      const res = await window.api.openDialog({
        title: which === 'main' ? '选择主库 electerm.db' : '选择配置库 electerm_data.db',
        properties: ['openFile'],
        filters: [
          { name: 'SQLite', extensions: ['db'] },
          { name: 'All', extensions: ['*'] }
        ]
      })
      const file = Array.isArray(res) ? res[0] : null
      if (!file) return
      const cur = loadPaths()
      window.pre.runSync('setDbPaths', {
        mainDbPath: which === 'main' ? file : (cur.configuredMainDbPath || cur.mainDbPath || ''),
        dataDbPath: which === 'data' ? file : (cur.configuredDataDbPath || cur.dataDbPath || '')
      })
      message.success('已保存路径，重启后生效')
      refresh()
    } catch (e) {
      message.error(e?.message || String(e))
    }
  }

  return (
    <section className='ops-assets-block'>
      <header className='ops-assets-block-head'>
        <DatabaseOutlined />
        <div>
          <h3>数据库分享</h3>
          <p>导出整库文件夹发给别人；对方选文件夹加载后重启</p>
        </div>
      </header>

      <div className='ops-assets-path-list'>
        <div className='ops-assets-path-row'>
          <span className='ops-assets-path-k'>主库</span>
          <Text className='ops-assets-path-v' copyable={!!mainPath} ellipsis={{ tooltip: mainPath }}>
            {mainPath || '（未找到）'}
          </Text>
          <Button size='small' type='text' icon={<FolderOpenOutlined />} onClick={() => pickDbFile('main')}>更换</Button>
        </div>
        <div className='ops-assets-path-row'>
          <span className='ops-assets-path-k'>配置库</span>
          <Text className='ops-assets-path-v' copyable={!!dataPath} ellipsis={{ tooltip: dataPath }}>
            {dataPath || '（未找到）'}
          </Text>
          <Button size='small' type='text' icon={<FolderOpenOutlined />} onClick={() => pickDbFile('data')}>更换</Button>
        </div>
        <div className='ops-assets-path-row'>
          <span className='ops-assets-path-k'>目录</span>
          <Text className='ops-assets-path-v' ellipsis={{ tooltip: folder }}>{folder || '—'}</Text>
          <Button
            size='small'
            type='text'
            disabled={!folder}
            onClick={() => folder && window.pre.showItemInFolder?.(folder)}
          >
            打开
          </Button>
        </div>
      </div>

      <div className='ops-assets-actions'>
        <Button type='primary' icon={<ExportOutlined />} loading={busy} onClick={exportBackup}>
          导出整库备份
        </Button>
        <Button icon={<ImportOutlined />} onClick={useBackupFolder}>使用此备份</Button>
        <Button icon={<ReloadOutlined />} onClick={refresh}>刷新</Button>
        <Button
          icon={<SettingOutlined />}
          onClick={() => {
            try {
              window.store.settingTab = 'setting'
              window.store.setSettingItem?.({ id: 'setting-migrate', title: '数据库路径' })
            } catch (e) {}
            window.store?.openSettingModal?.()
          }}
        >
          数据库路径
        </Button>
      </div>
      {lastExport
        ? <p className='ops-assets-hint'>最近导出：{lastExport}</p>
        : null}
    </section>
  )
}

function IconRefPreview ({ assets, refObj, size = 28 }) {
  const hit = findIconByRef(assets, refObj)
  if (hit?.kind === 'system') {
    return <span className='ops-assets-sys-ico' title='系统图标' style={{ width: size, height: size }}>SYS</span>
  }
  if (!hit?.dataUrl) return <span className='ops-assets-empty-ico'>—</span>
  return <img src={hit.dataUrl} width={size} height={size} alt='' />
}

function parseHexColor (input) {
  let s = String(input || '').trim()
  if (!s) return null
  if (!s.startsWith('#')) s = '#' + s
  let h = s.slice(1)
  if (/^[0-9a-fA-F]{3}$/.test(h)) h = h.split('').map(c => c + c).join('')
  if (!/^[0-9a-fA-F]{6}$/.test(h)) return null
  const n = parseInt(h, 16)
  return {
    hex: '#' + h.toLowerCase(),
    r: (n >> 16) & 255,
    g: (n >> 8) & 255,
    b: n & 255
  }
}

function parseExtList (raw) {
  const arr = Array.isArray(raw) ? raw : String(raw || '').split(/[,，\s]+/)
  const out = []
  const seen = new Set()
  for (const item of arr) {
    const e = normalizeExtKey(item)
    if (!e || seen.has(e)) continue
    seen.add(e)
    out.push(e)
  }
  return out
}

function isSameRef (a, b) {
  if (!a || !b) return false
  if (a.kind === 'system' && b.kind === 'system') return true
  if (a.kind === 'builtin' && b.kind === 'builtin') return a.name === b.name
  if (a.kind === 'custom' && b.kind === 'custom') {
    return a.packId === b.packId && a.iconId === b.iconId
  }
  return false
}

function VisualAssetsCards () {
  const [assets, setAssets] = useState(() => loadIconAssets())
  const [swatches, setSwatches] = useState(() => loadColorSwatches())
  const [activePack, setActivePack] = useState(assets.packs[0]?.id || '')
  const [pickedRef, setPickedRef] = useState(null)
  const [mainTab, setMainTab] = useState('icons')
  const [packName, setPackName] = useState('')
  const [extDefaultList, setExtDefaultList] = useState(['.txt', '.log'])
  const [extPinList, setExtPinList] = useState(['.log'])
  const [namePattern, setNamePattern] = useState('docker-compose.yml')
  const [nameMatch, setNameMatch] = useState('exact')
  const [draftColor, setDraftColor] = useState('#1677ff')
  const [draftRgb, setDraftRgb] = useState({ r: 22, g: 119, b: 255 })
  const [iconTab, setIconTab] = useState('builtin')
  const fileRef = useRef(null)
  const packFileRef = useRef(null)
  const replaceRef = useRef(null)
  const [replaceTarget, setReplaceTarget] = useState('')

  useEffect(() => subscribeVisualAssets(() => {
    const a = loadIconAssets()
    setAssets(a)
    setSwatches(loadColorSwatches())
    if (activePack && !a.packs.some(p => p.id === activePack)) {
      setActivePack(a.packs[0]?.id || '')
    }
  }), [activePack])

  const pack = useMemo(
    () => (assets.packs || []).find(p => p.id === activePack),
    [assets, activePack]
  )

  function refresh () {
    setAssets(loadIconAssets())
    setSwatches(loadColorSwatches())
  }

  function needRef () {
    if (!pickedRef) {
      message.warning('请先在「图标」里点选一个图标，或点「系统图标」')
      return false
    }
    return true
  }

  function applyDraftColor (hexOrParsed) {
    const p = typeof hexOrParsed === 'string' ? parseHexColor(hexOrParsed) : hexOrParsed
    if (!p) return
    setDraftColor(p.hex)
    setDraftRgb({ r: p.r, g: p.g, b: p.b })
  }

  function pickRef (ref, { goMap = true } = {}) {
    setPickedRef(ref)
    if (goMap) setMainTab('map')
    message.success(ref?.kind === 'system' ? '已选用系统图标，去映射里绑定规则' : '已选用，去映射里绑定规则')
  }

  async function onReplaceBuiltin (e) {
    const file = e.target.files?.[0]
    const name = replaceTarget
    e.target.value = ''
    setReplaceTarget('')
    if (!file || !name) return
    try {
      const dataUrl = await readSvgFileAsDataUrl(file)
      setBuiltinOverride(name, dataUrl)
      refresh()
      message.success(`已替换 ${name}`)
    } catch (err) {
      message.error(err?.message || '替换失败')
    }
  }

  const builtinDefaults = BUILTIN_ROUNDED_ICONS.filter(i => i.group === 'default')
  const builtinTypes = BUILTIN_ROUNDED_ICONS.filter(i => i.group === 'type')

  return (
    <section className='ops-assets-block ops-assets-visual'>
      <header className='ops-assets-block-head'>
        <SettingOutlined />
        <div>
          <h3>SFTP 视觉配置</h3>
          <p>① 选图标 → ② 绑规则（文件名 / 后缀 / 默认）→ 写入数据库。本地 .exe 默认跟系统图标。</p>
        </div>
      </header>

      <div className='ops-assets-flow'>
        <span className={pickedRef ? 'is-done' : 'is-on'}>1 选图标</span>
        <span className='ops-assets-flow-sep'>→</span>
        <span className={mainTab === 'map' ? 'is-on' : ''}>2 绑规则</span>
        <span className='ops-assets-flow-sep'>→</span>
        <span>3 列表即时生效</span>
      </div>

      <div className='ops-assets-picked-bar'>
        {pickedRef
          ? (
            <>
              <IconRefPreview assets={assets} refObj={pickedRef} size={22} />
              <span>当前选用：{pickedRef.kind === 'system' ? '系统图标' : (pickedRef.name || '自定义 SVG')}</span>
              <Button type='link' size='small' onClick={() => setMainTab('map')}>去映射</Button>
              <Button type='link' size='small' onClick={() => setPickedRef(null)}>取消</Button>
            </>
            )
          : (
            <>
              <span className='ops-assets-hint-inline'>未选用图标时仍可加「系统图标」规则；或先点下方 SVG</span>
              <Button
                size='small'
                onClick={() => pickRef(makeSystemRef())}
              >
                选用系统图标
              </Button>
            </>
            )}
      </div>

      <Tabs
        size='small'
        className='ops-assets-tabs'
        activeKey={mainTab}
        onChange={setMainTab}
        items={[
          {
            key: 'icons',
            label: '① 图标',
            children: (
              <div>
                <div className='ops-assets-seg'>
                  <button
                    type='button'
                    className={iconTab === 'builtin' ? 'is-on' : ''}
                    onClick={() => setIconTab('builtin')}
                  >
                    默认 SVG
                  </button>
                  <button
                    type='button'
                    className={iconTab === 'custom' ? 'is-on' : ''}
                    onClick={() => setIconTab('custom')}
                  >
                    我的图标包
                  </button>
                  <button
                    type='button'
                    className={iconTab === 'system' ? 'is-on' : ''}
                    onClick={() => setIconTab('system')}
                  >
                    系统图标
                  </button>
                </div>

                {iconTab === 'builtin'
                  ? (
                    <div>
                      <p className='ops-assets-hint'>点图标选用；可替换为自定义 SVG，或恢复内置。</p>
                      <div className='ops-assets-sub'>默认文件夹 / 文件</div>
                      <div className='ops-assets-icon-grid'>
                        {builtinDefaults.map(ic => {
                          const ref = makeBuiltinRef(ic.name)
                          const overridden = !!assets.builtinOverrides?.[ic.name]
                          return (
                            <div
                              key={ic.name}
                              className={'ops-assets-icon-tile' + (isSameRef(pickedRef, ref) ? ' is-picked' : '')}
                            >
                              <button type='button' className='ops-assets-icon-main' onClick={() => pickRef(ref)}>
                                <img src={builtinIconSrc(ic.name)} alt={ic.label} />
                                <span>{ic.label}</span>
                                {overridden ? <em>已替换</em> : null}
                              </button>
                              <div className='ops-assets-icon-ops'>
                                <Button
                                  size='small'
                                  type='link'
                                  onClick={() => {
                                    setReplaceTarget(ic.name)
                                    replaceRef.current?.click()
                                  }}
                                >
                                  替换
                                </Button>
                                {overridden
                                  ? (
                                    <Button
                                      size='small'
                                      type='link'
                                      onClick={() => {
                                        setBuiltinOverride(ic.name, null)
                                        refresh()
                                      }}
                                    >
                                      恢复
                                    </Button>
                                    )
                                  : null}
                              </div>
                            </div>
                          )
                        })}
                      </div>
                      <div className='ops-assets-sub'>类型图标</div>
                      <div className='ops-assets-icon-grid is-dense'>
                        {builtinTypes.map(ic => {
                          const ref = makeBuiltinRef(ic.name)
                          const overridden = !!assets.builtinOverrides?.[ic.name]
                          return (
                            <div
                              key={ic.name}
                              className={'ops-assets-icon-tile' + (isSameRef(pickedRef, ref) ? ' is-picked' : '')}
                            >
                              <button type='button' className='ops-assets-icon-main' onClick={() => pickRef(ref)}>
                                <img src={builtinIconSrc(ic.name)} alt={ic.label} />
                                <span>{ic.label}</span>
                                {overridden ? <em>已替换</em> : null}
                              </button>
                              <div className='ops-assets-icon-ops'>
                                <Button
                                  size='small'
                                  type='link'
                                  onClick={() => {
                                    setReplaceTarget(ic.name)
                                    replaceRef.current?.click()
                                  }}
                                >
                                  替换
                                </Button>
                                {ic.ext
                                  ? (
                                    <Button
                                      size='small'
                                      type='link'
                                      onClick={() => {
                                        const ref = makeBuiltinRef(ic.name)
                                        const exts = [ic.ext, ...(ic.alsoExt || [])]
                                        exts.forEach(ext => setDefaultExtIcon(ext, ref))
                                        refresh()
                                        message.success(`已设 ${exts.join(' ')} 默认图标`)
                                      }}
                                    >
                                      设后缀
                                    </Button>
                                    )
                                  : null}
                                {overridden
                                  ? (
                                    <Button
                                      size='small'
                                      type='link'
                                      onClick={() => {
                                        setBuiltinOverride(ic.name, null)
                                        refresh()
                                      }}
                                    >
                                      恢复
                                    </Button>
                                    )
                                  : null}
                              </div>
                            </div>
                          )
                        })}
                      </div>
                      <input
                        ref={replaceRef}
                        type='file'
                        accept='.svg,image/svg+xml'
                        hidden
                        onChange={onReplaceBuiltin}
                      />
                    </div>
                    )
                  : iconTab === 'custom'
                    ? (
                    <div>
                      <Space wrap className='mg1b'>
                        <Input
                          style={{ width: 160 }}
                          placeholder='新包名称'
                          value={packName}
                          onChange={e => setPackName(e.target.value)}
                        />
                        <Button
                          onClick={() => {
                            const p = createIconPack(packName || undefined)
                            setPackName('')
                            setActivePack(p.id)
                            refresh()
                          }}
                        >
                          新建空包
                        </Button>
                        <Button type='primary' onClick={() => packFileRef.current?.click()}>成套导入</Button>
                        <input
                          ref={packFileRef}
                          type='file'
                          accept='.svg,image/svg+xml'
                          multiple
                          hidden
                          onChange={async (e) => {
                            const files = e.target.files
                            if (!files?.length) return
                            const p = await importSvgPackFromFiles(packName || undefined, files)
                            e.target.value = ''
                            setActivePack(p?.id || '')
                            refresh()
                            message.success(`已导入 ${p?.icons?.length || 0} 个`)
                          }}
                        />
                      </Space>
                      <div className='ops-assets-pack-tabs'>
                        {(assets.packs || []).map(p => (
                          <button
                            key={p.id}
                            type='button'
                            className={'ops-assets-pack-tab' + (p.id === activePack ? ' is-on' : '')}
                            onClick={() => setActivePack(p.id)}
                          >
                            {p.name} · {p.icons?.length || 0}
                          </button>
                        ))}
                      </div>
                      {pack
                        ? (
                          <>
                            <Space wrap className='mg1b'>
                              <Input
                                style={{ width: 180 }}
                                defaultValue={pack.name}
                                key={pack.id + pack.name}
                                onBlur={e => {
                                  renameIconPack(pack.id, e.target.value)
                                  refresh()
                                }}
                              />
                              <Button onClick={() => fileRef.current?.click()}>追加 SVG</Button>
                              <input
                                ref={fileRef}
                                type='file'
                                accept='.svg,image/svg+xml'
                                multiple
                                hidden
                                onChange={async (e) => {
                                  const files = e.target.files
                                  if (!files?.length) return
                                  await importSvgFilesToPack(pack.id, files)
                                  e.target.value = ''
                                  refresh()
                                }}
                              />
                              <Popconfirm title='删除整个包？' onConfirm={() => { deleteIconPack(pack.id); refresh() }}>
                                <Button danger>删包</Button>
                              </Popconfirm>
                            </Space>
                            <div className='ops-assets-icon-grid'>
                              {(pack.icons || []).map(ic => {
                                const ref = makeCustomRef(pack.id, ic.id)
                                return (
                                  <div
                                    key={ic.id}
                                    className={'ops-assets-icon-tile' + (isSameRef(pickedRef, ref) ? ' is-picked' : '')}
                                  >
                                    <button type='button' className='ops-assets-icon-main' onClick={() => pickRef(ref)}>
                                      <img src={ic.dataUrl} alt={ic.name} />
                                      <span className='elli' title={ic.name}>{ic.name}</span>
                                    </button>
                                    <div className='ops-assets-icon-ops'>
                                      <Popconfirm title='删除？' onConfirm={() => { removeIconFromPack(pack.id, ic.id); refresh() }}>
                                        <Button size='small' type='link' danger>删除</Button>
                                      </Popconfirm>
                                    </div>
                                  </div>
                                )
                              })}
                            </div>
                          </>
                          )
                        : <p className='ops-assets-hint'>先新建或导入图标包</p>}
                    </div>
                      )
                    : (
                      <div className='ops-assets-system-card'>
                        <p className='ops-assets-hint'>
                          本地 <code>.exe / .lnk / .msi</code> 等默认已跟系统图标（如桌面 idea64.exe）。
                          也可选用「系统图标」绑到文件名/后缀规则上。
                        </p>
                        <Button type='primary' onClick={() => pickRef(makeSystemRef())}>
                          选用系统图标并去映射
                        </Button>
                      </div>
                      )}
              </div>
            )
          },
          {
            key: 'map',
            label: '② 映射',
            children: (
              <div className='ops-assets-map'>
                <Alert
                  className='mg1b'
                  type='info'
                  showIcon
                  message='优先级：路径指定 > 文件名规则 > 后缀指定 > 默认后缀/文件 > 本地系统图标(.exe) > 内置。例：docker-compose.yml 可单独设 docker 图标，其它 .yml 仍用 yaml。'
                />

                <div className='ops-assets-map-grid'>
                  <div className='ops-assets-map-card ops-assets-map-card-wide'>
                    <div className='ops-assets-map-title'>文件名规则（高于后缀）</div>
                    <p className='ops-assets-hint'>例：exact = docker.yml；glob = docker*.yml / *compose*.yaml；contains = dockerfile</p>
                    <Space wrap className='mg1b'>
                      <Input
                        style={{ width: 220 }}
                        placeholder='docker-compose.yml'
                        value={namePattern}
                        onChange={e => setNamePattern(e.target.value)}
                      />
                      <Select
                        style={{ width: 120 }}
                        value={nameMatch}
                        onChange={setNameMatch}
                        options={[
                          { value: 'exact', label: '精确' },
                          { value: 'contains', label: '包含' },
                          { value: 'glob', label: '通配' }
                        ]}
                      />
                      <Button
                        type='primary'
                        size='small'
                        onClick={() => {
                          if (!needRef()) return
                          const pat = String(namePattern || '').trim()
                          if (!pat) return message.warning('请填写文件名/模式')
                          upsertNameRule({
                            pattern: pat,
                            match: nameMatch,
                            iconRef: pickedRef
                          })
                          refresh()
                          message.success(`已加规则：${pat}`)
                        }}
                      >
                        绑定当前图标
                      </Button>
                      <Button
                        size='small'
                        onClick={() => {
                          setPickedRef(makeSystemRef())
                          const pat = String(namePattern || '').trim()
                          if (!pat) return message.warning('请填写文件名/模式')
                          upsertNameRule({
                            pattern: pat,
                            match: nameMatch,
                            iconRef: makeSystemRef()
                          })
                          refresh()
                          message.success(`已绑系统图标：${pat}`)
                        }}
                      >
                        绑系统图标
                      </Button>
                    </Space>
                    <div className='ops-assets-rule-list'>
                      {(assets.nameRules || []).length
                        ? (assets.nameRules || []).map((r, idx) => (
                          <div key={r.id} className='ops-assets-rule-row'>
                            <IconRefPreview assets={assets} refObj={r.iconRef} size={18} />
                            <code className='ops-assets-rule-pat'>{r.pattern}</code>
                            <span className='ops-assets-rule-match'>{r.match}</span>
                            <Button size='small' type='text' disabled={idx === 0} onClick={() => { moveNameRule(r.id, -1); refresh() }}>上</Button>
                            <Button size='small' type='text' disabled={idx === (assets.nameRules || []).length - 1} onClick={() => { moveNameRule(r.id, 1); refresh() }}>下</Button>
                            <Button size='small' type='text' danger onClick={() => { removeNameRule(r.id); refresh() }}>删</Button>
                          </div>
                          ))
                        : <p className='ops-assets-hint'>暂无文件名规则</p>}
                    </div>
                  </div>

                  <div className='ops-assets-map-card'>
                    <div className='ops-assets-map-title'>默认文件夹 / 文件</div>
                    <div className='ops-assets-map-row'>
                      <IconRefPreview assets={assets} refObj={assets.defaultFolder} />
                      <span>文件夹</span>
                      <Button size='small' onClick={() => { if (needRef()) { setDefaultFolderIcon(pickedRef); refresh() } }}>设为默认</Button>
                      <Button size='small' type='text' onClick={() => { setDefaultFolderIcon(null); refresh() }}>清除</Button>
                    </div>
                    <div className='ops-assets-map-row'>
                      <IconRefPreview assets={assets} refObj={assets.defaultFile} />
                      <span>普通文件</span>
                      <Button size='small' onClick={() => { if (needRef()) { setDefaultFileIcon(pickedRef); refresh() } }}>设为默认</Button>
                      <Button size='small' type='text' onClick={() => { setDefaultFileIcon(null); refresh() }}>清除</Button>
                    </div>
                  </div>

                  <div className='ops-assets-map-card'>
                    <div className='ops-assets-map-title'>默认后缀（可多选）</div>
                    <Space wrap>
                      <Select
                        mode='tags'
                        style={{ minWidth: 200, flex: 1 }}
                        placeholder='yml、yaml 回车'
                        value={extDefaultList}
                        onChange={v => setExtDefaultList(parseExtList(v))}
                        tokenSeparators={[',', '，', ' ']}
                      />
                      <Button
                        size='small'
                        type='primary'
                        onClick={() => {
                          if (!needRef()) return
                          const list = parseExtList(extDefaultList)
                          if (!list.length) return message.warning('请至少填一个后缀')
                          list.forEach(ext => setDefaultExtIcon(ext, pickedRef))
                          refresh()
                          message.success(`已设 ${list.join(' ')}`)
                        }}
                      >
                        批量设默认
                      </Button>
                      <Button
                        size='small'
                        onClick={() => {
                          parseExtList(extDefaultList).forEach(ext => setDefaultExtIcon(ext, null))
                          refresh()
                        }}
                      >
                        清除所选
                      </Button>
                    </Space>
                    <div className='ops-assets-chips'>
                      {Object.entries(assets.defaultExt || {}).map(([k, ref]) => (
                        <span key={k} className='ops-assets-chip'>
                          {k}
                          <IconRefPreview assets={assets} refObj={ref} size={16} />
                          <button type='button' onClick={() => { setDefaultExtIcon(k, null); refresh() }}>×</button>
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className='ops-assets-map-card'>
                    <div className='ops-assets-map-title'>后缀指定（高于默认后缀）</div>
                    <Space wrap>
                      <Select
                        mode='tags'
                        style={{ minWidth: 200, flex: 1 }}
                        placeholder='log、ini 回车'
                        value={extPinList}
                        onChange={v => setExtPinList(parseExtList(v))}
                        tokenSeparators={[',', '，', ' ']}
                      />
                      <Button
                        size='small'
                        type='primary'
                        onClick={() => {
                          if (!needRef()) return
                          const list = parseExtList(extPinList)
                          if (!list.length) return message.warning('请至少填一个后缀')
                          list.forEach(ext => setExtPinIcon(ext, pickedRef))
                          refresh()
                          message.success(`已指定 ${list.join(' ')}`)
                        }}
                      >
                        批量指定
                      </Button>
                      <Button
                        size='small'
                        onClick={() => {
                          parseExtList(extPinList).forEach(ext => setExtPinIcon(ext, null))
                          refresh()
                        }}
                      >
                        清除所选
                      </Button>
                    </Space>
                    <div className='ops-assets-chips'>
                      {Object.entries(assets.extPin || {}).map(([k, ref]) => (
                        <span key={k} className='ops-assets-chip is-pin'>
                          {k}
                          <IconRefPreview assets={assets} refObj={ref} size={16} />
                          <button type='button' onClick={() => { setExtPinIcon(k, null); refresh() }}>×</button>
                        </span>
                      ))}
                    </div>
                    <p className='ops-assets-hint'>单个路径：SFTP 右键 →「指定 SVG 图标」</p>
                  </div>
                </div>
              </div>
            )
          },
          {
            key: 'colors',
            label: '快捷色',
            children: (
              <div className='ops-assets-colors'>
                <div className='ops-assets-palette'>
                  {swatches.map((c, i) => (
                    <Tooltip key={c + i} title={`${c} · 点击填入 Hex/RGB`}>
                      <div className={'ops-assets-swatch-wrap' + (draftColor.toLowerCase() === String(c).toLowerCase() ? ' is-on' : '')}>
                        <button
                          type='button'
                          className='ops-assets-swatch'
                          style={{ background: c }}
                          onClick={() => applyDraftColor(c)}
                        />
                        <button
                          type='button'
                          className='ops-assets-swatch-del'
                          title='删除'
                          onClick={() => {
                            saveColorSwatches(swatches.filter((_, j) => j !== i))
                            refresh()
                          }}
                        >
                          ×
                        </button>
                      </div>
                    </Tooltip>
                  ))}
                </div>

                <div className='ops-assets-color-editor'>
                  <input
                    type='color'
                    className='ops-assets-color-native'
                    value={/^#[0-9a-fA-F]{6}$/.test(draftColor) ? draftColor : '#1677ff'}
                    onChange={e => applyDraftColor(e.target.value)}
                  />
                  <label>
                    <span>Hex</span>
                    <Input
                      value={draftColor}
                      onChange={e => {
                        setDraftColor(e.target.value)
                        const p = parseHexColor(e.target.value)
                        if (p) setDraftRgb({ r: p.r, g: p.g, b: p.b })
                      }}
                      onBlur={() => applyDraftColor(draftColor)}
                    />
                  </label>
                  <label>
                    <span>RGB</span>
                    <div className='ops-assets-rgb'>
                      {['r', 'g', 'b'].map(key => (
                        <Input
                          key={key}
                          value={draftRgb[key]}
                          onChange={e => {
                            const v = Math.max(0, Math.min(255, Number(e.target.value) || 0))
                            const next = { ...draftRgb, [key]: v }
                            setDraftRgb(next)
                            setDraftColor(
                              '#' + [next.r, next.g, next.b].map(n => n.toString(16).padStart(2, '0')).join('')
                            )
                          }}
                        />
                      ))}
                    </div>
                  </label>
                  <Button
                    type='primary'
                    onClick={() => {
                      const p = parseHexColor(draftColor)
                      if (!p) return message.warning('请输入合法 Hex')
                      if (swatches.map(x => x.toLowerCase()).includes(p.hex)) {
                        return message.info('已存在')
                      }
                      saveColorSwatches([...swatches, p.hex])
                      refresh()
                    }}
                  >
                    新增
                  </Button>
                  <Button onClick={() => { resetColorSwatches(); refresh() }}>恢复默认</Button>
                </div>
              </div>
            )
          }
        ]}
      />
    </section>
  )
}

export default function OpsDataAssetsPanel () {
  return (
    <div className='ops-panel ops-data-assets-panel'>
      <DbShareCard />
      <VisualAssetsCards />
    </div>
  )
}
