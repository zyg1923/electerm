/**
 * Ops diary / work log: calendar, CRUD, range+text search, import/export,
 * overtime markers, date-range events with reminders.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Button,
  Calendar,
  Checkbox,
  DatePicker,
  Input,
  InputNumber,
  Modal,
  Select,
  Space,
  Table,
  Tag,
  message
} from 'antd'
import zhCN from 'antd/es/calendar/locale/zh_CN'
import dayjs from 'dayjs'
import 'dayjs/locale/zh-cn'
import { auto } from 'manate/react'
import { notification } from '../common/notification'
import { EnhancedInput, EnhancedTextArea } from './input-tools'
import {
  enrichDateMeta,
  formatChineseDate,
  formatChineseDateShort,
  formatDateTime,
  getRestInfo,
  toDateKey
} from './ops-diary-calendar'
import {
  applyDiaryImport,
  createDiaryEntry,
  createDiaryEvent,
  entriesForDate,
  filterDiaryEntries,
  filterDiaryEvents,
  listDiaryEntries,
  listDiaryEvents,
  removeDiaryEntry,
  removeDiaryEvent,
  saveDiaryEntry,
  saveDiaryEvent,
  upcomingEventsWithinDays,
  withMeta
} from './ops-diary'
import {
  buildImportPlan,
  downloadBlob,
  exportDiaryBlob,
  exportDiaryTemplate,
  parseDiaryFile
} from './ops-diary-io'

const { RangePicker } = DatePicker

dayjs.locale('zh-cn')

const EVENT_REMIND_KEY = 'ops-diary-event-remind'
const EVENT_MUTE_MS = 24 * 60 * 60 * 1000

function RestTag ({ dateKey }) {
  const info = getRestInfo(dateKey)
  if (info.kind === 'holiday') return <Tag color='red'>休</Tag>
  if (info.kind === 'weekend') return <Tag color='orange'>休</Tag>
  if (info.kind === 'makeup') return <Tag color='blue'>班</Tag>
  return <Tag>班</Tag>
}

function DiaryPanelInner () {
  const all = listDiaryEntries()
  const allEvents = listDiaryEvents()
  const [selectedDate, setSelectedDate] = useState(() => toDateKey(new Date()))
  const [range, setRange] = useState(null)
  const [keyword, setKeyword] = useState('')
  const [editing, setEditing] = useState(null)
  const [importPlan, setImportPlan] = useState(null)
  const [editingEvent, setEditingEvent] = useState(null)
  const [eventKeyword, setEventKeyword] = useState('')
  const [eventRange, setEventRange] = useState(null)
  const fileRef = useRef(null)

  const meta = useMemo(() => enrichDateMeta(selectedDate), [selectedDate])
  const dayEntries = useMemo(() => entriesForDate(selectedDate), [all, selectedDate])

  const filtered = useMemo(() => {
    const from = range?.[0] ? range[0].format('YYYY-MM-DD') : ''
    const to = range?.[1] ? range[1].format('YYYY-MM-DD') : ''
    return filterDiaryEntries(all, { from, to, keyword }).map(withMeta)
  }, [all, range, keyword])

  const countByDate = useMemo(() => {
    const m = new Map()
    for (const e of all) {
      m.set(e.date, (m.get(e.date) || 0) + 1)
    }
    return m
  }, [all])

  const entriesByDate = useMemo(() => {
    const m = new Map()
    for (const e of all) {
      if (!m.has(e.date)) m.set(e.date, [])
      m.get(e.date).push(e)
    }
    return m
  }, [all])

  const otByDate = useMemo(() => {
    const m = new Map()
    for (const e of all) {
      if (e.overtime) {
        const prev = m.get(e.date)
        m.set(e.date, {
          overtime: true,
          hours: (prev?.hours || 0) + (Number(e.overtimeHours) || 0)
        })
      }
    }
    return m
  }, [all])

  const eventList = useMemo(() => {
    const from = eventRange?.[0] ? eventRange[0].format('YYYY-MM-DD') : ''
    const to = eventRange?.[1] ? eventRange[1].format('YYYY-MM-DD') : ''
    return filterDiaryEvents(allEvents, { from, to, keyword: eventKeyword })
  }, [allEvents, eventRange, eventKeyword])

  // 进入运维日志中心后，最近 7 天内的事件左下角弹窗提醒
  useEffect(() => {
    const due = upcomingEventsWithinDays(7)
    if (!due.length) return
    notification.warning({
      title: `近期事件提醒（${due.length}）`,
      duration: 0,
      placement: 'bottom-left',
      key: EVENT_REMIND_KEY,
      description: (
        <div className='ops-diary-event-remind-list'>
          {due.map(ev => (
            <div key={ev.id} className='ops-diary-event-remind-item'>
              <div className='ops-diary-event-remind-title'>
                {ev.title || '（无标题）'}
                <span className='ops-diary-event-remind-date'>
                  {formatChineseDateShort(ev.startDate)}
                  {ev.endDate && ev.endDate !== ev.startDate ? ` ~ ${formatChineseDateShort(ev.endDate)}` : ''}
                </span>
              </div>
              {ev.content ? <div className='ops-diary-event-remind-body'>{ev.content}</div> : null}
              <Space size='small' className='mg1t'>
                <Button
                  size='small'
                  type='primary'
                  onClick={() => {
                    setSelectedDate(ev.startDate)
                    notification.destroy(EVENT_REMIND_KEY)
                  }}
                >
                  查看
                </Button>
                <Button
                  size='small'
                  onClick={() => {
                    saveDiaryEvent({ ...ev, mutedUntil: Date.now() + EVENT_MUTE_MS })
                    message.success(`「${ev.title || '事件'}」已暂时不提醒（24 小时）`)
                  }}
                >
                  暂时不提醒
                </Button>
                <Button
                  size='small'
                  onClick={() => {
                    saveDiaryEvent({ ...ev, remind: false })
                    message.success(`「${ev.title || '事件'}」已关闭提醒`)
                  }}
                >
                  不再提醒
                </Button>
              </Space>
            </div>
          ))}
        </div>
      )
    })
    return () => notification.destroy(EVENT_REMIND_KEY)
  }, [])

  function openNew () {
    const base = createDiaryEntry({ date: selectedDate })
    if (enrichDateMeta(selectedDate).restKind === 'holiday') {
      base.overtime = true
      base.overtimeHours = 0
    }
    setEditing(base)
  }

  function openEdit (row) {
    setEditing({ ...row })
  }

  function onSave () {
    if (!editing) return
    if (!editing.date) return message.warning('请选择日期')
    if (!String(editing.title || '').trim() && !String(editing.content || '').trim()) {
      return message.warning('请填写标题或内容')
    }
    const next = { ...editing }
    if (next.overtime === undefined && enrichDateMeta(next.date).restKind === 'holiday') {
      next.overtime = true
    }
    saveDiaryEntry(next)
    setEditing(null)
    message.success('已保存')
  }

  function onExport (format) {
    const list = filtered.length ? filtered : all
    if (!list.length) return message.warning('没有可导出的日志')
    const { blob, filename } = exportDiaryBlob(list, format)
    downloadBlob(blob, filename)
    message.success(`已导出 ${filename}`)
  }

  function onExportTemplate () {
    const { blob, filename } = exportDiaryTemplate()
    downloadBlob(blob, filename)
    message.success(`已导出模板 ${filename}`)
  }

  async function onImportFile (file) {
    try {
      const { entries } = await parseDiaryFile(file)
      const plan = buildImportPlan(entries, listDiaryEntries())
      setImportPlan(plan)
    } catch (err) {
      message.error(String(err?.message || err))
    }
    return false
  }

  function applyImport () {
    if (!importPlan?.length) return
    const decisions = importPlan.map(p => ({
      incoming: p.incoming,
      existingId: p.existing?.id,
      action: p.action
    }))
    const r = applyDiaryImport(decisions)
    setImportPlan(null)
    message.success(`导入完成：新增 ${r.added}，替换 ${r.replaced}，跳过 ${r.skipped}`)
  }

  function setAllImportAction (action) {
    setImportPlan(prev => (prev || []).map(p => {
      if (!p.existing && action === 'replace') {
        return { ...p, action: 'add' }
      }
      if (!p.existing && action === 'skip') {
        return { ...p, action: 'skip' }
      }
      return { ...p, action }
    }))
  }

  function openNewEvent () {
    setEditingEvent(createDiaryEvent({ startDate: selectedDate, endDate: selectedDate }))
  }

  function openEditEvent (ev) {
    setEditingEvent({ ...ev })
  }

  function onSaveEvent () {
    if (!editingEvent) return
    if (!String(editingEvent.title || '').trim() && !String(editingEvent.content || '').trim()) {
      return message.warning('请填写事件标题或内容')
    }
    saveDiaryEvent(editingEvent)
    setEditingEvent(null)
    message.success('事件已保存')
  }

  function onRemoveEvent (id) {
    Modal.confirm({
      title: '删除该事件？',
      onOk: () => {
        removeDiaryEvent(id)
        message.success('已删除')
      }
    })
  }

  function jumpToDate (dateKey) {
    setSelectedDate(dateKey)
  }

  const renderCalendarHeader = ({ value, onChange }) => {
    const goMonth = delta => {
      onChange(value.clone().startOf('month').add(delta, 'month'))
    }
    return (
      <div className='ops-diary-cal-header'>
        <div className='ops-diary-cal-header-date'>
          <span className='ops-diary-cal-header-ym'>{value.year()}年{value.month() + 1}月</span>
          <span className='ops-diary-cal-header-full'>{formatChineseDate(selectedDate)}</span>
        </div>
        <div className='ops-diary-cal-header-nav'>
          <Button size='small' title='上一月' onClick={() => goMonth(-1)}>‹</Button>
          <Button size='small' title='回到今天' onClick={() => onChange(dayjs())}>今</Button>
          <Button size='small' title='下一月' onClick={() => goMonth(1)}>›</Button>
        </div>
      </div>
    )
  }

  const cellRender = (current, info) => {
    if (info?.type && info.type !== 'date') {
      return info.originNode
    }
    const key = current.format('YYYY-MM-DD')
    const rest = getRestInfo(key)
    const dayEntries = entriesByDate.get(key) || []
    const ot = otByDate.get(key)
    const n = countByDate.get(key) || 0
    return (
      <div className='ops-diary-cell'>
        <div className='ops-diary-cell-top'>
          <span className={'ops-diary-cell-rest' + (rest.isRest ? ' is-rest' : '')}>
            {rest.label}
          </span>
          {ot
            ? <span className='ops-diary-cell-ot' title={ot.hours ? `加班 ${ot.hours} 小时` : '加班'}>{ot.hours ? `加${ot.hours}h` : '加班'}</span>
            : null}
          {n > 1 ? <span className='ops-diary-cell-count' title={`${n} 条日志`}>{n}</span> : null}
        </div>
        <div className='ops-diary-cell-body'>
          {dayEntries.slice(0, 1).map(e => (
            <div key={e.id} className='ops-diary-cell-summary' title={e.title || '（无标题）'}>
              {e.title || '（无标题）'}
            </div>
          ))}
        </div>
      </div>
    )
  }

  return (
    <div className='ops-diary-panel'>
      <Space wrap className='mg1b'>
        <RangePicker
          value={range}
          onChange={setRange}
          allowClear
          placeholder={['开始日期', '结束日期']}
        />
        <Input.Search
          style={{ width: 240 }}
          allowClear
          placeholder='标题/内容关键词'
          value={keyword}
          onChange={e => setKeyword(e.target.value)}
        />
        <Button type='primary' onClick={openNew}>新建日志</Button>
        <Button onClick={onExportTemplate}>导出模板</Button>
        <Button onClick={() => fileRef.current?.click()}>导入</Button>
        <input
          ref={fileRef}
          type='file'
          accept='.csv,.xlsx,.xls,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv'
          style={{ display: 'none' }}
          onChange={e => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f) onImportFile(f)
          }}
        />
        <Select
          style={{ width: 130 }}
          placeholder='导出格式'
          options={[
            { value: 'xlsx', label: '导出 xlsx' },
            { value: 'xls', label: '导出 xls' },
            { value: 'csv', label: '导出 csv' }
          ]}
          onChange={v => onExport(v)}
        />
      </Space>

      <div className='ops-diary-layout'>
        <div className='ops-diary-cal'>
          <Calendar
            fullscreen={false}
            locale={zhCN}
            headerRender={renderCalendarHeader}
            value={dayjs(selectedDate)}
            onSelect={(d) => setSelectedDate(d.format('YYYY-MM-DD'))}
            onChange={(d) => setSelectedDate(d.format('YYYY-MM-DD'))}
            cellRender={cellRender}
          />
          <div className='ops-diary-meta mg1t'>
            <div><b>阳历</b>：{meta.solar}</div>
            <div><b>阴历</b>：{meta.lunar}</div>
            <div>
              <b>休息</b>：<RestTag dateKey={selectedDate} />
              {meta.restKind === 'makeup' ? '（调休上班）' : ''}
              {meta.restKind === 'holiday' ? '（节假日）' : ''}
            </div>
            <div className='ops-diary-meta-date'>{formatChineseDate(selectedDate)}</div>
          </div>
        </div>

        <div className='ops-diary-side'>
          <div className='pd1b bold'>当日日志（{formatChineseDateShort(selectedDate)}）</div>
          {!dayEntries.length
            ? <div className='ops-diary-empty'>当天暂无日志，可点「新建日志」</div>
            : dayEntries.map(e => (
              <div key={e.id} className='ops-diary-card'>
                <div className='ops-diary-card-title'>
                  {e.title || '（无标题）'}
                  {e.overtime
                    ? <Tag className='ops-diary-card-ot' color='volcano'>加班{Number(e.overtimeHours) ? ` ${e.overtimeHours}h` : ''}</Tag>
                    : null}
                </div>
                <div className='ops-diary-card-body'>{e.content || ''}</div>
                <div className='ops-diary-card-foot font12'>
                  新建 {formatDateTime(e.createdAt)} · 编辑 {formatDateTime(e.updatedAt)}
                </div>
                <Space size='small' className='mg1t'>
                  <Button size='small' onClick={() => openEdit(e)}>编辑</Button>
                  <Button
                    size='small'
                    danger
                    onClick={() => {
                      Modal.confirm({
                        title: '删除这条日志？',
                        onOk: () => {
                          removeDiaryEntry(e.id)
                          message.success('已删除')
                        }
                      })
                    }}
                  >
                    删除
                  </Button>
                </Space>
              </div>
            ))}
        </div>
      </div>

      <div className='ops-diary-section-head mg1t'>
        <span className='pd1b bold'>查询结果（{filtered.length}）</span>
      </div>
      <Table
        size='small'
        rowKey='id'
        pagination={{ pageSize: 8, showSizeChanger: true }}
        dataSource={filtered}
        columns={[
          {
            title: '日期',
            dataIndex: 'date',
            width: 110,
            render: (v) => <a onClick={() => jumpToDate(v)}>{v}</a>
          },
          {
            title: '阳历',
            width: 150,
            ellipsis: true,
            render: (_, r) => r.solar
          },
          { title: '阴历', dataIndex: 'lunar', width: 100 },
          {
            title: '休息',
            width: 70,
            render: (_, r) => <RestTag dateKey={r.date} />
          },
          {
            title: '加班',
            width: 90,
            render: (_, r) => (r.overtime
              ? <Tag color='volcano'>加班{Number(r.overtimeHours) ? ` ${r.overtimeHours}h` : ''}</Tag>
              : <span className='font12' style={{ opacity: 0.5 }}>—</span>)
          },
          { title: '标题', dataIndex: 'title', ellipsis: true },
          {
            title: '内容',
            dataIndex: 'content',
            ellipsis: true,
            render: (v) => (v || '').slice(0, 80)
          },
          {
            title: '新建时间',
            width: 160,
            render: (_, r) => formatDateTime(r.createdAt)
          },
          {
            title: '编辑时间',
            width: 160,
            render: (_, r) => formatDateTime(r.updatedAt)
          },
          {
            title: '操作',
            width: 150,
            render: (_, r) => (
              <Space>
                <Button
                  size='small'
                  onClick={() => {
                    jumpToDate(r.date)
                    openEdit(r)
                  }}
                >
                  编辑
                </Button>
                <Button
                  size='small'
                  onClick={() => jumpToDate(r.date)}
                >
                  跳转
                </Button>
                <Button
                  size='small'
                  danger
                  onClick={() => {
                    removeDiaryEntry(r.id)
                    message.success('已删除')
                  }}
                >
                  删
                </Button>
              </Space>
            )
          }
        ]}
      />

      <div className='ops-diary-section-head mg1t'>
        <span className='pd1b bold'>事件（{eventList.length}）</span>
        <Button size='small' type='primary' onClick={openNewEvent}>新增事件</Button>
      </div>
      <Space wrap className='mg1b'>
        <RangePicker
          value={eventRange}
          onChange={setEventRange}
          allowClear
          placeholder={['开始日期', '结束日期']}
        />
        <Input.Search
          style={{ width: 240 }}
          allowClear
          placeholder='标题/内容关键词'
          value={eventKeyword}
          onChange={e => setEventKeyword(e.target.value)}
        />
      </Space>
      <Table
        size='small'
        rowKey='id'
        pagination={{ pageSize: 6, showSizeChanger: true }}
        dataSource={eventList}
        columns={[
          {
            title: '开始日期',
            dataIndex: 'startDate',
            width: 110,
            render: (v) => <a onClick={() => jumpToDate(v)}>{v}</a>
          },
          {
            title: '结束日期',
            dataIndex: 'endDate',
            width: 110,
            render: (v) => (v ? <a onClick={() => jumpToDate(v)}>{v}</a> : '—')
          },
          { title: '标题', dataIndex: 'title', ellipsis: true },
          {
            title: '内容',
            dataIndex: 'content',
            ellipsis: true,
            render: (v) => (v || '').slice(0, 60)
          },
          {
            title: '提醒',
            width: 100,
            render: (_, r) => {
              if (r.remind === false) return <Tag>不提醒</Tag>
              if (r.mutedUntil && r.mutedUntil > Date.now()) return <Tag color='orange'>暂不提醒</Tag>
              return <Tag color='green'>提醒中</Tag>
            }
          },
          {
            title: '操作',
            width: 180,
            render: (_, r) => (
              <Space>
                <Button size='small' onClick={() => jumpToDate(r.startDate)}>跳转</Button>
                <Button size='small' onClick={() => openEditEvent(r)}>编辑</Button>
                <Button size='small' danger onClick={() => onRemoveEvent(r.id)}>删</Button>
              </Space>
            )
          }
        ]}
      />

      <Modal
        open={!!editing}
        title={editing?.id && all.some(x => x.id === editing.id) ? '编辑日志' : '新建日志'}
        onCancel={() => setEditing(null)}
        onOk={onSave}
        okText='保存'
        width={640}
        destroyOnClose
      >
        {editing
          ? (
            <>
              <div className='pd1b font12'>日期</div>
              <DatePicker
                className='mg1b'
                style={{ width: '100%' }}
                value={editing.date ? dayjs(editing.date) : null}
                onChange={(d) => setEditing({
                  ...editing,
                  date: d ? d.format('YYYY-MM-DD') : selectedDate
                })}
              />
              {editing.date
                ? (
                  <div className='mg1b font12'>
                    阳历 {enrichDateMeta(editing.date).solar} · 阴历 {enrichDateMeta(editing.date).lunar} ·
                    <RestTag dateKey={editing.date} />
                  </div>
                  )
                : null}
              <div className='pd1b font12'>标题</div>
              <EnhancedInput
                className='mg1b'
                value={editing.title}
                onChange={e => setEditing({ ...editing, title: e.target.value })}
                placeholder='标题'
              />
              <div className='pd1b font12'>内容</div>
              <EnhancedTextArea
                rows={8}
                value={editing.content}
                onChange={e => setEditing({ ...editing, content: e.target.value })}
                placeholder='日志内容'
              />
              <div className='ops-diary-edit-ot mg1t'>
                <Space wrap>
                  <Select
                    style={{ width: 140 }}
                    value={!!editing.overtime}
                    onChange={v => setEditing({ ...editing, overtime: v })}
                    options={[
                      { value: true, label: '是' },
                      { value: false, label: '否' }
                    ]}
                  />
                  <span className='font12'>是否加班</span>
                  {enrichDateMeta(editing.date).restKind === 'holiday'
                    ? <span className='font12' style={{ opacity: 0.7 }}>（法定节假日，默认加班）</span>
                    : null}
                  {editing.overtime
                    ? (
                      <InputNumber
                        min={0}
                        step={0.5}
                        precision={1}
                        value={Number(editing.overtimeHours) || 0}
                        onChange={v => setEditing({ ...editing, overtimeHours: v })}
                        addonAfter='小时'
                        placeholder='加班时长'
                      />
                      )
                    : null}
                </Space>
              </div>
              {editing.createdAt
                ? (
                  <div className='mg1t font12' style={{ opacity: 0.7 }}>
                    新建时间 {formatDateTime(editing.createdAt)}
                    {editing.updatedAt ? ` · 编辑时间 ${formatDateTime(editing.updatedAt)}` : ''}
                  </div>
                  )
                : null}
            </>
            )
          : null}
      </Modal>

      <Modal
        open={!!importPlan}
        title='导入确认：选择替换 / 跳过 / 新增'
        onCancel={() => setImportPlan(null)}
        onOk={applyImport}
        okText='确认导入'
        width={900}
        destroyOnClose
      >
        <Space className='mg1b' wrap>
          <Button size='small' onClick={() => setAllImportAction('replace')}>冲突全部替换</Button>
          <Button size='small' onClick={() => setAllImportAction('skip')}>冲突全部跳过</Button>
          <Button size='small' onClick={() => setAllImportAction('add')}>全部当作新增</Button>
          <span className='font12' style={{ opacity: 0.7 }}>
            有冲突时可单独勾选「替换」；选「跳过」则不导入该行；无冲突默认「新增」
          </span>
        </Space>
        <Table
          size='small'
          rowKey='key'
          pagination={{ pageSize: 6 }}
          dataSource={importPlan || []}
          columns={[
            { title: '日期', width: 110, render: (_, r) => r.incoming.date },
            { title: '导入标题', ellipsis: true, render: (_, r) => r.incoming.title || '（无）' },
            {
              title: '是否加班',
              width: 100,
              render: (_, r) => (
                <Select
                  size='small'
                  style={{ width: 80 }}
                  value={!!r.incoming.overtime}
                  onChange={v => {
                    setImportPlan(prev => prev.map(p =>
                      p.key === r.key ? { ...p, incoming: { ...p.incoming, overtime: v } } : p
                    ))
                  }}
                  options={[
                    { value: true, label: '是' },
                    { value: false, label: '否' }
                  ]}
                />
              )
            },
            {
              title: '加班时长(小时)',
              width: 140,
              render: (_, r) => (
                <InputNumber
                  size='small'
                  min={0}
                  step={0.5}
                  precision={1}
                  style={{ width: 120 }}
                  value={Number(r.incoming.overtimeHours) || 0}
                  onChange={v => {
                    setImportPlan(prev => prev.map(p =>
                      p.key === r.key ? { ...p, incoming: { ...p.incoming, overtimeHours: v } } : p
                    ))
                  }}
                />
              )
            },
            {
              title: '已有记录',
              ellipsis: true,
              render: (_, r) => (r.existing
                ? `${r.existing.title || '（无）'} [${r.matchType}]`
                : <Tag>无冲突</Tag>)
            },
            {
              title: '动作',
              width: 200,
              render: (_, r) => (
                <Select
                  size='small'
                  style={{ width: 160 }}
                  value={r.action}
                  onChange={v => {
                    setImportPlan(prev => prev.map(p =>
                      p.key === r.key ? { ...p, action: v } : p
                    ))
                  }}
                  options={[
                    ...(r.existing ? [{ value: 'replace', label: '替换已有' }] : []),
                    { value: 'add', label: '新增一条' },
                    { value: 'skip', label: '跳过不导入' }
                  ]}
                />
              )
            },
            {
              title: '替换?',
              width: 70,
              render: (_, r) => (
                <Checkbox
                  disabled={!r.existing}
                  checked={r.action === 'replace'}
                  onChange={e => {
                    const action = e.target.checked ? 'replace' : 'skip'
                    setImportPlan(prev => prev.map(p =>
                      p.key === r.key ? { ...p, action } : p
                    ))
                  }}
                />
              )
            }
          ]}
        />
      </Modal>

      <Modal
        open={!!editingEvent}
        title={editingEvent?.id && allEvents.some(x => x.id === editingEvent.id) ? '编辑事件' : '新增事件'}
        onCancel={() => setEditingEvent(null)}
        onOk={onSaveEvent}
        okText='保存'
        width={560}
        destroyOnClose
      >
        {editingEvent
          ? (
            <>
              <div className='pd1b font12'>事件区间</div>
              <RangePicker
                className='mg1b'
                style={{ width: '100%' }}
                value={[dayjs(editingEvent.startDate), dayjs(editingEvent.endDate)]}
                onChange={(ds) => {
                  if (!ds || !ds.length) {
                    setEditingEvent({
                      ...editingEvent,
                      startDate: selectedDate,
                      endDate: selectedDate
                    })
                    return
                  }
                  setEditingEvent({
                    ...editingEvent,
                    startDate: ds[0].format('YYYY-MM-DD'),
                    endDate: (ds[1] || ds[0]).format('YYYY-MM-DD')
                  })
                }}
              />
              <div className='pd1b font12'>标题</div>
              <EnhancedInput
                className='mg1b'
                value={editingEvent.title}
                onChange={e => setEditingEvent({ ...editingEvent, title: e.target.value })}
                placeholder='事件标题'
              />
              <div className='pd1b font12'>内容</div>
              <EnhancedTextArea
                rows={4}
                value={editingEvent.content}
                onChange={e => setEditingEvent({ ...editingEvent, content: e.target.value })}
                placeholder='事件内容（可选）'
              />
              <div className='mg1t'>
                <Checkbox
                  checked={editingEvent.remind !== false}
                  onChange={e => setEditingEvent({
                    ...editingEvent,
                    remind: e.target.checked,
                    mutedUntil: e.target.checked ? editingEvent.mutedUntil : 0
                  })}
                >
                  启用提醒（最近 7 天内的活动事件会在进入运维日志时弹窗提醒）
                </Checkbox>
              </div>
            </>
            )
          : null}
      </Modal>
    </div>
  )
}

export default auto(DiaryPanelInner)
