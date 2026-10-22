/**
 * Extra light-code tabs: rsync / JSON / multi-download / quick actions
 */

import { useEffect, useMemo, useState } from 'react'
import { useOpsState } from './ops-form-state'
import {
  Button,
  Checkbox,
  Input,
  InputNumber,
  Radio,
  Select,
  Space,
  Table,
  Tag,
  message
} from 'antd'
import Modal from '../common/modal'
import {
  DeleteOutlined,
  HolderOutlined,
  PlayCircleOutlined,
  PlusOutlined
} from '@ant-design/icons'
import { OpsTabSelect, useOpsTabSelect } from './ops-tab-select'
import PathField from './path-field'
import { EnhancedInput, EnhancedTextArea } from './input-tools'
import { buildRsyncCommand } from './rsync-builder'
import {
  DOWNLOAD_RENAME_POLICIES,
  applyDownloadRename,
  findDuplicateNames,
  getRenamePolicySession,
  setRenamePolicySession
} from './download-rename'
import {
  compressJson,
  formatJson,
  jsonPathGet,
  jsonToCsv,
  jsonToYaml,
  validateJson
} from './json-tools'
import JsonTree from './json-tree'
import {
  CODE_LANGUAGES,
  CODE_PRESETS,
  runCodeOnTab
} from './code-node-engine'
import {
  listPlaybooks,
  runPlaybook,
  savePlaybook
} from './playbook-engine'
import { execCmd } from '../terminal/terminal-apis'
import uid from '../../common/uid'
import { auto } from 'manate/react'

// ---- JSON 工具桥：快捷操作日志详情「转发到 JSON 工具」跨 tab 协作 ----
// LightCodePanel 注册 tab 切换 setter，JsonToolsTab 注册输入框 setter；
// 日志详情转发时若 JSON 工具 tab 尚未挂载（antd 懒挂载），先切 tab 并暂存内容，
// 待其挂载注册后自动填入并格式化。
let jsonToolSetters = { setText: null, setActiveKey: null }
let jsonToolPending = null
export function registerJsonToolText (setText) {
  jsonToolSetters.setText = setText
  if (jsonToolPending != null) {
    try { setText(formatJson(jsonToolPending)) } catch (e) { setText(String(jsonToolPending)) }
    jsonToolPending = null
  }
}
export function registerJsonToolTab (setActiveKey) {
  jsonToolSetters.setActiveKey = setActiveKey
}
export function forwardDetailToJsonTool (text) {
  const { setText, setActiveKey } = jsonToolSetters
  if (!setActiveKey) {
    message.warning('JSON 工具尚未就绪')
    return
  }
  if (!setText) {
    jsonToolPending = String(text)
    setActiveKey('json')
    message.success('已转发到 JSON 工具')
    return
  }
  try { setText(formatJson(String(text))) } catch (e) { setText(String(text)) }
  setActiveKey('json')
  message.success('已转发到 JSON 工具')
}

export function RsyncTab () {
  const { selectedTabIds, listProps } = useOpsTabSelect()
  const [srcHost, setSrcHost] = useOpsState('rsync.srcHost', '')
  const [srcPath, setSrcPath] = useOpsState('rsync.srcPath', '/opt/app/')
  const [destHost, setDestHost] = useOpsState('rsync.destHost', '')
  const [destPath, setDestPath] = useOpsState('rsync.destPath', '/opt/app/')
  const [excludes, setExcludes] = useOpsState('rsync.excludes', 'node_modules\n.git')
  const [bwlimit, setBwlimit] = useOpsState('rsync.bwlimit', '')
  const [compress, setCompress] = useOpsState('rsync.compress', true)
  const [incremental, setIncremental] = useOpsState('rsync.incremental', true)
  const [deleteExtra, setDeleteExtra] = useOpsState('rsync.deleteExtra', false)
  const [sshPort, setSshPort] = useOpsState('rsync.sshPort', 22)
  const [cmd, setCmd] = useState('')
  const [out, setOut] = useState('')
  const [running, setRunning] = useState(false)

  function build (dryRun) {
    return buildRsyncCommand({
      srcHost,
      srcPath,
      destHost,
      destPath,
      excludes,
      bwlimit,
      compress,
      incremental,
      dryRun,
      deleteExtra,
      sshPort
    })
  }

  function preview () {
    try {
      const c = build(false)
      setCmd(c)
    } catch (e) {
      message.warning(e.message)
    }
  }

  async function run (dryRun) {
    let c
    try {
      c = build(dryRun)
      setCmd(c)
    } catch (e) {
      return message.warning(e.message)
    }
    if (!selectedTabIds[0]) return message.warning('请选择一台执行机（跑 rsync 的机器）')
    setRunning(true)
    const startedAt = Date.now()
    const tab = (window.store.tabs || []).find(t => t.id === selectedTabIds[0])
    const host = tab?.host || tab?.title || selectedTabIds[0]
    try {
      const r = await execCmd(selectedTabIds[0], c, 10 * 60 * 1000, { silent: true })
      const outText = String(r?.stdout || r?.out || '') + (r?.stderr ? '\n' + r.stderr : '')
      setOut(outText)
      window.store.addOpsAuditLog?.({
        action: dryRun ? 'rsync-dry-run' : 'rsync-run',
        detail: { cmd: c }
      })
      window.store.addQuickRunLog?.({
        category: 'rsync',
        name: dryRun ? 'rsync dry-run' : 'rsync 执行',
        params: { srcHost, srcPath, destHost, destPath, excludes, bwlimit, sshPort },
        host,
        startedAt,
        endedAt: Date.now(),
        durationMs: Date.now() - startedAt,
        success: !(r?.stderr && !r?.stdout),
        result: { stdout: String(r?.stdout || r?.out || '').slice(0, 500), stderr: String(r?.stderr || '').slice(0, 500) },
        detail: { cmd: c, dryRun: !!dryRun, compress, incremental, deleteExtra }
      })
      message.success(dryRun ? 'dry-run 完成' : 'rsync 执行完成')
    } catch (err) {
      window.store.addQuickRunLog?.({
        category: 'rsync',
        name: dryRun ? 'rsync dry-run' : 'rsync 执行',
        params: { srcHost, srcPath, destHost, destPath, excludes, bwlimit, sshPort },
        host,
        startedAt,
        endedAt: Date.now(),
        durationMs: Date.now() - startedAt,
        success: false,
        result: { stderr: String(err?.message || err).slice(0, 500) },
        detail: { cmd: c, dryRun: !!dryRun }
      })
      message.error(String(err?.message || err))
    } finally {
      setRunning(false)
    }
  }

  return (
    <div>
      <div className='pd1b font12'>在选中的机器上执行 rsync（需该机已装 rsync，且能 SSH 到源/目标）</div>
      <OpsTabSelect listProps={listProps} />
      <Space wrap className='mg1b'>
        <EnhancedInput style={{ width: 190 }} addonBefore='源主机' placeholder='可空=本机路径' value={srcHost} onChange={e => setSrcHost(e.target.value)} />
        <EnhancedInput style={{ width: 290 }} addonBefore='源路径' value={srcPath} onChange={e => setSrcPath(e.target.value)} />
      </Space>
      <Space wrap className='mg1b'>
        <EnhancedInput style={{ width: 190 }} addonBefore='目标主机' placeholder='可空' value={destHost} onChange={e => setDestHost(e.target.value)} />
        <EnhancedInput style={{ width: 290 }} addonBefore='目标路径' value={destPath} onChange={e => setDestPath(e.target.value)} />
        <InputNumber min={1} max={65535} value={sshPort} onChange={v => setSshPort(v || 22)} addonBefore='SSH端口' />
        <EnhancedInput style={{ width: 170 }} addonBefore='限速KB' placeholder='可选' value={bwlimit} onChange={e => setBwlimit(e.target.value)} />
      </Space>
      <EnhancedTextArea className='mg1b' rows={2} value={excludes} onChange={e => setExcludes(e.target.value)} placeholder='排除规则每行一个' />
      <Space wrap className='mg1b'>
        <Checkbox checked={compress} onChange={e => setCompress(e.target.checked)}>压缩</Checkbox>
        <Checkbox checked={incremental} onChange={e => setIncremental(e.target.checked)}>增量/进度</Checkbox>
        <Checkbox checked={deleteExtra} onChange={e => setDeleteExtra(e.target.checked)}>删除多余(--delete)</Checkbox>
      </Space>
      <Space className='mg1b'>
        <Button onClick={preview}>生成命令</Button>
        <Button loading={running} onClick={() => run(true)}>dry-run 预览</Button>
        <Button type='primary' loading={running} onClick={() => run(false)}>执行</Button>
        <Button onClick={() => { preview(); cmd && navigator.clipboard?.writeText(cmd); message.success('已复制') }}>复制</Button>
      </Space>
      <Input.TextArea rows={2} className='mg1b' value={cmd} readOnly style={{ fontFamily: 'monospace' }} />
      {out ? <pre className='ops-live-out' style={{ maxHeight: 220 }}>{out}</pre> : null}
    </div>
  )
}

export function JsonToolsTab () {
  const demo = `{
  "theme": {
    "primary": "#1677ff",
    "danger": "rgb(255, 77, 79)",
    "ok": true
  },
  "docs": "https://example.com/api",
  "contact": "ops@example.com",
  "updatedAt": "2026-09-24T10:30:49.078Z",
  "tags": ["ssh", "json", "tree"]
}`
  const [text, setText] = useState(demo)
  useEffect(() => { registerJsonToolText(setText) }, [])
  const [path, setPath] = useOpsState('json.path', '$.theme.primary')
  const [out, setOut] = useState('')
  const [err, setErr] = useState('')
  const [showMore, setShowMore] = useState(false)

  const treeData = useMemo(() => {
    try {
      const v = validateJson(text)
      if (!v.ok) return { error: `第 ${v.line} 行附近: ${v.error}` }
      return { data: JSON.parse(text) }
    } catch (e) {
      return { error: String(e.message || e) }
    }
  }, [text])

  function doFormat () {
    try {
      setText(formatJson(text))
      setErr('')
    } catch (e) {
      const v = validateJson(text)
      setErr(`第 ${v.line} 行附近: ${v.error}`)
    }
  }

  function doValidate () {
    const v = validateJson(text)
    if (v.ok) {
      setErr('')
      message.success('JSON 合法')
    } else {
      setErr(`第 ${v.line} 行附近: ${v.error}`)
    }
  }

  function doPath () {
    try {
      const obj = JSON.parse(text)
      setOut(JSON.stringify(jsonPathGet(obj, path), null, 2))
      setErr('')
    } catch (e) {
      setErr(String(e.message || e))
    }
  }

  return (
    <div>
      <Space wrap className='mg1b'>
        <Button onClick={doValidate}>校验</Button>
        <Button type='primary' onClick={doFormat}>格式化</Button>
        <Button onClick={() => { try { setText(compressJson(text)); setErr('') } catch (e) { setErr(e.message) } }}>压缩</Button>
        <Button onClick={() => setShowMore(v => !v)}>{showMore ? '收起工具' : '更多工具'}</Button>
      </Space>
      {err ? <div className='mg1b' style={{ color: '#ff4d4f' }}>{err}</div> : null}
      <div className='pd1b font12'>源 JSON（编辑后下方树自动更新）</div>
      <EnhancedTextArea
        rows={7}
        className='mg1b'
        value={text}
        onChange={e => setText(e.target.value)}
        style={{ fontFamily: 'monospace' }}
        tools={['clear', 'copy', 'paste', 'pastePlain', 'timestamp', 'jsonFormat', 'jsonCompress']}
      />
      <div className='pd1b font12'>树形展示</div>
      {treeData.error
        ? <div className='mg1b' style={{ color: '#ff4d4f' }}>{treeData.error}</div>
        : <JsonTree data={treeData.data} defaultExpandDepth={2} />}
      {showMore
        ? (
          <div className='mg1t'>
            <Space wrap className='mg1b'>
              <EnhancedInput style={{ width: 220 }} value={path} onChange={e => setPath(e.target.value)} placeholder='JSONPath' />
              <Button onClick={doPath}>提取</Button>
              <Button onClick={() => { try { setOut(jsonToYaml(JSON.parse(text))); setErr('') } catch (e) { setErr(e.message) } }}>→YAML</Button>
              <Button onClick={() => { try { setOut(jsonToCsv(JSON.parse(text))); setErr('') } catch (e) { setErr(e.message) } }}>→CSV</Button>
            </Space>
            <div className='pd1b font12'>工具输出</div>
            <pre className='ops-live-out' style={{ maxHeight: 200 }}>{out}</pre>
          </div>
          )
        : null}
    </div>
  )
}

export function MultiDownloadTab () {
  const { selectedTabIds, listProps, tabs } = useOpsTabSelect()
  const [remotePath, setRemotePath] = useOpsState('dl.remotePath', '/var/log/app.log')
  const [localDir, setLocalDir] = useOpsState('dl.localDir', window.pre?.homeOrTmp || '')
  const [policy, setPolicy] = useOpsState('dl.policy', getRenamePolicySession())
  const [preview, setPreview] = useState([])

  const selected = useMemo(
    () => (tabs || []).filter(t => selectedTabIds.includes(t.id) && t.host),
    [tabs, selectedTabIds]
  )

  function buildItems () {
    return selected.map(t => ({
      host: t.host,
      title: t.title || t.host,
      tabId: t.id,
      fromPath: remotePath,
      toDir: localDir,
      fromFile: { name: remotePath.split(/[\\/]/).pop(), isDirectory: false }
    }))
  }

  function doPreview () {
    const items = buildItems()
    if (!items.length) return message.warning('请选择至少一台远程机器')
    if (!remotePath.trim() || !localDir.trim()) return message.warning('请填写远程路径和本地目录')
    const dups = findDuplicateNames(items)
    const applied = applyDownloadRename(items, policy)
    setPreview(applied.map(x => ({
      host: x.host,
      fromPath: x.fromPath,
      toPath: x.toPath,
      toName: x.toName
    })))
    if (dups.length) {
      message.info(`检测到 ${dups.length} 组重名，已按「${DOWNLOAD_RENAME_POLICIES.find(p => p.value === policy)?.label}」处理`)
    }
  }

  function enqueue () {
    const items = buildItems()
    if (!items.length) return message.warning('请选择机器')
    const dups = findDuplicateNames(items)
    const run = (pol) => {
      setRenamePolicySession(pol)
      setPolicy(pol)
      const applied = applyDownloadRename(items, pol)
      setPreview(applied.map(x => ({
        host: x.host,
        fromPath: x.fromPath,
        toPath: x.toPath,
        toName: x.toName
      })))
      window.store.addTransferList(applied.map(x => ({
        id: uid(),
        typeFrom: 'remote',
        typeTo: 'local',
        fromPath: x.fromPath,
        toPath: x.toPath,
        fromName: x.fromFile?.name || remotePath.split(/[\\/]/).pop(),
        toName: x.toName,
        host: x.host,
        title: x.title,
        tabId: x.tabId,
        fromFile: x.fromFile,
        size: 0,
        inited: false,
        percent: 0
      })))
      window.store.addOpsAuditLog?.({
        action: 'multi-download',
        detail: { count: applied.length, policy: pol, remotePath }
      })
      window.store.addQuickRunLog?.({
        category: 'download',
        name: '多机下载',
        params: { remotePath, localDir, policy, count: applied.length },
        host: applied.map(x => x.host).join(', '),
        startedAt: Date.now(),
        endedAt: Date.now(),
        durationMs: 0,
        success: true,
        result: { count: applied.length, targets: applied.slice(0, 10).map(x => `${x.host}:${x.fromPath} → ${x.toPath}`) },
        detail: { policy, remotePath, localDir }
      })
      message.success(`已加入传输队列 ${applied.length} 个`)
    }

    if (dups.length) {
      Modal.confirm({
        title: '检测到文件重名',
        width: 520,
        content: (
          <div>
            <div className='pd1b'>以下文件名在多台机器重复：</div>
            {dups.map(d => (
              <div key={d.name} className='mg1b'>
                <b>{d.name}</b>
                {d.items.map((it, i) => (
                  <div key={i} className='font12'>来自 {it.host}</div>
                ))}
              </div>
            ))}
            <div className='pd1b'>请选择处理方式：</div>
            <Radio.Group
              defaultValue={policy}
              onChange={e => setPolicy(e.target.value)}
            >
              <Space direction='vertical'>
                {DOWNLOAD_RENAME_POLICIES.map(p => (
                  <Radio key={p.value} value={p.value}>{p.label} — {p.tip}</Radio>
                ))}
              </Space>
            </Radio.Group>
          </div>
        ),
        okText: '应用到全部并下载',
        onOk: () => run(policy)
      })
    } else {
      run(policy)
    }
  }

  return (
    <div>
      <div className='pd1b font12'>从多台机器下载同一路径文件到本机；重名时可加主机后缀/序号/时间戳/目录结构</div>
      <OpsTabSelect listProps={listProps} />
      <PathField className='mg1b' tabId={selectedTabIds[0]} value={remotePath} onChange={setRemotePath} placeholder='远程文件路径' />
      <EnhancedInput className='mg1b' value={localDir} onChange={e => setLocalDir(e.target.value)} addonBefore='本地目录' />
      <Radio.Group className='mg1b' value={policy} onChange={e => { setPolicy(e.target.value); setRenamePolicySession(e.target.value) }}>
        <Space wrap>
          {DOWNLOAD_RENAME_POLICIES.map(p => (
            <Radio key={p.value} value={p.value}>{p.label}</Radio>
          ))}
        </Space>
      </Radio.Group>
      <Space className='mg1b'>
        <Button onClick={doPreview}>预览目标名</Button>
        <Button type='primary' onClick={enqueue}>加入下载队列</Button>
      </Space>
      {preview.length
        ? (
          <Table
            size='small'
            pagination={false}
            rowKey={(_, i) => i}
            dataSource={preview}
            columns={[
              { title: '主机', dataIndex: 'host', width: 140 },
              { title: '远程', dataIndex: 'fromPath', ellipsis: true },
              { title: '本地目标', dataIndex: 'toPath', ellipsis: true }
            ]}
          />
          )
        : null}
    </div>
  )
}

/**
 * Collect {{params.xxx}} placeholder names from code.
 */
export function extractParamsFromCode (code) {
  const names = new Set()
  const re = /\{\{\s*params\.([A-Za-z_][A-Za-z0-9_.]*)\s*\}\}/g
  let m
  while ((m = re.exec(String(code || '')))) names.add(m[1])
  return [...names]
}

function collectPlaybookParamDefs (pb) {
  const names = new Set()
  const defMap = {}
  for (const s of pb?.steps || []) {
    const src = s.type === 'command' ? s.command : s.code
    for (const n of extractParamsFromCode(src)) {
      names.add(n)
      if (defMap[n] == null && s.params?.[n] != null) defMap[n] = s.params[n]
    }
  }
  return { names: [...names], defMap }
}

const QUICK_LOG_CATEGORY = {
  preset: '预设',
  custom: '快捷操作',
  playbook: '脚本',
  curl: 'curl',
  code: '代码',
  rsync: 'rsync',
  download: '多机下载'
}

function QuickRunLogsPanel () {
  const logs = Array.isArray(window.store.opsQuickRunLogs) ? window.store.opsQuickRunLogs : []
  const [detailId, setDetailId] = useState('')
  const detail = logs.find(l => l.id === detailId) || null
  const fmt = ts => ts ? new Date(ts).toLocaleString() : '-'
  return (
    <div className='mg1t'>
      <div className='pd1b font12'>快捷操作日志（每次执行自动记录：名称 / 详细参数 / 开始结束时间 / 用时 / 返回结果 / 目标机器，本地持久化）</div>
      <Space className='mg1b'>
        <Button size='small' onClick={() => { setDetailId(''); window.store.clearQuickRunLogs?.(); message.success('已清空') }}>清空日志</Button>
        <Button
          size='small'
          onClick={() => {
            const out = logs.map(l => ({
              name: l.name,
              category: l.category,
              params: l.params,
              host: l.host,
              success: l.success,
              durationMs: l.durationMs,
              startedAt: fmt(l.startedAt),
              endedAt: fmt(l.endedAt),
              result: l.result,
              detail: l.detail
            }))
            navigator.clipboard?.writeText(JSON.stringify(out, null, 2))
            message.success('已复制全部日志')
          }}
        >
          复制全部
        </Button>
      </Space>
      <Table
        size='small'
        pagination={{
          pageSize: 10,
          showSizeChanger: true,
          pageSizeOptions: ['10', '20', '30', '50', '100'],
          showTotal: t => `共 ${t} 条`
        }}
        rowKey='id'
        dataSource={logs}
        locale={{ emptyText: '还没有快捷操作日志' }}
        columns={[
          { title: '操作', dataIndex: 'name', ellipsis: true },
          { title: '类型', width: 80, render: (_, r) => QUICK_LOG_CATEGORY[r.category] || r.category || '-' },
          { title: '开始时间', width: 155, render: (_, r) => fmt(r.startedAt) },
          { title: '用时', width: 90, render: (_, r) => r.durationMs != null ? `${r.durationMs} ms` : '-' },
          { title: '结果', width: 70, render: (_, r) => <Tag color={r.success ? 'success' : 'error'}>{r.success ? '成功' : '失败'}</Tag> },
          { title: '目标', dataIndex: 'host', ellipsis: true },
          {
            title: '操作',
            width: 110,
            render: (_, r) => <Button size='small' onClick={() => setDetailId(detailId === r.id ? '' : r.id)}>{detailId === r.id ? '收起' : '详情'}</Button>
          }
        ]}
      />
      {detail
        ? (
          <div>
            <Space className='mg1b'>
              <Button size='small' onClick={() => { navigator.clipboard?.writeText(JSON.stringify(detail, null, 2)); message.success('已复制详情') }}>复制</Button>
              <Button size='small' onClick={() => forwardDetailToJsonTool(JSON.stringify(detail, null, 2))}>转发到 JSON 工具</Button>
            </Space>
            <pre className='ops-live-out' style={{ maxHeight: 360 }}>{JSON.stringify(detail, null, 2)}</pre>
          </div>
          )
        : null}
    </div>
  )
}

function QuickActionsInner () {
  const { selectedTabIds, listProps } = useOpsTabSelect()
  const quick = Array.isArray(window.store.opsQuickActions) ? window.store.opsQuickActions : []
  const playbooks = listPlaybooks()
  const [running, setRunning] = useState('')
  const [dragId, setDragId] = useState('')
  const [dragOverId, setDragOverId] = useState('')
  const [editing, setEditing] = useState(null)
  const [form, setForm] = useState({ name: '', language: 'shell', code: '', paramsJson: '[]', execTarget: 'remote' })
  const [paramRows, setParamRows] = useState([])
  const [quickPending, setQuickPending] = useState(null)
  const [quickForm, setQuickForm] = useState({})
  const [selPresetId, setSelPresetId] = useOpsState('quick.preset', '')
  const [selPlaybookId, setSelPlaybookId] = useOpsState('quick.playbook', '')

  function addPreset (id) {
    const p = CODE_PRESETS.find(x => x.id === id)
    if (!p) return
    const list = quick.slice()
    list.push({ id: uid(), type: 'preset', refId: id, name: p.name })
    window.store.opsQuickActions = list
    message.success('已加入快捷操作')
  }

  function addPlaybook (id) {
    const pb = playbooks.find(x => x.id === id)
    if (!pb) return
    const list = quick.slice()
    list.push({ id: uid(), type: 'playbook', refId: id, name: pb.name })
    window.store.opsQuickActions = list
    message.success('已加入快捷操作')
  }

  function openNew () {
    setEditing({ id: '', type: 'custom' })
    setForm({ name: '', language: 'shell', code: '', paramsJson: '[]', execTarget: 'remote' })
    setParamRows([])
  }

  function initParamRows (item) {
    // 参数管理以「自动获取已保存的自定义参数」为准：打开编辑/新建时，
    // playbook 直接读取各步骤 step.params 中已保存的自定义参数（如 verify_xxx），
    // 不自动从代码文本识别 {{params.xxx}} 占位符；需要时点「从代码获取」手动补齐。
    if (item.type === 'playbook') {
      const pb = playbooks.find(x => x.id === item.refId)
      const defMap = {}
      const labelMap = {}
      const order = []
      for (const s of pb?.steps || []) {
        for (const [k, v] of Object.entries(s.params || {})) {
          if (!(k in defMap)) {
            defMap[k] = v
            labelMap[k] = ''
            order.push(k)
          }
        }
      }
      // 合并条目自身已保存的 label / 默认值（优先保留条目侧的自定义 label）
      for (const p of item.params || []) {
        if (!p?.key) continue
        if (p.key in defMap) {
          labelMap[p.key] = p.label || labelMap[p.key] || ''
          if (p.default !== undefined && p.default !== '') defMap[p.key] = p.default
        } else {
          defMap[p.key] = p.default ?? ''
          labelMap[p.key] = p.label || ''
          order.push(p.key)
        }
      }
      setParamRows(order.map(k => ({ key: k, label: labelMap[k], default: defMap[k] ?? '' })))
      return
    }
    const rows = (item.params || []).map(p => ({ key: p.key || '', label: p.label || '', default: p.default ?? '' }))
    setParamRows(rows)
  }

  function openEdit (item) {
    setEditing(item)
    setForm({
      name: item.name || '',
      language: item.language || 'shell',
      code: item.code || '',
      paramsJson: JSON.stringify(item.params || [], null, 2),
      execTarget: item.execTarget === 'local' ? 'local' : 'remote'
    })
    initParamRows(item)
  }

  function addParamRow () {
    setParamRows(rows => [...rows, { key: '', label: '', default: '' }])
  }

  function removeParamRow (i) {
    setParamRows(rows => rows.filter((_, idx) => idx !== i))
  }

  function updateParamRow (i, patch) {
    setParamRows(rows => rows.map((r, idx) => (idx === i ? { ...r, ...patch } : r)))
  }

  function syncParamsFromCode () {
    if (editing?.type === 'playbook') {
      const pb = playbooks.find(x => x.id === editing.refId)
      const { names, defMap } = collectPlaybookParamDefs(pb)
      const seen = new Set(paramRows.map(r => r.key))
      const rows = paramRows.slice()
      for (const n of names) {
        if (!seen.has(n)) {
          rows.push({ key: n, label: '', default: defMap[n] != null ? defMap[n] : '' })
          seen.add(n)
        }
      }
      setParamRows(rows)
      message.success(`已获取 ${names.length} 个步骤占位符参数`)
      return
    }
    const names = extractParamsFromCode(form.code)
    const seen = new Set(paramRows.map(r => r.key))
    const rows = paramRows.slice()
    for (const n of names) {
      if (!seen.has(n)) {
        rows.push({ key: n, label: '', default: '' })
        seen.add(n)
      }
    }
    setParamRows(rows)
    message.success(`已获取 ${names.length} 个代码占位符参数`)
  }

  function renderParamRows () {
    return (
      <div>
        <div className='pd1b'>
          <span className='font12'>参数（自动获取已保存的自定义参数，可添加 / 删除 / 改默认值；需要时可点「从代码获取」手动补齐 {'{{params.xxx}}'} 占位符；保存后执行时自动弹传参表单）</span>
          {paramRows.map((r, i) => (
            <div key={i} className='mg1t' style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <Input
                style={{ width: 150 }}
                placeholder='参数名 key'
                value={r.key}
                onChange={e => updateParamRow(i, { key: e.target.value })}
              />
              <Input
                style={{ width: 140 }}
                placeholder='标签 label（可选）'
                value={r.label}
                onChange={e => updateParamRow(i, { label: e.target.value })}
              />
              <Input
                placeholder='默认值 default（可选）'
                value={r.default}
                onChange={e => updateParamRow(i, { default: e.target.value })}
              />
              <Button size='small' icon={<DeleteOutlined />} onClick={() => removeParamRow(i)} />
            </div>
          ))}
          <Space className='mg1t'>
            <Button size='small' icon={<PlusOutlined />} onClick={addParamRow}>添加参数</Button>
            <Button size='small' onClick={syncParamsFromCode}>从代码获取</Button>
          </Space>
        </div>
      </div>
    )
  }

  function saveEdit () {
    if (!form.name.trim()) return message.warning('请填写名称')
    let params = []
    if (editing.type === 'custom') {
      if (!form.code.trim()) return message.warning('请填写代码')
      params = paramRows
        .filter(r => (r.key || '').trim())
        .map(r => ({ key: r.key.trim(), label: (r.label || '').trim(), default: r.default ?? '' }))
    } else if (editing.type === 'playbook') {
      params = paramRows
        .filter(r => (r.key || '').trim())
        .map(r => ({ key: r.key.trim(), label: (r.label || '').trim(), default: r.default ?? '' }))
      // 保存时将用户自定义参数（含新增 verify_xxx）写回 playbook 对应步骤的 step.params，
      // 保证编排脚本参数区与快捷操作参数管理数据一致
      const pb = playbooks.find(x => x.id === editing.refId)
      if (pb) {
        const defMap = {}
        for (const p of params) defMap[p.key] = p.default
        const steps = (pb.steps || []).map(s => {
          const src = s.type === 'command' ? s.command : s.code
          const used = extractParamsFromCode(src)
          const next = { ...(s.params || {}) }
          let changed = false
          // 同步已有 key 的默认值；弹窗中删除的参数行同步从步骤 params 移除
          for (const [k, v] of Object.entries(next)) {
            if (defMap[k] !== undefined) {
              if (v !== defMap[k]) {
                next[k] = defMap[k]
                changed = true
              }
            } else {
              delete next[k]
              changed = true
            }
          }
          // 新写入代码占位符对应步骤的自定义参数
          for (const n of used) {
            if (defMap[n] !== undefined && next[n] !== defMap[n]) {
              next[n] = defMap[n]
              changed = true
            }
          }
          return changed ? { ...s, params: next } : s
        })
        savePlaybook({ ...pb, steps })
      }
    }
    const list = quick.slice()
    if (editing.id) {
      const idx = list.findIndex(x => x.id === editing.id)
      if (idx >= 0) {
        list[idx] = editing.type === 'custom'
          ? { ...list[idx], name: form.name.trim(), language: form.language, code: form.code, params, execTarget: form.execTarget === 'local' ? 'local' : 'remote' }
          : (editing.type === 'playbook'
              ? { ...list[idx], name: form.name.trim(), params }
              : { ...list[idx], name: form.name.trim() })
      }
    } else {
      list.push({
        id: uid(),
        type: 'custom',
        name: form.name.trim(),
        language: form.language,
        code: form.code,
        params,
        execTarget: form.execTarget === 'local' ? 'local' : 'remote'
      })
    }
    window.store.opsQuickActions = list
    setEditing(null)
    message.success('已保存')
  }

  function collectItemParams (item) {
    if (item.type === 'preset') {
      const p = CODE_PRESETS.find(x => x.id === item.refId)
      return { defs: p?.params || [], source: p?.code || '' }
    }
    if (item.type === 'custom') {
      return { defs: item.params || [], source: item.code || '' }
    }
    const pb = playbooks.find(x => x.id === item.refId)
    const source = (pb?.steps || []).map(s => (s.type === 'command' ? s.command : s.code)).join('\n')
    // defs = 条目已保存参数 ∪ 各步骤 step.params 已保存自定义参数（条目侧优先，保留 label）
    const defMap = {}
    const labelMap = {}
    for (const p of item.params || []) {
      if (p?.key) {
        defMap[p.key] = p.default ?? ''
        labelMap[p.key] = p.label || ''
      }
    }
    for (const s of pb?.steps || []) {
      for (const [k, v] of Object.entries(s.params || {})) {
        if (defMap[k] === undefined) {
          defMap[k] = v
          labelMap[k] = ''
        }
      }
    }
    const defs = Object.entries(defMap).map(([key, def]) => ({ key, label: labelMap[key], default: def }))
    return { defs, source }
  }

  function needParams (item) {
    const { defs, source } = collectItemParams(item)
    const names = [...new Set([...extractParamsFromCode(source), ...(defs || []).map(d => d.key)])]
    return { names, defs: defs || [] }
  }

  async function doRunQuick (item, values) {
    if (item.type === 'preset') {
      const p = CODE_PRESETS.find(x => x.id === item.refId)
      if (!p) throw new Error('预设不存在')
      return runCodeOnTab({
        tabId: selectedTabIds[0],
        language: p.language,
        code: p.code,
        params: values,
        execTarget: p.execTarget === 'local' ? 'local' : 'remote'
      })
    }
    if (item.type === 'custom') {
      return runCodeOnTab({
        tabId: selectedTabIds[0],
        language: item.language,
        code: item.code,
        params: values,
        execTarget: item.execTarget === 'local' ? 'local' : 'remote'
      })
    }
    const pb = playbooks.find(x => x.id === item.refId)
    if (!pb) throw new Error('脚本不存在')
    const target = {
      ...pb,
      steps: (pb.steps || []).map(s => {
        const src = s.type === 'command' ? s.command : s.code
        const used = extractParamsFromCode(src)
        const params = { ...(s.params || {}) }
        let changed = false
        for (const n of used) {
          if (values && values[n] !== undefined) {
            params[n] = values[n]
            changed = true
          }
        }
        return changed ? { ...s, params } : s
      })
    }
    return runPlaybook(target, {
      tabIds: selectedTabIds,
      defaultTabId: selectedTabIds[0]
    })
  }

  async function runDirect (item, id, values) {
    setRunning(id)
    const startedAt = Date.now()
    const tab = (window.store.tabs || []).find(t => t.id === selectedTabIds[0])
    const host = item.type === 'playbook'
      ? selectedTabIds.join(',')
      : (tab?.host || tab?.title || selectedTabIds[0] || '本机')
    const presetRef = item.type === 'preset' ? CODE_PRESETS.find(x => x.id === item.refId) : null
    try {
      const r = await doRunQuick(item, values)
      const ok = item.type === 'playbook' ? !!r.success : !!r.success
      if (item.type === 'playbook') {
        message[ok ? 'success' : 'warning'](ok ? '脚本完成' : '脚本未全部成功')
      } else {
        message[ok ? 'success' : 'error'](ok ? `${item.name} 完成` : (r.raw_stderr || '失败'))
      }
      window.store.addQuickRunLog?.({
        category: item.type,
        name: item.name,
        params: values,
        host,
        startedAt,
        endedAt: Date.now(),
        durationMs: Date.now() - startedAt,
        success: ok,
        result: item.type === 'playbook'
          ? { success: r.success, failed: r.failed, total: r.total, results: (r.results || []).slice(0, 10) }
          : {
              output: r.output,
              raw_stdout: String(r.raw_stdout || '').slice(0, 500),
              raw_stderr: String(r.raw_stderr || '').slice(0, 500)
            },
        detail: item.type === 'playbook'
          ? { playbookId: item.refId, tabIds: selectedTabIds }
          : {
              code: String(item.code || presetRef?.code || '').slice(0, 1000),
              language: item.language || presetRef?.language || '',
              execTarget: item.execTarget || presetRef?.execTarget || 'remote'
            }
      })
      return r
    } catch (err) {
      window.store.addQuickRunLog?.({
        category: item.type,
        name: item.name,
        params: values,
        host,
        startedAt,
        endedAt: Date.now(),
        durationMs: Date.now() - startedAt,
        success: false,
        result: { stderr: String(err?.message || err).slice(0, 500) },
        detail: item.type === 'playbook'
          ? { playbookId: item.refId, tabIds: selectedTabIds }
          : {
              code: String(item.code || presetRef?.code || '').slice(0, 1000),
              language: item.language || presetRef?.language || '',
              execTarget: item.execTarget || presetRef?.execTarget || 'remote'
            }
      })
      message.error(String(err?.message || err))
      return null
    } finally {
      setRunning('')
    }
  }

  function requestRun (item, id) {
    if (item.type !== 'playbook' && !selectedTabIds[0]) return message.warning('请选择机器')
    if (item.type === 'playbook' && !selectedTabIds.length) return message.warning('请选择机器')
    const { names, defs } = needParams(item)
    const defMap = {}
    for (const d of defs) defMap[d.key] = d
    if (names.length) {
      const init = {}
      for (const n of names) init[n] = defMap[n]?.default ?? ''
      setQuickForm(init)
      setQuickPending({ id, item, names, defs })
      return
    }
    runDirect(item, id, {})
  }

  function runQuick (item) {
    requestRun(item, item.id)
  }

  function runPresetNow (p) {
    requestRun({
      type: 'preset',
      refId: p.id,
      name: p.name,
      language: p.language,
      code: p.code,
      params: p.params,
      execTarget: p.execTarget
    }, 'now:' + p.id)
  }

  function runPlaybookNow (pb) {
    requestRun({ type: 'playbook', refId: pb.id, name: pb.name }, 'now:' + pb.id)
  }

  function handleDragStart (e, id) {
    e.dataTransfer.setData('text/plain', id)
    setDragId(id)
  }

  function handleDragOver (e, id) {
    e.preventDefault()
    if (id !== dragOverId) setDragOverId(id)
  }

  function handleDrop (e, id) {
    e.preventDefault()
    const fromId = e.dataTransfer.getData('text/plain') || dragId
    setDragId('')
    setDragOverId('')
    if (!fromId || fromId === id) return
    const list = quick.slice()
    const fromIdx = list.findIndex(x => x.id === fromId)
    const toIdx = list.findIndex(x => x.id === id)
    if (fromIdx < 0 || toIdx < 0) return
    const [moved] = list.splice(fromIdx, 1)
    list.splice(toIdx, 0, moved)
    window.store.opsQuickActions = list
  }

  function clearDrag () {
    setDragId('')
    setDragOverId('')
  }

  return (
    <div>
      <div className='pd1b font12'>预设快捷入口：点击标签加入下方快捷列表，点 ▶ 立即执行；可新增自定义、编辑、拖拽排序（本地持久化）</div>
      <OpsTabSelect listProps={listProps} />
      <Space wrap className='mg1b'>
        <span>预设：</span>
        <Select
          style={{ width: 220 }}
          showSearch
          placeholder='搜索并选择预设'
          optionFilterProp='label'
          value={selPresetId || undefined}
          onChange={setSelPresetId}
          options={CODE_PRESETS.map(p => ({ value: p.id, label: p.name }))}
        />
        <Button
          size='small'
          disabled={!selPresetId}
          onClick={() => selPresetId && addPreset(selPresetId)}
        >
          加入
        </Button>
        <Button
          size='small'
          type='primary'
          icon={<PlayCircleOutlined />}
          disabled={!selPresetId}
          loading={running === 'now:' + selPresetId}
          onClick={() => { const p = CODE_PRESETS.find(x => x.id === selPresetId); if (p) runPresetNow(p) }}
        >
          立即执行
        </Button>
      </Space>
      <Space wrap className='mg1b'>
        <span>脚本：</span>
        <Select
          style={{ width: 220 }}
          showSearch
          placeholder={playbooks.length ? '搜索并选择脚本' : '暂无脚本'}
          optionFilterProp='label'
          value={selPlaybookId || undefined}
          onChange={setSelPlaybookId}
          options={playbooks.map(p => ({ value: p.id, label: p.name }))}
        />
        <Button
          size='small'
          disabled={!selPlaybookId}
          onClick={() => selPlaybookId && addPlaybook(selPlaybookId)}
        >
          加入
        </Button>
        <Button
          size='small'
          type='primary'
          icon={<PlayCircleOutlined />}
          disabled={!selPlaybookId}
          loading={running === 'now:' + selPlaybookId}
          onClick={() => { const p = playbooks.find(x => x.id === selPlaybookId); if (p) runPlaybookNow(p) }}
        >
          立即执行
        </Button>
        <Button size='small' type='dashed' icon={<PlusOutlined />} onClick={openNew}>新增自定义</Button>
      </Space>
      <Table
        size='small'
        pagination={false}
        rowKey='id'
        dataSource={quick}
        locale={{ emptyText: '还没有快捷操作，点上面按钮添加' }}
        columns={[
          {
            title: '#',
            width: 76,
            render: (_, r, i) => (
              <span
                draggable
                title='拖动调整顺序'
                style={{
                  cursor: 'grab',
                  userSelect: 'none',
                  color: dragOverId === r.id && dragId ? '#1677ff' : undefined
                }}
                onDragStart={e => handleDragStart(e, r.id)}
                onDragOver={e => handleDragOver(e, r.id)}
                onDrop={e => handleDrop(e, r.id)}
                onDragEnd={clearDrag}
              >
                <HolderOutlined /> {i + 1}
              </span>
            )
          },
          { title: '名称', dataIndex: 'name', ellipsis: true },
          {
            title: '类型',
            width: 90,
            render: (_, r) => r.type === 'preset' ? '预设' : (r.type === 'custom' ? '自定义' : '脚本')
          },
          {
            title: '操作',
            width: 230,
            render: (_, r) => (
              <Space>
                <Button type='primary' size='small' loading={running === r.id} onClick={() => runQuick(r)}>执行</Button>
                <Button size='small' onClick={() => openEdit(r)}>编辑</Button>
                <Button
                  size='small'
                  danger
                  onClick={() => {
                    window.store.opsQuickActions = quick.filter(x => x.id !== r.id)
                  }}
                >
                  移除
                </Button>
              </Space>
            )
          }
        ]}
      />
      <Modal
        open={!!editing}
        title={editing?.id ? '编辑快捷操作' : '新增自定义快捷操作'}
        width={640}
        onCancel={() => setEditing(null)}
        footer={(
          <Space>
            <Button onClick={() => setEditing(null)}>取消</Button>
            <Button type='primary' onClick={saveEdit}>保存</Button>
          </Space>
        )}
      >
        {editing
          ? (
            <div>
              <div className='pd1b'>
                <span className='font12'>名称</span>
                <EnhancedInput className='mg1t' value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} placeholder='快捷操作名称' />
              </div>
              {editing.type === 'custom'
                ? (
                  <>
                    <div className='pd1b'>
                      <span className='font12'>语言</span>
                      <div className='mg1t'>
                        <Select
                          style={{ width: 200 }}
                          value={form.language}
                          onChange={v => setForm({ ...form, language: v })}
                          options={CODE_LANGUAGES.map(l => ({ value: l.id, label: l.label }))}
                        />
                      </div>
                    </div>
                    <div className='pd1b'>
                      <span className='font12'>执行位置</span>
                      <div className='mg1t'>
                        <Select
                          style={{ width: 200 }}
                          value={form.execTarget}
                          onChange={v => setForm({ ...form, execTarget: v })}
                          options={[
                            { value: 'remote', label: '远程机器（选中的 tab）' },
                            { value: 'local', label: '本机（当前电脑）' }
                          ]}
                        />
                      </div>
                    </div>
                    <div className='pd1b'>
                      {renderParamRows()}
                    </div>
                    <div className='pd1b'>
                      <span className='font12'>代码（Shell 可用 {'{{params.xxx}}'}）</span>
                      <EnhancedTextArea className='mg1t' rows={8} value={form.code} onChange={e => setForm({ ...form, code: e.target.value })} style={{ fontFamily: 'monospace' }} />
                    </div>
                  </>
                  )
                : (editing.type === 'playbook'
                    ? (
                      <div>
                        <div className='font12'>类型：脚本（内容来自编排脚本）。可修改名称与传参默认值，内容在编排脚本模块中维护。</div>
                        <div className='mg1t'>
                          {renderParamRows()}
                        </div>
                      </div>
                      )
                    : (
                      <div className='font12'>类型：预设（内容来自内置预设脚本）。仅可修改名称，内容在对应模块中维护；执行时将自动识别内置预设中的 {'{{params.xxx}}'} 占位符并弹传参表单。</div>
                      ))}
            </div>
            )
          : null}
      </Modal>
      <Modal
        open={!!quickPending}
        title={`传参执行：${quickPending?.item?.name || ''}`}
        width={520}
        onCancel={() => setQuickPending(null)}
        footer={(
          <Space>
            <Button onClick={() => setQuickPending(null)}>取消</Button>
            <Button
              type='primary'
              onClick={() => {
                const q = quickPending
                const values = { ...quickForm }
                setQuickPending(null)
                runDirect(q.item, q.id, values)
              }}
            >
              传参并执行
            </Button>
          </Space>
        )}
      >
        {quickPending
          ? (
            <div>
              <div className='pd1b font12'>检测到 {quickPending.names.length} 个入参（{'{{params.xxx}}'} 占位符）：</div>
              {quickPending.names.map(n => {
                const def = quickPending.defs.find(d => d.key === n)
                return (
                  <div key={n} className='mg1b'>
                    <EnhancedInput
                      addonBefore={def?.label || n}
                      value={quickForm[n] ?? ''}
                      onChange={e => setQuickForm(prev => ({ ...prev, [n]: e.target.value }))}
                      placeholder={`参数 ${n}`}
                    />
                  </div>
                )
              })}
            </div>
            )
          : null}
      </Modal>
      <QuickRunLogsPanel />
    </div>
  )
}

export const QuickActionsTab = auto(QuickActionsInner)
