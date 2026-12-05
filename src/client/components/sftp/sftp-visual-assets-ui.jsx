/**
 * 快捷色 / SVG 图标包 / 默认与指定映射 / 导入导出
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Button,
  Input,
  Modal,
  Popconfirm,
  Space,
  Tabs,
  message,
  Select
} from 'antd'
import {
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
  setDefaultFolderIcon,
  setDefaultFileIcon,
  setDefaultExtIcon,
  setExtPinIcon,
  setPathPinIcon,
  findIconByRef,
  normalizeExtKey,
  exportVisualConfig,
  importVisualConfig,
  subscribeVisualAssets
} from './sftp-visual-assets'

function downloadJson (obj, filename) {
  const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}

function ColorSwatchEditor () {
  const [list, setList] = useState(() => loadColorSwatches())
  const [draft, setDraft] = useState('#1677ff')

  useEffect(() => subscribeVisualAssets(() => setList(loadColorSwatches())), [])

  function persist (next) {
    const saved = saveColorSwatches(next)
    setList(saved)
  }

  return (
    <div className='sftp-visual-swatch-editor'>
      <div className='sftp-visual-hint'>快捷色存 DB，可增删；标记颜色弹窗会同步这些色点。</div>
      <div className='sftp-meta-color-swatches mg1b'>
        {list.map((c, i) => (
          <span key={c + i} className='sftp-visual-swatch-item'>
            <button
              type='button'
              className='sftp-meta-swatch'
              style={{ background: c }}
              title={c}
            />
            <Button
              size='small'
              type='link'
              danger
              onClick={() => persist(list.filter((_, j) => j !== i))}
            >
              删
            </Button>
          </span>
        ))}
      </div>
      <Space wrap>
        <input
          type='color'
          value={/^#[0-9a-fA-F]{6}$/.test(draft) ? draft : '#1677ff'}
          onChange={e => setDraft(e.target.value)}
        />
        <Input
          style={{ width: 110 }}
          value={draft}
          onChange={e => setDraft(e.target.value)}
          placeholder='#rrggbb'
        />
        <Button
          type='primary'
          onClick={() => {
            const c = draft.startsWith('#') ? draft : '#' + draft
            if (!/^#[0-9a-fA-F]{6}$/i.test(c)) {
              message.warning('请输入合法 Hex')
              return
            }
            if (list.map(x => x.toLowerCase()).includes(c.toLowerCase())) {
              message.info('已存在')
              return
            }
            persist([...list, c.toLowerCase()])
          }}
        >
          新增快捷色
        </Button>
        <Button onClick={() => persist(resetColorSwatches())}>恢复默认</Button>
      </Space>
    </div>
  )
}

function IconRefPreview ({ assets, refObj, size = 28 }) {
  const hit = findIconByRef(assets, refObj)
  if (!hit?.dataUrl) return <span className='sftp-visual-empty-ico'>—</span>
  return <img src={hit.dataUrl} width={size} height={size} alt='' />
}

function IconPacksPanel ({ onPickRef }) {
  const [assets, setAssets] = useState(() => loadIconAssets())
  const [activePack, setActivePack] = useState(assets.packs[0]?.id || '')
  const [packName, setPackName] = useState('')
  const fileRef = useRef(null)
  const packFileRef = useRef(null)

  useEffect(() => subscribeVisualAssets(() => {
    const a = loadIconAssets()
    setAssets(a)
    if (activePack && !a.packs.some(p => p.id === activePack)) {
      setActivePack(a.packs[0]?.id || '')
    }
  }), [activePack])

  const pack = useMemo(
    () => (assets.packs || []).find(p => p.id === activePack),
    [assets, activePack]
  )

  return (
    <div className='sftp-visual-packs'>
      <div className='sftp-visual-hint mg1b'>
        SVG 可单文件或成套导入，存 DB。点图标可选为「映射目标」。
      </div>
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
            setAssets(loadIconAssets())
            message.success('已创建图标包')
          }}
        >
          新建空包
        </Button>
        <Button onClick={() => packFileRef.current?.click()}>成套导入 SVG</Button>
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
            setAssets(loadIconAssets())
            message.success(`已导入 ${p?.icons?.length || 0} 个 SVG`)
          }}
        />
      </Space>

      <div className='sftp-visual-pack-tabs'>
        {(assets.packs || []).map(p => (
          <button
            key={p.id}
            type='button'
            className={'sftp-visual-pack-tab' + (p.id === activePack ? ' is-on' : '')}
            onClick={() => setActivePack(p.id)}
          >
            {p.name} ({p.icons?.length || 0})
          </button>
        ))}
      </div>

      {pack
        ? (
          <div className='sftp-visual-pack-body'>
            <Space wrap className='mg1b'>
              <Input
                style={{ width: 180 }}
                defaultValue={pack.name}
                key={pack.id + pack.name}
                onBlur={e => {
                  renameIconPack(pack.id, e.target.value)
                  setAssets(loadIconAssets())
                }}
              />
              <Button onClick={() => fileRef.current?.click()}>向此包追加 SVG</Button>
              <input
                ref={fileRef}
                type='file'
                accept='.svg,image/svg+xml'
                multiple
                hidden
                onChange={async (e) => {
                  const files = e.target.files
                  if (!files?.length) return
                  const added = await importSvgFilesToPack(pack.id, files)
                  e.target.value = ''
                  setAssets(loadIconAssets())
                  message.success(`追加 ${added?.length || 0} 个`)
                }}
              />
              <Popconfirm
                title='删除整个图标包？'
                onConfirm={() => {
                  deleteIconPack(pack.id)
                  setAssets(loadIconAssets())
                  setActivePack(loadIconAssets().packs[0]?.id || '')
                }}
              >
                <Button danger>删除包</Button>
              </Popconfirm>
            </Space>
            <div className='sftp-visual-icon-grid'>
              {(pack.icons || []).map(ic => (
                <div key={ic.id} className='sftp-visual-icon-card'>
                  <img src={ic.dataUrl} alt={ic.name} />
                  <div className='elli' title={ic.name}>{ic.name}</div>
                  <Space size={4}>
                    <Button
                      size='small'
                      type='primary'
                      onClick={() => onPickRef?.(makeCustomRef(pack.id, ic.id), ic)}
                    >
                      选用
                    </Button>
                    <Popconfirm
                      title='删除此 SVG？'
                      onConfirm={() => {
                        removeIconFromPack(pack.id, ic.id)
                        setAssets(loadIconAssets())
                      }}
                    >
                      <Button size='small' danger>删</Button>
                    </Popconfirm>
                  </Space>
                </div>
              ))}
              {!pack.icons?.length
                ? <div className='sftp-visual-hint'>包内暂无图标，请导入 SVG</div>
                : null}
            </div>
          </div>
          )
        : <div className='sftp-visual-hint'>请先创建或导入图标包</div>}
    </div>
  )
}

function MappingPanel ({ pickedRef, clearPicked, initialPathKey = '' }) {
  const [assets, setAssets] = useState(() => loadIconAssets())
  const [extDefault, setExtDefault] = useState('.txt')
  const [extPin, setExtPin] = useState('.log')
  const [pathKey, setPathKey] = useState(initialPathKey || '')

  useEffect(() => {
    if (initialPathKey) setPathKey(initialPathKey)
  }, [initialPathKey])

  useEffect(() => subscribeVisualAssets(() => setAssets(loadIconAssets())), [])

  function needRef () {
    if (!pickedRef) {
      message.warning('请先在「图标包」里点「选用」某个 SVG')
      return false
    }
    return true
  }

  function refresh () {
    setAssets(loadIconAssets())
    clearPicked?.()
  }

  return (
    <div className='sftp-visual-mapping'>
      <div className='sftp-visual-hint mg1b'>
        优先级：路径指定 &gt; 后缀指定 &gt; 默认。当前已选用：
        {pickedRef
          ? <IconRefPreview assets={assets} refObj={pickedRef} />
          : '（未选）'}
      </div>

      <div className='sftp-visual-map-block'>
        <div className='sftp-meta-label'>默认文件夹 SVG</div>
        <Space>
          <IconRefPreview assets={assets} refObj={assets.defaultFolder} />
          <Button
            size='small'
            onClick={() => {
              if (!needRef()) return
              setDefaultFolderIcon(pickedRef)
              refresh()
              message.success('已设默认文件夹图标')
            }}
          >
            设为默认文件夹
          </Button>
          <Button size='small' onClick={() => { setDefaultFolderIcon(null); refresh() }}>清除</Button>
        </Space>
      </div>

      <div className='sftp-visual-map-block'>
        <div className='sftp-meta-label'>默认普通文件 SVG</div>
        <Space>
          <IconRefPreview assets={assets} refObj={assets.defaultFile} />
          <Button
            size='small'
            onClick={() => {
              if (!needRef()) return
              setDefaultFileIcon(pickedRef)
              refresh()
              message.success('已设默认文件图标')
            }}
          >
            设为默认文件
          </Button>
          <Button size='small' onClick={() => { setDefaultFileIcon(null); refresh() }}>清除</Button>
        </Space>
      </div>

      <div className='sftp-visual-map-block'>
        <div className='sftp-meta-label'>默认后缀（如 .txt → A）</div>
        <Space wrap>
          <Input style={{ width: 90 }} value={extDefault} onChange={e => setExtDefault(e.target.value)} placeholder='.txt' />
          <IconRefPreview assets={assets} refObj={assets.defaultExt?.[normalizeExtKey(extDefault)]} />
          <Button
            size='small'
            onClick={() => {
              if (!needRef()) return
              setDefaultExtIcon(extDefault, pickedRef)
              refresh()
              message.success(`默认 ${normalizeExtKey(extDefault)} 已设置`)
            }}
          >
            设为该后缀默认
          </Button>
          <Button size='small' onClick={() => { setDefaultExtIcon(extDefault, null); refresh() }}>清除</Button>
        </Space>
        <div className='sftp-visual-chip-row'>
          {Object.entries(assets.defaultExt || {}).map(([k, ref]) => (
            <span key={k} className='sftp-visual-chip'>
              {k} <IconRefPreview assets={assets} refObj={ref} size={16} />
              <Button type='link' size='small' onClick={() => { setDefaultExtIcon(k, null); refresh() }}>×</Button>
            </span>
          ))}
        </div>
      </div>

      <div className='sftp-visual-map-block'>
        <div className='sftp-meta-label'>后缀指定 / 置顶（所有 .log → B，高于默认）</div>
        <Space wrap>
          <Input style={{ width: 90 }} value={extPin} onChange={e => setExtPin(e.target.value)} placeholder='.log' />
          <IconRefPreview assets={assets} refObj={assets.extPin?.[normalizeExtKey(extPin)]} />
          <Button
            size='small'
            type='primary'
            onClick={() => {
              if (!needRef()) return
              setExtPinIcon(extPin, pickedRef)
              refresh()
              message.success(`已指定所有 ${normalizeExtKey(extPin)}`)
            }}
          >
            指定该后缀
          </Button>
          <Button size='small' onClick={() => { setExtPinIcon(extPin, null); refresh() }}>清除</Button>
        </Space>
        <div className='sftp-visual-chip-row'>
          {Object.entries(assets.extPin || {}).map(([k, ref]) => (
            <span key={k} className='sftp-visual-chip is-pin'>
              {k} <IconRefPreview assets={assets} refObj={ref} size={16} />
              <Button type='link' size='small' onClick={() => { setExtPinIcon(k, null); refresh() }}>×</Button>
            </span>
          ))}
        </div>
      </div>

      <div className='sftp-visual-map-block'>
        <div className='sftp-meta-label'>路径指定（单个文件夹/文件，最高优先）</div>
        <Space wrap>
          <Input
            style={{ width: 320 }}
            value={pathKey}
            onChange={e => setPathKey(e.target.value)}
            placeholder='host::type::path 或从右键写入'
          />
          <IconRefPreview assets={assets} refObj={assets.pathPin?.[pathKey]} />
          <Button
            size='small'
            type='primary'
            onClick={() => {
              if (!pathKey.trim()) {
                message.warning('请填写 metaKey')
                return
              }
              if (!needRef()) return
              setPathPinIcon(pathKey.trim(), pickedRef)
              refresh()
              message.success('已指定路径图标')
            }}
          >
            指定路径
          </Button>
          <Button size='small' onClick={() => { setPathPinIcon(pathKey.trim(), null); refresh() }}>清除</Button>
        </Space>
        <div className='sftp-visual-chip-row'>
          {Object.entries(assets.pathPin || {}).map(([k, ref]) => (
            <span key={k} className='sftp-visual-chip is-path' title={k}>
              <span className='elli' style={{ maxWidth: 180 }}>{k}</span>
              <IconRefPreview assets={assets} refObj={ref} size={16} />
              <Button type='link' size='small' onClick={() => { setPathPinIcon(k, null); refresh() }}>×</Button>
            </span>
          ))}
        </div>
      </div>
    </div>
  )
}

function ImportExportPanel () {
  const fileRef = useRef(null)
  return (
    <div>
      <div className='sftp-visual-hint mg1b'>导出含快捷色 + 图标包 + 全部映射，可发给其他人导入。</div>
      <Space>
        <Button
          type='primary'
          onClick={() => {
            downloadJson(exportVisualConfig(), `electerm-sftp-visual-${Date.now()}.json`)
            message.success('已导出')
          }}
        >
          导出配置 JSON
        </Button>
        <Button onClick={() => fileRef.current?.click()}>导入配置 JSON</Button>
        <input
          ref={fileRef}
          type='file'
          accept='application/json,.json'
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0]
            if (!f) return
            try {
              const text = await f.text()
              importVisualConfig(JSON.parse(text), { merge: true })
              message.success('已合并导入')
            } catch (err) {
              message.error(err?.message || '导入失败')
            }
            e.target.value = ''
          }}
        />
      </Space>
    </div>
  )
}

export function VisualAssetsModal ({ open, onClose, initialPathKey = '' }) {
  const [pickedRef, setPickedRef] = useState(null)
  const [tab, setTab] = useState('packs')

  useEffect(() => {
    if (open && initialPathKey) setTab('map')
  }, [open, initialPathKey])

  return (
    <Modal
      open={open}
      title='视觉资产 · 图标 / 快捷色 / 导入导出'
      onCancel={onClose}
      footer={[<Button key='ok' type='primary' onClick={onClose}>完成</Button>]}
      width={780}
      destroyOnClose
      zIndex={1150}
    >
      <Tabs
        activeKey={tab}
        onChange={setTab}
        items={[
          {
            key: 'packs',
            label: '图标包 SVG',
            children: (
              <IconPacksPanel
                onPickRef={(ref) => {
                  setPickedRef(ref)
                  message.success('已选用，可到「映射」里设置默认/指定')
                  setTab('map')
                }}
              />
            )
          },
          {
            key: 'map',
            label: '默认 / 指定映射',
            children: (
              <MappingPanel
                pickedRef={pickedRef}
                clearPicked={() => setPickedRef(null)}
                initialPathKey={initialPathKey}
              />
            )
          },
          { key: 'colors', label: '快捷色', children: <ColorSwatchEditor /> },
          { key: 'io', label: '导入导出', children: <ImportExportPanel /> }
        ]}
      />
    </Modal>
  )
}

/** 右键：为当前路径指定 SVG */
export function PathIconPickModal ({ open, metaKey, onClose }) {
  const [assets, setAssets] = useState(() => loadIconAssets())
  const [packId, setPackId] = useState(assets.packs[0]?.id || '')

  useEffect(() => {
    if (!open) return
    const a = loadIconAssets()
    setAssets(a)
    setPackId(a.packs[0]?.id || '')
  }, [open])

  const pack = (assets.packs || []).find(p => p.id === packId)

  return (
    <Modal
      open={open}
      title={`指定路径图标 · ${metaKey || ''}`}
      onCancel={onClose}
      footer={[<Button key='c' onClick={onClose}>关闭</Button>]}
      width={560}
      destroyOnClose
      zIndex={1160}
    >
      {!assets.packs?.length
        ? <div>请先在「视觉资产」里导入 SVG 图标包</div>
        : (
          <>
            <Select
              style={{ width: '100%', marginBottom: 12 }}
              value={packId}
              onChange={setPackId}
              options={(assets.packs || []).map(p => ({ value: p.id, label: p.name }))}
            />
            <div className='sftp-visual-icon-grid'>
              {(pack?.icons || []).map(ic => (
                <div key={ic.id} className='sftp-visual-icon-card'>
                  <img src={ic.dataUrl} alt={ic.name} />
                  <div className='elli'>{ic.name}</div>
                  <Button
                    size='small'
                    type='primary'
                    onClick={() => {
                      setPathPinIcon(metaKey, makeCustomRef(pack.id, ic.id))
                      message.success('已指定')
                      onClose?.()
                    }}
                  >
                    指定
                  </Button>
                </div>
              ))}
            </div>
            <Button
              className='mg1t'
              danger
              onClick={() => {
                setPathPinIcon(metaKey, null)
                message.success('已清除路径指定')
                onClose?.()
              }}
            >
              清除此路径指定
            </Button>
          </>
          )}
    </Modal>
  )
}
