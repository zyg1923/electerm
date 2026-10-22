/**
 * Light-code hub: code node + playbook + curl generator + presets.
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
  Tabs,
  Tag,
  message
} from 'antd'
import { PlusOutlined } from '@ant-design/icons'
import Modal from '../common/modal'
import { OpsTabSelect, useOpsTabSelect } from './ops-tab-select'
import { EnhancedInput, EnhancedTextArea } from './input-tools'
import {
  CODE_LANGUAGES,
  CODE_PRESETS,
  detectDangerousCode,
  downloadTextFile,
  exportBatchCsv,
  retryFailedBatch,
  runCodeBatch,
  runCodeOnTab
} from './code-node-engine'
import { buildCurlCommand, buildOkHttpJava, CURL_METHODS, parseCurlCommand, parseOkHttpJava } from './curl-builder'
import {
  createEmptyPlaybook,
  createEmptyStep,
  listPlaybooks,
  removePlaybook,
  runPlaybook,
  savePlaybook,
  STEP_ON_FAIL
} from './playbook-engine'
import {
  JsonToolsTab,
  MultiDownloadTab,
  QuickActionsTab,
  RsyncTab,
  extractParamsFromCode,
  registerJsonToolTab
} from './light-code-extra'
import { execCmd } from '../terminal/terminal-apis'
import { auto } from 'manate/react'
import * as prettier from 'prettier/standalone'
import * as prettierPluginBabel from 'prettier/plugins/babel'
import * as prettierPluginEstree from 'prettier/plugins/estree'
import * as prettierPluginTypescript from 'prettier/plugins/typescript'
import * as prettierPluginPostcss from 'prettier/plugins/postcss'
import * as prettierPluginHtml from 'prettier/plugins/html'
import * as prettierPluginYaml from 'prettier/plugins/yaml'
import * as prettierPluginMarkdown from 'prettier/plugins/markdown'

function paramsFromPreset (preset, values) {
  const out = {}
  for (const p of preset.params || []) {
    out[p.key] = values[p.key] ?? p.default ?? ''
  }
  return out
}

function itemsToText (items) {
  return (items || [])
    .map(x => {
      const k = String(x.key || '').trim()
      if (!k) return ''
      const v = String(x.value ?? '')
      return v ? `${k}=${v}` : k
    })
    .filter(Boolean)
    .join('\n')
}

function textToItems (text) {
  return String(text || '')
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(Boolean)
    .map(l => {
      const idx = l.indexOf('=')
      if (idx < 0) return { key: l, value: '' }
      return { key: l.slice(0, idx).trim(), value: l.slice(idx + 1) }
    })
}

/**
 * prettier standalone parser mapping by code language id.
 * python / shell / lua have no official prettier parser:
 * python falls back to basic cleanup, others show unsupported hint.
 */
const PRETTIER_FORMATTERS = {
  javascript: { parser: 'babel', plugins: [prettierPluginBabel, prettierPluginEstree], label: 'JavaScript' },
  js: { parser: 'babel', plugins: [prettierPluginBabel, prettierPluginEstree], label: 'JavaScript' },
  jsx: { parser: 'babel', plugins: [prettierPluginBabel, prettierPluginEstree], label: 'JSX' },
  mjs: { parser: 'babel', plugins: [prettierPluginBabel, prettierPluginEstree], label: 'JavaScript' },
  cjs: { parser: 'babel', plugins: [prettierPluginBabel, prettierPluginEstree], label: 'JavaScript' },
  typescript: { parser: 'typescript', plugins: [prettierPluginTypescript, prettierPluginEstree], label: 'TypeScript' },
  ts: { parser: 'typescript', plugins: [prettierPluginTypescript, prettierPluginEstree], label: 'TypeScript' },
  tsx: { parser: 'typescript', plugins: [prettierPluginTypescript, prettierPluginEstree], label: 'TSX' },
  json: { parser: 'json', plugins: [prettierPluginBabel], label: 'JSON' },
  jsonc: { parser: 'json', plugins: [prettierPluginBabel], label: 'JSONC' },
  css: { parser: 'css', plugins: [prettierPluginPostcss], label: 'CSS' },
  less: { parser: 'less', plugins: [prettierPluginPostcss], label: 'Less' },
  scss: { parser: 'scss', plugins: [prettierPluginPostcss], label: 'SCSS' },
  html: { parser: 'html', plugins: [prettierPluginHtml], label: 'HTML' },
  vue: { parser: 'vue', plugins: [prettierPluginHtml], label: 'Vue' },
  yaml: { parser: 'yaml', plugins: [prettierPluginYaml], label: 'YAML' },
  yml: { parser: 'yaml', plugins: [prettierPluginYaml], label: 'YAML' },
  markdown: { parser: 'markdown', plugins: [prettierPluginMarkdown], label: 'Markdown' },
  md: { parser: 'markdown', plugins: [prettierPluginMarkdown], label: 'Markdown' }
}

/** Basic cleanup for languages without a prettier parser (python). */
function basicCleanCode (src) {
  const lines = String(src || '').split(/\r?\n/).map(l => l.replace(/[ \t]+$/g, ''))
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop()
  return lines.join('\n') + '\n'
}

function stepParamsToRows (params) {
  const p = params && typeof params === 'object' && !Array.isArray(params) ? params : {}
  return Object.keys(p).map(k => ({ key: k, value: p[k] != null ? String(p[k]) : '' }))
}

function rowsToStepParams (rows) {
  const out = {}
  for (const r of rows || []) {
    const k = String(r.key || '').trim()
    if (k) out[k] = String(r.value ?? '')
  }
  return out
}

/**
 * Apifox-style line editor: one key-value row per line, editable inline,
 * Enter on the last row appends a new row, each row removable.
 */
function KeyValueRows ({
  value = [],
  onChange,
  keyPlaceholder = 'Key',
  valuePlaceholder = 'Value',
  addLabel = '添加参数',
  valueWidth = 260
}) {
  // 半受控：本地 state 承载行数据，保证「添加参数」新增的空 key 行能立即显示；
  // 外部 value 回流时若与「本地已填写的非空行」一致（即来自本次编辑的受控回写），
  // 保留本地行（含空行），避免被对象化转换（rowsToStepParams 过滤空 key）覆盖导致新增行消失。
  const [rows, setRows] = useState(() => (Array.isArray(value) ? value : []))
  useEffect(() => {
    const ext = Array.isArray(value) ? value : []
    setRows(prev => {
      const prevFilled = prev.filter(r => String(r.key || '').trim())
      const same = prevFilled.length === ext.length &&
        prevFilled.every((r, i) => r.key === ext[i].key && r.value === ext[i].value)
      return same ? prev : ext
    })
  }, [value])
  function commit (next) {
    setRows(next)
    onChange(next)
  }
  function patch (i, patch) {
    const next = rows.slice()
    next[i] = { ...(next[i] || {}), ...patch }
    commit(next)
  }
  function removeRow (i) {
    commit(rows.filter((_, j) => j !== i))
  }
  function addRow () {
    commit([...rows, { key: '', value: '' }])
  }
  return (
    <div className='mg1b'>
      {rows.map((r, i) => (
        <Space key={i} className='mg1b' style={{ display: 'flex' }}>
          <Input
            style={{ width: 180 }}
            value={r.key || ''}
            placeholder={keyPlaceholder}
            onChange={e => patch(i, { key: e.target.value })}
            onPressEnter={i === rows.length - 1 ? addRow : undefined}
          />
          <Input
            style={{ width: valueWidth }}
            value={r.value ?? ''}
            placeholder={valuePlaceholder}
            onChange={e => patch(i, { value: e.target.value })}
            onPressEnter={i === rows.length - 1 ? addRow : undefined}
          />
          <Button size='small' onClick={() => removeRow(i)}>删</Button>
        </Space>
      ))}
      <Button size='small' type='dashed' icon={<PlusOutlined />} onClick={addRow}>{addLabel}</Button>
    </div>
  )
}

function CodeRunTab () {
  const { selectedTabIds, listProps } = useOpsTabSelect()
  const [language, setLanguage] = useOpsState('code.language', 'shell')
  const [code, setCode] = useOpsState('code.body', 'echo "{\\"ok\\": true, \\"host\\": \\"{{host}}\\"}"')
  const [paramsJson, setParamsJson] = useOpsState('code.paramsJson', '{\n  "url": "http://127.0.0.1:8080/health",\n  "timeout": 5\n}')
  const [workDir, setWorkDir] = useOpsState('code.workDir', '')
  const [timeoutMs, setTimeoutMs] = useOpsState('code.timeoutMs', 60)
  const [concurrency, setConcurrency] = useOpsState('code.concurrency', 3)
  const [execTarget, setExecTarget] = useOpsState('code.execTarget', 'remote')
  const [running, setRunning] = useState(false)
  const [result, setResult] = useState(null)
  const [batch, setBatch] = useState(null)

  function parseParams () {
    try {
      return JSON.parse(paramsJson || '{}')
    } catch (e) {
      throw new Error('params JSON 无效')
    }
  }

  async function runOne () {
    if (execTarget === 'remote' && !selectedTabIds.length) {
      return message.warning('请选择机器')
    }
    let params
    try {
      params = parseParams()
    } catch (e) {
      return message.warning(e.message)
    }
    const dangers = detectDangerousCode(code)
    if (dangers.length) {
      Modal.confirm({
        title: '检测到可能危险的命令',
        content: dangers.join('\n'),
        okText: '仍要执行',
        onOk: () => doRun(params, true)
      })
      return
    }
    await doRun(params, false)
  }

  async function doRun (params, skipDanger) {
    setRunning(true)
    setBatch(null)
    const startedAt = Date.now()
    try {
      if (execTarget === 'local' || selectedTabIds.length <= 1) {
        const targetTabId = execTarget === 'local' ? 'local' : selectedTabIds[0]
        const tab = (window.store.tabs || []).find(t => t.id === targetTabId)
        const r = await runCodeOnTab({
          tabId: targetTabId,
          language,
          code,
          params,
          workDir: workDir || undefined,
          timeoutMs: timeoutMs * 1000,
          skipDangerCheck: skipDanger,
          execTarget
        })
        setResult(r)
        window.store.addQuickRunLog?.({
          category: 'code',
          name: execTarget === 'local' ? '本机代码执行' : '代码执行',
          params,
          host: execTarget === 'local' ? '本机' : (tab?.host || tab?.title || targetTabId),
          startedAt,
          endedAt: Date.now(),
          durationMs: Date.now() - startedAt,
          success: r.success,
          result: {
            output: r.output,
            raw_stdout: String(r.raw_stdout || '').slice(0, 500),
            raw_stderr: String(r.raw_stderr || '').slice(0, 500)
          },
          detail: { code: code.slice(0, 1000), language, workDir: workDir || '', execTarget, timeoutMs: timeoutMs * 1000 }
        })
        message[r.success ? 'success' : 'error'](r.success ? '执行完成' : (r.raw_stderr || '执行失败'))
      } else {
        const b = await runCodeBatch({
          tabIds: selectedTabIds,
          language,
          code,
          params,
          workDir: workDir || undefined,
          timeoutMs: timeoutMs * 1000,
          concurrency,
          skipDangerCheck: skipDanger,
          execTarget: 'remote',
          onProgress: () => {}
        })
        setBatch(b)
        setResult(b.results?.[0] || null)
        window.store.addQuickRunLog?.({
          category: 'code',
          name: `批量执行 (${selectedTabIds.length})`,
          params,
          host: (b.results || []).map(x => x.host).filter(Boolean).join(', ') || selectedTabIds.join(','),
          startedAt,
          endedAt: Date.now(),
          durationMs: Date.now() - startedAt,
          success: b.failed === 0,
          result: { success: b.success, failed: b.failed, total: b.total, results: (b.results || []).slice(0, 10) },
          detail: { code: code.slice(0, 1000), language, workDir: workDir || '', execTarget: 'remote', timeoutMs: timeoutMs * 1000, concurrency }
        })
        message.info(`批量完成：成功 ${b.success} / 失败 ${b.failed}`)
      }
    } catch (err) {
      message.error(String(err?.message || err))
    } finally {
      setRunning(false)
    }
  }

  function loadPreset (id) {
    const p = CODE_PRESETS.find(x => x.id === id)
    if (!p) return
    setLanguage(p.language)
    setCode(p.code)
    const obj = {}
    for (const x of p.params || []) {
      obj[x.key] = x.default
    }
    setParamsJson(JSON.stringify(obj, null, 2))
    message.success('已加载预设: ' + p.name)
  }

  async function doFormatCode () {
    const src = String(code || '')
    if (!src.trim()) return
    // 1) 代码内容本身是合法 JSON → 直接用 JSON.stringify 格式化（不依赖语言选择）
    try {
      const obj = JSON.parse(src)
      setCode(JSON.stringify(obj, null, 2))
      message.success('代码已按 JSON 格式化')
      return
    } catch (e) { /* 非 JSON，继续按语言分派 */ }
    // 2) prettier 支持的语言 → 按语言类型选 parser 格式化
    const conf = PRETTIER_FORMATTERS[language]
    if (conf) {
      try {
        const out = await prettier.format(src, {
          parser: conf.parser,
          plugins: conf.plugins,
          semi: true,
          singleQuote: false,
          trailingComma: 'es5',
          printWidth: 100,
          tabWidth: 2
        })
        setCode(out)
        message.success(`代码已按 ${conf.label} 格式化`)
      } catch (err) {
        message.error(`格式化失败: ${String(err?.message || err).slice(0, 200)}`)
      }
      return
    }
    // 3) Python 无官方 prettier 插件 → 基础整理（去尾随空格、统一换行）
    if (language === 'python') {
      setCode(basicCleanCode(src))
      message.info('Python 暂无官方 prettier 插件，已做基础整理（去尾随空格/统一换行）')
      return
    }
    // 4) 其余语言（shell / lua 等）暂无格式化方案
    const label = CODE_LANGUAGES.find(x => x.id === language)?.label || language
    message.info(`暂不支持 ${label} 自动格式化（支持 JS/TS/JSON/CSS/HTML/YAML/Markdown；Python 为基础整理）`)
  }

  async function onRetryFailed () {
    if (!batch) return
    setRunning(true)
    try {
      const params = parseParams()
      const next = await retryFailedBatch(batch, {
        language,
        code,
        params,
        workDir: workDir || undefined,
        timeoutMs: timeoutMs * 1000,
        concurrency,
        execTarget: 'remote'
      })
      setBatch(next)
      message.info(`重试完成：成功 ${next.success} / 失败 ${next.failed}`)
    } catch (err) {
      message.error(String(err?.message || err))
    } finally {
      setRunning(false)
    }
  }

  return (
    <div>
      <OpsTabSelect listProps={listProps} />
      <Space wrap className='mg1b'>
        <Radio.Group value={execTarget} onChange={e => setExecTarget(e.target.value)}>
          <Radio.Button value='remote'>远程 SSH</Radio.Button>
          <Radio.Button value='local'>本机</Radio.Button>
        </Radio.Group>
        <Select
          style={{ width: 180 }}
          value={language}
          onChange={setLanguage}
          options={CODE_LANGUAGES.map(l => ({ value: l.id, label: l.label }))}
        />
        <Select
          style={{ width: 200 }}
          placeholder='加载预设脚本'
          allowClear
          onChange={v => v && loadPreset(v)}
          options={CODE_PRESETS.map(p => ({ value: p.id, label: p.name }))}
        />
        <Input
          style={{ width: 200 }}
          placeholder='工作目录 work_dir'
          value={workDir}
          onChange={e => setWorkDir(e.target.value)}
        />
        <span>超时(秒)</span>
        <InputNumber min={5} max={600} value={timeoutMs} onChange={v => setTimeoutMs(v || 60)} />
        <span>并发</span>
        <InputNumber min={1} max={10} value={concurrency} onChange={v => setConcurrency(v || 3)} />
        <Button type='primary' loading={running} onClick={runOne}>
          {execTarget === 'local'
            ? '本机执行'
            : (selectedTabIds.length > 1 ? `批量执行 (${selectedTabIds.length})` : '执行')}
        </Button>
        <Button onClick={doFormatCode}>格式化</Button>
      </Space>
      <div className='pd1b font12'>代码（Python/JS 用 ctx；Shell 可用 {'{{work_dir}}'} {'{{params.xxx}}'}）</div>
      <EnhancedTextArea
        rows={12}
        value={code}
        onChange={e => setCode(e.target.value)}
        className='mg1b'
        style={{ fontFamily: 'monospace' }}
      />
      <div className='pd1b font12'>params（JSON）</div>
      <EnhancedTextArea
        rows={4}
        value={paramsJson}
        onChange={e => setParamsJson(e.target.value)}
        className='mg1b'
        style={{ fontFamily: 'monospace' }}
        tools={['clear', 'copy', 'paste', 'pastePlain', 'timestamp', 'jsonFormat', 'jsonCompress']}
      />
      {batch
        ? (
          <div className='mg1b'>
            <Space className='mg1b'>
              <Tag color='blue'>批量 {batch.success}/{batch.total}</Tag>
              <Button size='small' disabled={!batch.failed} loading={running} onClick={onRetryFailed}>
                失败重试 ({batch.failed || 0})
              </Button>
              <Button
                size='small'
                onClick={() => {
                  downloadTextFile(`batch-${batch.batch_id || Date.now()}.csv`, exportBatchCsv(batch))
                  message.success('已导出 CSV')
                }}
              >
                导出 CSV
              </Button>
            </Space>
            <Table
              size='small'
              pagination={false}
              rowKey={(r, i) => r.tabId || i}
              dataSource={batch.results || []}
              columns={[
                { title: '主机', dataIndex: 'host', width: 140 },
                {
                  title: '结果',
                  width: 80,
                  render: (_, r) => r.success ? <Tag color='green'>成功</Tag> : <Tag color='red'>失败</Tag>
                },
                {
                  title: '输出',
                  ellipsis: true,
                  render: (_, r) => JSON.stringify(r.output || {})
                },
                { title: '错误', dataIndex: 'raw_stderr', ellipsis: true }
              ]}
            />
          </div>
          )
        : null}
      {result
        ? (
          <pre className='ops-live-out' style={{ maxHeight: 240, overflow: 'auto' }}>
            {JSON.stringify(result, null, 2)}
          </pre>
          )
        : null}
    </div>
  )
}

function PlaybookTabInner () {
  const { selectedTabIds, listProps } = useOpsTabSelect()
  const playbooks = listPlaybooks()
  const [currentId, setCurrentId] = useOpsState('playbook.currentId', playbooks[0]?.id || '')
  const current = useMemo(
    () => playbooks.find(p => p.id === currentId) || playbooks[0] || null,
    [playbooks, currentId]
  )
  const [draft, setDraft] = useState(null)
  const editing = draft || current
  const [running, setRunning] = useState(false)
  const [timeline, setTimeline] = useState([])
  const [pbPending, setPbPending] = useState(null)
  const [pbForm, setPbForm] = useState({})

  function ensureDraft () {
    if (draft) return draft
    const base = current ? JSON.parse(JSON.stringify(current)) : createEmptyPlaybook()
    setDraft(base)
    setCurrentId(base.id)
    return base
  }

  function patchDraft (fn) {
    const d = ensureDraft()
    const next = fn(JSON.parse(JSON.stringify(d)))
    setDraft(next)
  }

  function onSave () {
    const d = draft || current
    if (!d) return
    const saved = savePlaybook(d)
    setDraft(null)
    setCurrentId(saved.id)
    message.success('脚本已保存')
  }

  function onNew () {
    const pb = createEmptyPlaybook()
    savePlaybook(pb)
    setDraft(null)
    setCurrentId(pb.id)
  }

  function collectStepParams (pb) {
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

  function onRun () {
    const pb = draft || current
    if (!pb) return message.warning('没有脚本')
    if (!selectedTabIds.length) return message.warning('请选择机器')
    const { names, defMap } = collectStepParams(pb)
    if (names.length) {
      const init = {}
      for (const n of names) init[n] = defMap[n] ?? ''
      setPbForm(init)
      setPbPending({ names })
      return
    }
    runPlaybookNow(pb, {})
  }

  async function runPlaybookNow (pb, values) {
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
    setRunning(true)
    setTimeline([])
    const startedAt = Date.now()
    try {
      const r = await runPlaybook(target, {
        tabIds: selectedTabIds,
        defaultTabId: selectedTabIds[0],
        onStep: (entry) => {
          setTimeline(prev => {
            const next = prev.slice()
            const idx = next.findIndex(x => x.stepId === entry.stepId)
            if (idx >= 0) next[idx] = { ...next[idx], ...entry }
            else next.push(entry)
            return next
          })
        }
      })
      window.store.addQuickRunLog?.({
        category: 'playbook',
        name: `编排脚本：${target.name || target.id}`,
        params: (target.steps || []).map(s => ({ step: s.name || s.id, params: s.params || {} })),
        host: selectedTabIds.join(','),
        startedAt,
        endedAt: Date.now(),
        durationMs: Date.now() - startedAt,
        success: !!r.success,
        result: { success: r.success, failed: r.failed, total: r.total, results: (r.results || []).slice(0, 10) },
        detail: { steps: (target.steps || []).map(s => ({ name: s.name || s.id, type: s.type, code: String(s.code || '').slice(0, 500), params: s.params || {} })) }
      })
      message[r.success ? 'success' : 'warning'](r.success ? '脚本执行完成' : '脚本未全部成功')
    } catch (err) {
      window.store.addQuickRunLog?.({
        category: 'playbook',
        name: `编排脚本：${target.name || target.id}`,
        params: (target.steps || []).map(s => ({ step: s.name || s.id, params: s.params || {} })),
        host: selectedTabIds.join(','),
        startedAt,
        endedAt: Date.now(),
        durationMs: Date.now() - startedAt,
        success: false,
        result: { stderr: String(err?.message || err).slice(0, 500) },
        detail: { steps: (target.steps || []).map(s => ({ name: s.name || s.id, type: s.type, code: String(s.code || '').slice(0, 500), params: s.params || {} })) }
      })
      message.error(String(err?.message || err))
    } finally {
      setRunning(false)
    }
  }

  if (!editing) {
    return (
      <div>
        <Button type='primary' onClick={onNew}>新建脚本</Button>
      </div>
    )
  }

  return (
    <div>
      <OpsTabSelect listProps={listProps} />
      <Space wrap className='mg1b'>
        <Select
          style={{ width: 220 }}
          value={editing.id}
          onChange={id => {
            setDraft(null)
            setCurrentId(id)
          }}
          options={playbooks.map(p => ({ value: p.id, label: p.name }))}
        />
        <Button onClick={onNew}>新建</Button>
        <Button type='primary' onClick={onSave}>保存</Button>
        <Button
          danger
          onClick={() => {
            removePlaybook(editing.id)
            setDraft(null)
            setCurrentId(listPlaybooks()[0]?.id || '')
            message.success('已删除')
          }}
        >
          删除
        </Button>
        <Button type='primary' loading={running} onClick={onRun}>执行脚本</Button>
      </Space>
      <Input
        className='mg1b'
        value={editing.name}
        onChange={e => patchDraft(d => { d.name = e.target.value; return d })}
        placeholder='脚本名称'
      />
      <Input
        className='mg1b'
        value={editing.description || ''}
        onChange={e => patchDraft(d => { d.description = e.target.value; return d })}
        placeholder='描述'
      />
      {(editing.steps || []).map((step, i) => (
        <div key={step.id} className='mg1b' style={{ border: '1px solid rgba(127,127,127,.25)', padding: 8, borderRadius: 4 }}>
          <Space wrap className='mg1b'>
            <Input
              style={{ width: 160 }}
              value={step.name}
              onChange={e => patchDraft(d => { d.steps[i].name = e.target.value; return d })}
            />
            <Select
              style={{ width: 110 }}
              value={step.type}
              onChange={v => patchDraft(d => { d.steps[i].type = v; return d })}
              options={[
                { value: 'code', label: '代码节点' },
                { value: 'command', label: '命令' }
              ]}
            />
            {step.type === 'code'
              ? (
                <Select
                  style={{ width: 150 }}
                  value={step.language}
                  onChange={v => patchDraft(d => { d.steps[i].language = v; return d })}
                  options={CODE_LANGUAGES.map(l => ({ value: l.id, label: l.label }))}
                />
                )
              : null}
            <Select
              style={{ width: 140 }}
              value={step.onFail || 'stop'}
              onChange={v => patchDraft(d => { d.steps[i].onFail = v; return d })}
              options={STEP_ON_FAIL}
            />
            {step.onFail === 'retry'
              ? (
                <InputNumber
                  min={0}
                  max={5}
                  value={step.retries ?? 1}
                  onChange={v => patchDraft(d => { d.steps[i].retries = v; return d })}
                  addonBefore='重试'
                />
                )
              : null}
            <Button
              size='small'
              danger
              onClick={() => patchDraft(d => {
                d.steps = d.steps.filter((_, j) => j !== i)
                return d
              })}
            >
              删步骤
            </Button>
          </Space>
          <div className='font12 pd1b'>{step.type === 'command' ? '步骤命令' : '步骤内容/命令'}</div>
          <Input.TextArea
            rows={4}
            value={step.type === 'command' ? step.command : step.code}
            onChange={e => patchDraft(d => {
              if (d.steps[i].type === 'command') d.steps[i].command = e.target.value
              else d.steps[i].code = e.target.value
              return d
            })}
            style={{ fontFamily: 'monospace' }}
            placeholder={step.type === 'command' ? '远程命令' : '代码'}
          />
          <div className='font12 pd1t pd1b'>步骤参数（代码中写 {'{{params.参数名}}'} 自动注入，可添加/删除行）</div>
          <KeyValueRows
            value={stepParamsToRows(step.params)}
            onChange={rows => patchDraft(d => { d.steps[i].params = rowsToStepParams(rows); return d })}
            keyPlaceholder='参数名'
            valuePlaceholder='默认值'
            addLabel='添加参数'
            valueWidth={300}
          />
        </div>
      ))}
      <Button
        className='mg1b'
        onClick={() => patchDraft(d => {
          d.steps.push(createEmptyStep(d.steps.length + 1))
          return d
        })}
      >
        添加步骤
      </Button>
      {timeline.length
        ? (
          <Table
            size='small'
            pagination={false}
            rowKey='stepId'
            dataSource={timeline}
            columns={[
              { title: '步骤', dataIndex: 'name', width: 140 },
              {
                title: '状态',
                width: 90,
                render: (_, r) => {
                  if (r.status === 'running') return <Tag color='processing'>执行中</Tag>
                  if (r.success) return <Tag color='green'>成功</Tag>
                  if (r.status === 'error' || r.success === false) return <Tag color='red'>失败</Tag>
                  return <Tag>{r.status || '-'}</Tag>
                }
              },
              {
                title: '输出',
                ellipsis: true,
                render: (_, r) => r.result ? JSON.stringify(r.result.output || {}) : (r.error || '')
              }
            ]}
          />
          )
        : null}
      <Modal
        open={!!pbPending}
        title={`传参执行：${editing?.name || ''}`}
        width={520}
        onCancel={() => setPbPending(null)}
        footer={(
          <Space>
            <Button onClick={() => setPbPending(null)}>取消</Button>
            <Button
              type='primary'
              onClick={() => {
                const values = { ...pbForm }
                const pb0 = draft || current
                setPbPending(null)
                if (pb0) runPlaybookNow(pb0, values)
              }}
            >
              传参并执行
            </Button>
          </Space>
        )}
      >
        {pbPending
          ? (
            <div>
              <div className='pd1b font12'>检测到 {pbPending.names.length} 个入参（{'{{params.xxx}}'} 占位符）：</div>
              {pbPending.names.map(n => (
                <div key={n} className='mg1b'>
                  <EnhancedInput
                    addonBefore={n}
                    value={pbForm[n] ?? ''}
                    onChange={e => setPbForm(prev => ({ ...prev, [n]: e.target.value }))}
                    placeholder={`参数 ${n}`}
                  />
                </div>
              ))}
            </div>
            )
          : null}
      </Modal>
    </div>
  )
}

const PlaybookTab = auto(PlaybookTabInner)

function CurlTab () {
  const { selectedTabIds, listProps } = useOpsTabSelect()
  const [url, setUrl] = useOpsState('curl.url', 'http://127.0.0.1:8080/health')
  const [method, setMethod] = useOpsState('curl.method', 'GET')
  const [headers, setHeaders] = useOpsState('curl.headers', [{ key: 'Accept', value: 'application/json' }])
  const [params, setParams] = useOpsState('curl.params', [])
  const [body, setBody] = useOpsState('curl.body', '')
  const [bodyItems, setBodyItems] = useOpsState('curl.bodyItems', [])
  const [bodyType, setBodyType] = useOpsState('curl.bodyType', 'raw')
  const [timeout, setTimeoutSec] = useOpsState('curl.timeout', 30)
  const [timeoutOn, setTimeoutOn] = useOpsState('curl.timeoutOn', true)
  const [follow, setFollow] = useOpsState('curl.follow', true)
  const [cmd, setCmd] = useState('')
  const [okhttp, setOkhttp] = useState('')
  const [pasteBox, setPasteBox] = useState('')
  const [out, setOut] = useState('')
  const [running, setRunning] = useState(false)

  function formState () {
    let b = body
    if (bodyType === 'form' || bodyType === 'formdata') {
      b = itemsToText(bodyItems)
    }
    return { url, method, headers, params, body: b, bodyType, timeout: timeoutOn ? timeout : 0, followRedirect: follow }
  }

  function applyForm (f) {
    setUrl(f.url || '')
    setMethod(f.method || 'GET')
    setHeaders(f.headers?.length ? f.headers : [])
    setParams(f.params?.length ? f.params : [])
    setBody(f.body || '')
    setBodyType(f.bodyType || 'raw')
    if (f.bodyType === 'form' || f.bodyType === 'formdata') {
      setBodyItems(textToItems(f.body || ''))
    } else {
      setBodyItems([])
    }
    setTimeoutSec(f.timeout || 30)
    setTimeoutOn(!!f.timeout && f.timeout > 0)
    setFollow(f.followRedirect !== false)
  }

  function changeBodyType (t) {
    if ((t === 'form' || t === 'formdata') && bodyType !== 'form' && bodyType !== 'formdata') {
      setBodyItems(textToItems(body))
    } else if ((bodyType === 'form' || bodyType === 'formdata') && t !== 'form' && t !== 'formdata') {
      setBody(itemsToText(bodyItems))
    }
    setBodyType(t)
  }

  function refresh () {
    try {
      const c = buildCurlCommand(formState())
      setCmd(c)
      return c
    } catch (e) {
      setCmd('')
      message.warning(e.message)
      return ''
    }
  }

  function genOkHttp () {
    try {
      const code = buildOkHttpJava(formState())
      setOkhttp(code)
      message.success('已生成 OkHttp')
      return code
    } catch (e) {
      message.warning(e.message)
      return ''
    }
  }

  function parsePasteAsCurl () {
    try {
      const f = parseCurlCommand(pasteBox || cmd)
      applyForm(f)
      const c = buildCurlCommand({ ...f, followRedirect: f.followRedirect !== false })
      setCmd(c)
      message.success('已从 curl 解析到表单')
    } catch (e) {
      message.error(e.message)
    }
  }

  function parsePasteAsOkHttp () {
    try {
      const f = parseOkHttpJava(pasteBox || okhttp)
      applyForm(f)
      setCmd(buildCurlCommand({ ...f, followRedirect: true }))
      setOkhttp(buildOkHttpJava(f))
      message.success('已从 OkHttp 解析到表单 / curl')
    } catch (e) {
      message.error(e.message)
    }
  }

  async function runRemote () {
    let c = cmd
    let f
    try {
      f = formState()
      c = buildCurlCommand(f)
      setCmd(c)
    } catch (e) {
      return message.warning(e.message)
    }
    if (!selectedTabIds[0]) return message.warning('请选择机器')
    const tab = (window.store.tabs || []).find(t => t.id === selectedTabIds[0])
    const host = tab?.host || tab?.title || selectedTabIds[0]
    setRunning(true)
    const startedAt = Date.now()
    let logOk = false
    let logOut = ''
    let logErr = ''
    try {
      const r = await execCmd(selectedTabIds[0], c, (timeout + 5) * 1000, { silent: true })
      logOk = !(r?.stderr && !r?.stdout)
      logOut = String(r?.stdout || r?.out || '')
      logErr = String(r?.stderr || '')
      setOut(logOut + (logErr ? '\n' + logErr : ''))
      window.store.addOpsAuditLog?.({ action: 'curl-run', detail: { cmd: c } })
      window.store.addQuickRunLog?.({
        category: 'curl',
        name: 'curl 远程执行',
        params: {},
        host,
        link: f.url,
        startedAt,
        endedAt: Date.now(),
        durationMs: Date.now() - startedAt,
        success: logOk,
        result: { stdout: logOut.slice(0, 500), stderr: logErr.slice(0, 500) },
        detail: { cmd: c, method: f.method, url: f.url, headers: f.headers, params: f.params, bodyType: f.bodyType, timeout: f.timeout, followRedirect: f.followRedirect }
      })
      message.success('已在远程执行')
    } catch (err) {
      logErr = String(err?.message || err)
      window.store.addQuickRunLog?.({
        category: 'curl',
        name: 'curl 远程执行',
        params: {},
        host,
        link: f.url,
        startedAt,
        endedAt: Date.now(),
        durationMs: Date.now() - startedAt,
        success: false,
        result: { stderr: logErr.slice(0, 500) },
        detail: { cmd: c, method: f.method, url: f.url, headers: f.headers, params: f.params, bodyType: f.bodyType, timeout: f.timeout, followRedirect: f.followRedirect }
      })
      message.error(String(err?.message || err))
    } finally {
      setRunning(false)
    }
  }

  return (
    <div>
      <OpsTabSelect listProps={listProps} />
      <Space wrap className='mg1b'>
        <Select
          style={{ width: 110 }}
          value={method}
          onChange={setMethod}
          options={CURL_METHODS.map(m => ({ value: m, label: m }))}
        />
        <Input style={{ width: 360 }} value={url} onChange={e => setUrl(e.target.value)} placeholder='URL' />
        <Checkbox checked={timeoutOn} onChange={e => setTimeoutOn(e.target.checked)}>超时</Checkbox>
        {timeoutOn
          ? <InputNumber min={1} max={300} value={timeout} onChange={v => setTimeoutSec(v || 30)} addonBefore='秒' />
          : null}
        <Radio.Group value={follow} onChange={e => setFollow(e.target.value)}>
          <Radio value>跟随重定向</Radio>
          <Radio value={false}>不跟随</Radio>
        </Radio.Group>
      </Space>
      <div className='pd1b font12'>Params（URL 查询参数，自动拼接到请求地址）</div>
      <KeyValueRows value={params} onChange={setParams} keyPlaceholder='参数名' valuePlaceholder='参数值' addLabel='添加参数' />
      <div className='pd1b font12'>Headers</div>
      <KeyValueRows value={headers} onChange={setHeaders} keyPlaceholder='Header 名' valuePlaceholder='Header 值' addLabel='添加 Header' valueWidth={280} />
      <div className='pd1b font12'>Body</div>
      <Radio.Group className='mg1b' value={bodyType} onChange={e => changeBodyType(e.target.value)}>
        <Radio value='none'>none</Radio>
        <Radio value='raw'>raw</Radio>
        <Radio value='json'>json</Radio>
        <Radio value='form'>form (key=value)</Radio>
        <Radio value='formdata'>form-data (key=@文件)</Radio>
        <Radio value='binary'>binary (文件路径)</Radio>
      </Radio.Group>
      {bodyType === 'none'
        ? <div className='mg1b font12' style={{ opacity: 0.5 }}>不发送请求体</div>
        : bodyType === 'binary'
          ? <EnhancedInput className='mg1b' value={body} onChange={e => setBody(e.target.value)} placeholder='文件路径，如 /tmp/a.png' addonBefore='文件' />
          : bodyType === 'form' || bodyType === 'formdata'
            ? <KeyValueRows value={bodyItems} onChange={setBodyItems} keyPlaceholder='参数名' valuePlaceholder={bodyType === 'formdata' ? 'value 或 @文件路径' : '参数值'} addLabel='添加参数' />
            : bodyType === 'json'
              ? <EnhancedTextArea
                  rows={4}
                  className='mg1b'
                  value={body}
                  onChange={e => setBody(e.target.value)}
                  placeholder='JSON 文本'
                  style={{ fontFamily: 'monospace' }}
                  tools={['clear', 'copy', 'paste', 'pastePlain', 'timestamp', 'jsonFormat', 'jsonCompress']}
                />
              : <EnhancedTextArea
                  rows={4}
                  className='mg1b'
                  value={body}
                  onChange={e => setBody(e.target.value)}
                  placeholder='请求体文本'
                  style={{ fontFamily: 'monospace' }}
                />}
      <Space wrap className='mg1b'>
        <Button onClick={refresh}>生成 curl</Button>
        <Button
          onClick={() => {
            const c = refresh()
            if (c) {
              navigator.clipboard?.writeText(c)
              message.success('curl 已复制')
            }
          }}
        >
          复制 curl
        </Button>
        <Button onClick={genOkHttp}>生成 OkHttp</Button>
        <Button
          onClick={() => {
            const code = genOkHttp()
            if (code) {
              navigator.clipboard?.writeText(code)
              message.success('OkHttp 已复制')
            }
          }}
        >
          复制 OkHttp
        </Button>
        <Button type='primary' loading={running} onClick={runRemote}>远程执行</Button>
      </Space>
      <div className='pd1b font12'>curl 命令</div>
      <Input.TextArea rows={3} className='mg1b' value={cmd} onChange={e => setCmd(e.target.value)} style={{ fontFamily: 'monospace' }} />
      <div className='pd1b font12'>OkHttp (Java)</div>
      <Input.TextArea rows={8} className='mg1b' value={okhttp} onChange={e => setOkhttp(e.target.value)} style={{ fontFamily: 'monospace' }} />
      <div className='pd1b font12'>粘贴 curl 或 OkHttp 代码 → 反解析到表单</div>
      <Input.TextArea
        rows={4}
        className='mg1b'
        value={pasteBox}
        onChange={e => setPasteBox(e.target.value)}
        placeholder={'粘贴例如：\ncurl -X POST -H \'Content-Type: application/json\' -d \'{"a":1}\' http://...\n或 OkHttp Request.Builder().url("http://...")...'}
        style={{ fontFamily: 'monospace' }}
      />
      <Space className='mg1b'>
        <Button onClick={parsePasteAsCurl}>curl → 表单</Button>
        <Button onClick={parsePasteAsOkHttp}>OkHttp → 表单/curl</Button>
        <Button
          onClick={() => {
            try {
              const f = parseCurlCommand(pasteBox || cmd)
              const code = buildOkHttpJava(f)
              applyForm(f)
              setOkhttp(code)
              setCmd(buildCurlCommand({ ...f, followRedirect: f.followRedirect !== false }))
              message.success('curl → OkHttp 完成')
            } catch (e) {
              message.error(e.message)
            }
          }}
        >
          curl → OkHttp
        </Button>
      </Space>
      {out ? <pre className='ops-live-out' style={{ maxHeight: 200 }}>{out}</pre> : null}
    </div>
  )
}

function PresetTab () {
  const { selectedTabIds, listProps } = useOpsTabSelect()
  const [paramMap, setParamMap] = useState({})
  const [running, setRunning] = useState('')
  const [last, setLast] = useState(null)

  async function runPreset (preset) {
    if (!selectedTabIds[0]) return message.warning('请选择机器')
    const values = paramMap[preset.id] || {}
    const params = paramsFromPreset(preset, values)
    const tab = (window.store.tabs || []).find(t => t.id === selectedTabIds[0])
    const host = tab?.host || tab?.title || selectedTabIds[0]
    setRunning(preset.id)
    const startedAt = Date.now()
    try {
      const r = await runCodeOnTab({
        tabId: selectedTabIds[0],
        language: preset.language,
        code: preset.code,
        params,
        timeoutMs: 60000
      })
      setLast(r)
      window.store.addQuickRunLog?.({
        category: 'preset',
        name: `预设脚本：${preset.name}`,
        params,
        host,
        startedAt,
        endedAt: Date.now(),
        durationMs: Date.now() - startedAt,
        success: r.success,
        result: {
          output: r.output,
          raw_stdout: String(r.raw_stdout || '').slice(0, 500),
          raw_stderr: String(r.raw_stderr || '').slice(0, 500)
        },
        detail: { presetId: preset.id, code: preset.code.slice(0, 1000), language: preset.language }
      })
      message[r.success ? 'success' : 'error'](r.success ? '完成' : (r.raw_stderr || '失败'))
    } catch (err) {
      window.store.addQuickRunLog?.({
        category: 'preset',
        name: `预设脚本：${preset.name}`,
        params,
        host,
        startedAt,
        endedAt: Date.now(),
        durationMs: Date.now() - startedAt,
        success: false,
        result: { stderr: String(err?.message || err).slice(0, 500) },
        detail: { presetId: preset.id, code: preset.code.slice(0, 1000), language: preset.language }
      })
      message.error(String(err?.message || err))
    } finally {
      setRunning('')
    }
  }

  return (
    <div>
      <OpsTabSelect listProps={listProps} />
      {CODE_PRESETS.map(p => (
        <div key={p.id} className='mg1b' style={{ border: '1px solid rgba(127,127,127,.25)', padding: 8, borderRadius: 4 }}>
          <div className='bold'>{p.name}</div>
          <div className='font12 pd1b'>{p.desc} · {p.language}</div>
          <Space wrap className='mg1b'>
            {(p.params || []).map(param => (
              <EnhancedInput
                key={param.key}
                style={{ width: 240 }}
                addonBefore={param.label}
                value={(paramMap[p.id] || {})[param.key] ?? param.default}
                onChange={e => setParamMap(prev => ({
                  ...prev,
                  [p.id]: { ...(prev[p.id] || {}), [param.key]: e.target.value }
                }))}
              />
            ))}
            <Button type='primary' loading={running === p.id} onClick={() => runPreset(p)}>执行</Button>
          </Space>
        </div>
      ))}
      {last
        ? <pre className='ops-live-out' style={{ maxHeight: 200 }}>{JSON.stringify(last, null, 2)}</pre>
        : null}
    </div>
  )
}

export default auto(function LightCodePanel () {
  const [activeKey, setActiveKey] = useOpsState('light.tab', 'quick')
  useEffect(() => { registerJsonToolTab(setActiveKey) }, [])
  return (
    <Tabs
      size='small'
      activeKey={activeKey}
      onChange={setActiveKey}
      items={[
        { key: 'quick', label: '快捷操作', children: <QuickActionsTab /> },
        { key: 'code', label: '代码执行', children: <CodeRunTab /> },
        { key: 'playbook', label: '编排脚本', children: <PlaybookTab /> },
        { key: 'preset', label: '预设脚本', children: <PresetTab /> },
        { key: 'curl', label: 'curl 生成器', children: <CurlTab /> },
        { key: 'rsync', label: 'rsync 生成器', children: <RsyncTab /> },
        { key: 'download', label: '多机下载', children: <MultiDownloadTab /> },
        { key: 'json', label: 'JSON 工具', children: <JsonToolsTab /> }
      ]}
    />
  )
})
