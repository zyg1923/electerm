/**
 * SFTP file meta UI: badges, editor modal, filter bar, pin rail, batch bar.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Button,
  Checkbox,
  Input,
  InputNumber,
  Modal,
  Select,
  Space,
  Tag,
  Tooltip,
  message
} from 'antd'
import {
  FilterOutlined,
  PushpinFilled,
  PushpinOutlined,
  TagsOutlined
} from '@ant-design/icons'
import {
  ICON_PRESETS,
  STATUS_TAGS,
  batchPatchMeta,
  buildMetaKey,
  fileToMetaKey,
  filterFileList,
  getFileMeta,
  heatLevel,
  loadSmartFolders,
  normalizeColorInput,
  parseColor,
  rgbToHex,
  setFileMeta
} from './sftp-file-meta'
import {
  loadColorSwatches,
  subscribeVisualAssets
} from './sftp-visual-assets'
import './sftp-file-meta.styl'

const { TextArea } = Input

const FOCUS_TITLE = {
  icon: '自定义图标',
  color: '标记颜色',
  tags: '状态标签',
  note: '备注',
  fields: '自定义字段',
  all: '文件元数据'
}

function ColorPickerFields ({ value, onChange }) {
  const parsed = parseColor(value)
  const hex = parsed?.hex || '#1677ff'
  const [hexText, setHexText] = useState(parsed?.hex || value || '')
  const [swatches, setSwatches] = useState(() => loadColorSwatches())
  const [rgb, setRgb] = useState({
    r: parsed?.r ?? 22,
    g: parsed?.g ?? 119,
    b: parsed?.b ?? 255
  })

  useEffect(() => subscribeVisualAssets(() => setSwatches(loadColorSwatches())), [])

  useEffect(() => {
    const p = parseColor(value)
    if (p) {
      setHexText(p.hex)
      setRgb({ r: p.r, g: p.g, b: p.b })
    } else if (!value) {
      setHexText('')
    }
  }, [value])

  function commitHex (raw) {
    const p = parseColor(raw)
    if (p) {
      setHexText(p.hex)
      setRgb({ r: p.r, g: p.g, b: p.b })
      onChange(p.hex)
    } else {
      setHexText(raw)
    }
  }

  function commitRgb (next) {
    const r = Math.max(0, Math.min(255, Number(next.r) || 0))
    const g = Math.max(0, Math.min(255, Number(next.g) || 0))
    const b = Math.max(0, Math.min(255, Number(next.b) || 0))
    const h = rgbToHex(r, g, b)
    setRgb({ r, g, b })
    setHexText(h)
    onChange(h)
  }

  function randomColor () {
    const h = Math.floor(Math.random() * 360)
    const s = 55 + Math.floor(Math.random() * 35)
    const l = 42 + Math.floor(Math.random() * 18)
    const a = s / 100
    const b = l / 100
    const k = (n) => (n + h / 30) % 12
    const f = (n) => {
      const c = a * Math.min(b, 1 - b)
      return b - c * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))
    }
    commitHex(rgbToHex(
      Math.round(f(0) * 255),
      Math.round(f(8) * 255),
      Math.round(f(4) * 255)
    ))
  }

  return (
    <div className='sftp-meta-color-picker'>
      <div className='sftp-meta-color-main'>
        <label className='sftp-meta-color-swatch-input' title='打开色盘'>
          <span
            className='sftp-meta-color-preview'
            style={{ background: parsed ? hex : 'transparent' }}
          />
          <input
            type='color'
            value={parsed ? hex : '#1677ff'}
            onChange={(e) => {
              const h = normalizeColorInput(e.target.value)
              setHexText(h)
              const p = parseColor(h)
              if (p) setRgb({ r: p.r, g: p.g, b: p.b })
              onChange(h)
            }}
          />
        </label>
        <div className='sftp-meta-color-fields'>
          <div className='sftp-meta-color-field-row'>
            <span className='sftp-meta-color-field-label'>Hex</span>
            <Input
              className='sftp-meta-color-hex-input'
              placeholder='#rrggbb'
              value={hexText}
              onChange={(e) => setHexText(e.target.value)}
              onBlur={() => commitHex(hexText)}
              onPressEnter={() => commitHex(hexText)}
            />
          </div>
          <div className='sftp-meta-color-field-row'>
            <span className='sftp-meta-color-field-label'>RGB</span>
            <div className='sftp-meta-color-rgb-group'>
              <InputNumber min={0} max={255} controls={false} value={rgb.r} onChange={v => commitRgb({ ...rgb, r: v })} />
              <InputNumber min={0} max={255} controls={false} value={rgb.g} onChange={v => commitRgb({ ...rgb, g: v })} />
              <InputNumber min={0} max={255} controls={false} value={rgb.b} onChange={v => commitRgb({ ...rgb, b: v })} />
            </div>
          </div>
        </div>
      </div>
      <div className='sftp-meta-color-actions'>
        <Button className='sftp-meta-color-action-btn' onClick={randomColor}>随机颜色</Button>
        <Button className='sftp-meta-color-action-btn' onClick={() => onChange('')}>清除</Button>
      </div>
      <div className='sftp-meta-color-swatches'>
        {swatches.map(c => (
          <button
            key={c}
            type='button'
            className={'sftp-meta-swatch' + (normalizeColorInput(value) === c ? ' is-on' : '')}
            style={{ background: c }}
            title={c}
            onClick={() => onChange(c)}
          />
        ))}
      </div>
    </div>
  )
}

function stopBadgeEvent (e) {
  e?.stopPropagation?.()
  e?.preventDefault?.()
}

export function MetaBadges ({
  meta,
  compact = false,
  onNoteClick,
  onFieldsClick,
  showQuickActions = false
}) {
  const tags = meta?.tags || []
  const heat = meta ? heatLevel(meta) : 0
  const fields = meta?.fields || {}
  const fieldEntries = Object.entries(fields)
  const colorHex = normalizeColorInput(meta?.color)
  const hasNote = !!(meta?.note && String(meta.note).trim())
  const hasFields = fieldEntries.length > 0
  const hasMeta = !!(
    tags.length || meta?.pinned || hasNote || hasFields ||
    heat !== 0 || colorHex || meta?.sortWeight != null
  )
  if (!hasMeta && !showQuickActions) return null

  function handleNote (e) {
    stopBadgeEvent(e)
    onNoteClick?.(e)
  }

  function handleFields (e) {
    stopBadgeEvent(e)
    onFieldsClick?.(e)
  }

  const fieldsList = (
    <div className='sftp-meta-fields-pop'>
      <div className='sftp-meta-fields-pop-hd'>字段列表（点击编辑）</div>
      <ol className='sftp-meta-fields-pop-list'>
        {fieldEntries.map(([k, v], i) => (
          <li key={k}>
            <span className='sftp-meta-fields-idx'>{i + 1}</span>
            <span className='sftp-meta-fields-key'>{k}</span>
            <span className='sftp-meta-fields-sep'>:</span>
            <span className='sftp-meta-fields-val'>{String(v)}</span>
          </li>
        ))}
      </ol>
    </div>
  )

  return (
    <span className='sftp-meta-badges'>
      {meta?.pinned
        ? <PushpinFilled className='sftp-meta-pin' title='已置顶' />
        : null}
      {meta?.sortWeight != null
        ? <Tag className='sftp-meta-tag' title='排序权重'>#{meta.sortWeight}</Tag>
        : null}
      {/* 名称旁只显示色点，不写 Hex/RGB */}
      {colorHex
        ? (
          <span
            className='sftp-meta-color-dot'
            style={{ background: colorHex }}
            title={colorHex}
          />
          )
        : null}
      {heat !== 0
        ? (
          <span
            className={'sftp-meta-heat heat-' + heat}
            title={heat < 0 ? '久未访问' : `热度 ${heat}`}
          />
          )
        : null}
      {tags.map(id => {
        const def = STATUS_TAGS.find(t => t.id === id)
        if (!def) {
          return <Tag key={id} className='sftp-meta-tag'>{id}</Tag>
        }
        return (
          <Tag
            key={id}
            className='sftp-meta-tag'
            color={def.color}
            title={def.label}
          >
            {compact ? def.emoji : `${def.emoji}${def.label}`}
          </Tag>
        )
      })}
      {hasNote
        ? (
          <Tooltip
            title={<pre className='sftp-meta-note-tip'>{meta.note}</pre>}
            mouseEnterDelay={0.25}
          >
            <Tag
              className='sftp-meta-tag sftp-meta-note-btn is-on'
              onClick={handleNote}
              onMouseDown={stopBadgeEvent}
              title='点击编辑备注'
            >
              📝
            </Tag>
          </Tooltip>
          )
        : (showQuickActions
          ? (
            <Tag
              className='sftp-meta-tag sftp-meta-note-btn is-quick'
              onClick={handleNote}
              onMouseDown={stopBadgeEvent}
              title='添加备注'
            >
              📝
            </Tag>
            )
          : null)}
      {/* 字段单独一条：悬停看带序号列表，点击编辑 */}
      {hasFields
        ? (
          <Tooltip
            title={fieldsList}
            mouseEnterDelay={0.2}
            placement='bottomLeft'
          >
            <Tag
              className='sftp-meta-tag sftp-meta-fields-btn is-on'
              color='processing'
              onClick={handleFields}
              onMouseDown={stopBadgeEvent}
            >
              字段·{fieldEntries.length}
            </Tag>
          </Tooltip>
          )
        : (showQuickActions
          ? (
            <Tag
              className='sftp-meta-tag sftp-meta-fields-btn is-quick'
              onClick={handleFields}
              onMouseDown={stopBadgeEvent}
              title='添加自定义字段'
            >
              字段+
            </Tag>
            )
          : null)}
    </span>
  )
}

export function MetaEditorModal ({
  open,
  file,
  tab,
  focus = 'all',
  onClose,
  onSaved
}) {
  const key = useMemo(() => fileToMetaKey(file, tab), [file, tab])
  const [form, setForm] = useState(() => getFileMeta(key))
  const [kvKey, setKvKey] = useState('')
  const [kvVal, setKvVal] = useState('')
  const show = (section) => focus === 'all' || focus === section

  useEffect(() => {
    if (open) {
      setForm(getFileMeta(key))
      setKvKey('')
      setKvVal('')
    }
  }, [open, key])

  if (!open || !file) return null

  function flushPendingField (base) {
    const k = kvKey.trim()
    if (!k) return base?.fields || {}
    return { ...(base?.fields || {}), [k]: kvVal }
  }

  function save () {
    if (!key) {
      message.error('无法绑定到该文件/文件夹（路径无效）')
      return
    }
    const fields = flushPendingField(form)
    const next = setFileMeta(key, { ...form, fields })
    message.success('已保存')
    onSaved?.(next)
    onClose?.()
  }

  function addField () {
    const k = kvKey.trim()
    if (!k) {
      message.warning('请填写字段名')
      return
    }
    setForm({
      ...form,
      fields: { ...(form.fields || {}), [k]: kvVal }
    })
    setKvKey('')
    setKvVal('')
  }

  return (
    <Modal
      open={open}
      title={`${FOCUS_TITLE[focus] || FOCUS_TITLE.all} · ${file.name}`}
      onCancel={onClose}
      onOk={save}
      okText='保存'
      cancelText='取消'
      width={560}
      destroyOnClose
      zIndex={1100}
    >
      <div className='sftp-meta-editor'>
        <div className='sftp-meta-label sftp-meta-bind-path' title={key}>
          绑定：{file.isDirectory ? '文件夹' : '文件'} · {key.split('::').slice(2).join('::') || file.name}
        </div>
        {show('icon')
          ? (
            <>
              <div className='sftp-meta-label'>自定义图标（emoji）</div>
              <Space wrap className='mg1b'>
                <Input
                  style={{ width: 80 }}
                  value={form.icon || ''}
                  placeholder='📁'
                  onChange={e => setForm({ ...form, icon: e.target.value })}
                />
                {ICON_PRESETS.map(em => (
                  <Button
                    key={em}
                    size='small'
                    type={form.icon === em ? 'primary' : 'default'}
                    onClick={() => setForm({ ...form, icon: em })}
                  >
                    {em}
                  </Button>
                ))}
                <Button size='small' onClick={() => setForm({ ...form, icon: '' })}>清除</Button>
              </Space>
            </>
            )
          : null}

        {show('color')
          ? (
            <>
              <div className='sftp-meta-label'>标记颜色</div>
              <ColorPickerFields
                value={form.color || ''}
                onChange={(c) => setForm({ ...form, color: c })}
              />
              <div className='sftp-meta-label'>排序权重（越小越靠前，可空）</div>
              <InputNumber
                className='mg1b sftp-meta-weight-input'
                min={-9999}
                max={9999}
                step={1}
                placeholder='例如 10'
                value={form.sortWeight ?? undefined}
                onChange={(v) => setForm({ ...form, sortWeight: v == null ? null : v })}
              />
            </>
            )
          : null}

        {show('tags')
          ? (
            <>
              <div className='sftp-meta-label'>状态标签</div>
              <div className='mg1b'>
                {STATUS_TAGS.map(t => {
                  const on = (form.tags || []).includes(t.id)
                  return (
                    <Tag.CheckableTag
                      key={t.id}
                      checked={on}
                      onChange={(checked) => {
                        const tags = new Set(form.tags || [])
                        if (checked) tags.add(t.id)
                        else tags.delete(t.id)
                        setForm({ ...form, tags: [...tags] })
                      }}
                    >
                      {t.emoji} {t.label}
                    </Tag.CheckableTag>
                  )
                })}
              </div>
            </>
            )
          : null}

        {show('note')
          ? (
            <>
              <div className='sftp-meta-label'>备注（支持 Markdown 纯文本）</div>
              <TextArea
                className='mg1b'
                rows={4}
                value={form.note || ''}
                placeholder={'部署说明 / 注意事项 / 联系人…\n支持 Markdown 纯文本'}
                onChange={e => setForm({ ...form, note: e.target.value })}
              />
            </>
            )
          : null}

        {show('fields')
          ? (
            <div className='sftp-meta-fields-editor'>
              {focus === 'all'
                ? <div className='sftp-meta-label'>自定义字段</div>
                : null}
              <div className='sftp-meta-fields-add'>
                <Input
                  className='sftp-meta-fields-add-key'
                  placeholder='字段名'
                  value={kvKey}
                  onChange={e => setKvKey(e.target.value)}
                  onPressEnter={addField}
                />
                <Input
                  className='sftp-meta-fields-add-val'
                  placeholder='值'
                  value={kvVal}
                  onChange={e => setKvVal(e.target.value)}
                  onPressEnter={addField}
                />
                <Button type='primary' onClick={addField}>添加</Button>
              </div>
              <div className='sftp-meta-fields-table-wrap'>
                <div className='sftp-meta-fields-table-hd'>
                  <span className='col-idx'>#</span>
                  <span className='col-key'>字段名</span>
                  <span className='col-val'>值</span>
                  <span className='col-op' />
                </div>
                <div className='sftp-meta-fields-table-body'>
                  {Object.entries(form.fields || {}).length
                    ? Object.entries(form.fields || {}).map(([k, v], i) => (
                      <div className='sftp-meta-fields-row' key={k}>
                        <span className='col-idx'>{i + 1}</span>
                        <span className='col-key' title={k}>{k}</span>
                        <span className='col-val'>
                          <Input
                            size='small'
                            variant='borderless'
                            value={v}
                            onChange={e => {
                              setForm({
                                ...form,
                                fields: { ...(form.fields || {}), [k]: e.target.value }
                              })
                            }}
                          />
                        </span>
                        <span className='col-op'>
                          <button
                            type='button'
                            className='sftp-meta-fields-del'
                            title='删除'
                            onClick={() => {
                              const next = { ...(form.fields || {}) }
                              delete next[k]
                              setForm({ ...form, fields: next })
                            }}
                          >
                            ×
                          </button>
                        </span>
                      </div>
                      ))
                    : (
                      <div className='sftp-meta-fields-empty'>暂无字段，在上方添加后保存</div>
                      )}
                </div>
              </div>
            </div>
            )
          : null}

        {show('all')
          ? (
            <Checkbox
              checked={!!form.pinned}
              onChange={e => setForm({ ...form, pinned: e.target.checked })}
            >
              置顶 / 收藏
            </Checkbox>
            )
          : null}
      </div>
    </Modal>
  )
}

export function MetaFilterBar ({
  filter,
  onChange,
  onClear,
  smartFolders = loadSmartFolders(),
  onPickSmart
}) {
  const hasFilter = !!(
    filter.q || filter.keyword || filter.name || filter.note || filter.field ||
    filter.tagIn?.length || filter.color || filter.pinned ||
    filter.extIn?.length || filter.minSize != null || filter.mtimeWithinDays != null
  )
  const dragRef = useRef({ el: null, down: false, x: 0, left: 0 })

  function patch (part) {
    onChange({
      ...filter,
      ...part,
      // 分栏搜索时清掉合并关键字，避免互相覆盖
      q: undefined,
      keyword: undefined
    })
  }

  function onFilterDragDown (e) {
    // 输入框/下拉里按下不抢拖动
    const tag = e.target?.tagName
    if (tag === 'INPUT' || tag === 'TEXTAREA' || e.target?.closest?.('.ant-select, .ant-checkbox, .ant-btn')) return
    const el = dragRef.current.el
    if (!el) return
    dragRef.current.down = true
    dragRef.current.x = e.clientX
    dragRef.current.left = el.scrollLeft
    el.classList.add('is-dragging')
  }

  function onFilterDragMove (e) {
    const d = dragRef.current
    if (!d.down || !d.el) return
    e.preventDefault()
    d.el.scrollLeft = d.left - (e.clientX - d.x)
  }

  function onFilterDragUp () {
    const d = dragRef.current
    if (!d.down) return
    d.down = false
    d.el?.classList.remove('is-dragging')
  }

  return (
    <div className='sftp-meta-filter-wrap is-open'>
      <div className='sftp-meta-filter-row'>
        <div
          className='sftp-meta-filter-bar sftp-meta-filter-bar-split sftp-meta-filter-bar-scroll'
          ref={(node) => { dragRef.current.el = node }}
          onMouseDown={onFilterDragDown}
          onMouseMove={onFilterDragMove}
          onMouseUp={onFilterDragUp}
          onMouseLeave={onFilterDragUp}
          title='按住空白处左右拖动查看更多筛选'
        >
          <FilterOutlined className='sftp-meta-filter-icon' title='筛选' />
          <Input
            size='small'
            allowClear
            placeholder='名称'
            className='sftp-meta-filter-name'
            value={filter.name || ''}
            onChange={e => patch({ name: e.target.value || undefined })}
          />
          <Input
            size='small'
            allowClear
            placeholder='备注'
            className='sftp-meta-filter-note'
            value={filter.note || ''}
            onChange={e => patch({ note: e.target.value || undefined })}
          />
          <Input
            size='small'
            allowClear
            placeholder='颜色 #hex'
            className='sftp-meta-filter-color'
            value={filter.color || ''}
            onChange={e => patch({ color: e.target.value || undefined })}
          />
          <Input
            size='small'
            allowClear
            placeholder='字段 key/值'
            title='搜自定义字段：关键字，或 key:值 / key=值'
            className='sftp-meta-filter-field'
            value={filter.field || ''}
            onChange={e => patch({ field: e.target.value || undefined })}
          />
          <Select
            size='small'
            allowClear
            placeholder='标签'
            className='sftp-meta-filter-tag'
            value={filter.tagIn?.[0]}
            options={STATUS_TAGS.map(t => ({ value: t.id, label: `${t.emoji} ${t.label}` }))}
            onChange={v => patch({ tagIn: v ? [v] : undefined })}
          />
          <Select
            size='small'
            allowClear
            placeholder='智能文件夹'
            className='sftp-meta-filter-smart'
            options={smartFolders.map(s => ({ value: s.id, label: `${s.icon || ''} ${s.name}` }))}
            onChange={(id) => {
              const sf = smartFolders.find(x => x.id === id)
              if (sf) onPickSmart?.(sf)
            }}
          />
          <Checkbox
            className='sftp-meta-filter-pin'
            checked={!!filter.pinned}
            onChange={e => patch({ pinned: e.target.checked || undefined })}
          >
            仅置顶
          </Checkbox>
          {hasFilter
            ? <Button size='small' type='link' onClick={onClear}>清除</Button>
            : null}
        </div>
      </div>
    </div>
  )
}

export function MetaPinRail ({ items, onJump }) {
  if (!items?.length) return null
  return (
    <div className='sftp-meta-pin-rail'>
      <span className='sftp-meta-pin-rail-label'>置顶</span>
      {items.map(it => (
        <Tooltip key={it.key} title={it.path}>
          <Button
            size='small'
            type='text'
            className='sftp-meta-pin-item'
            onClick={() => onJump?.(it)}
          >
            <span className='sftp-meta-pin-emoji'>{it.meta?.icon || '📌'}</span>
            <span className='elli'>{it.path.split('/').pop() || it.path}</span>
          </Button>
        </Tooltip>
      ))}
    </div>
  )
}

export function MetaBatchBar ({
  count,
  onClose,
  onBatch
}) {
  if (!count) return null
  return (
    <div className='sftp-meta-batch-bar'>
      <TagsOutlined />
      <span>已选 {count} 项</span>
      <Button size='small' onClick={() => onBatch({ mergeTags: ['important'] })}>标为重要</Button>
      <Button size='small' onClick={() => onBatch({ mergeTags: ['pending'] })}>标待处理</Button>
      <Button size='small' onClick={() => onBatch({ mergeTags: ['done'] })}>标已完成</Button>
      <Button size='small' onClick={() => onBatch({ pinned: true })}>批量置顶</Button>
      <Button size='small' onClick={() => onBatch({ pinned: false })}>取消置顶</Button>
      <Button size='small' type='link' onClick={onClose}>完成</Button>
    </div>
  )
}

export function applyMetaFilterToList (files, filter, tab) {
  return filterFileList(files, filter, (f) => getFileMeta(fileToMetaKey(f, tab)))
}

export function openMetaEditorStore (file, tab, focus = 'all') {
  window.store.sftpFileMetaEditor = {
    open: true,
    file,
    focus: focus || 'all',
    tabId: tab?.id,
    host: tab?.host || '',
    type: file?.type
  }
}

export function closeMetaEditorStore () {
  window.store.sftpFileMetaEditor = { open: false }
}

export {
  fileToMetaKey,
  buildMetaKey,
  getFileMeta,
  setFileMeta,
  batchPatchMeta,
  heatLevel
}
