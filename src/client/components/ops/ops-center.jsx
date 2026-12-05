/**
 * Ops Center main modal — full module hub
 */

import { lazy, Suspense, useEffect, useRef } from 'react'
import { Tabs, Spin, Button } from 'antd'
import { auto } from 'manate/react'
import { ot } from './ops-i18n'
import { refsStatic } from '../common/ref'
import FloatWindow from '../common/float-window'
import { isStandaloneOpsWindow } from '../../common/standalone-ops'
import { loadOpsUiConfigFromDisk } from './ops-ui-config'
import './ops-center.styl'

const LightCodePanel = lazy(() => import('./light-code-panel'))
const DiaryPanel = lazy(() => import('./ops-diary-panel'))
const DistributePanel = lazy(() => import('./distribute-panel'))
const RollingPanel = lazy(() => import('./rolling-panel'))
const RelayPanel = lazy(() => import('./relay-panel'))
const ConfigDiffPanel = lazy(() => import('./config-diff-panel'))
const ApprovalPanel = lazy(() => import('./approval-panel'))
const HistoryPanel = lazy(() => import('./history-panel'))
const CommandCenterPanel = lazy(() => import('./command-center-panel'))
const MachineStatusPanel = lazy(() => import('./machine-status-panel'))
const DockerPanel = lazy(() => import('./docker-panel'))
const WizardsPanel = lazy(() => import('./wizards-panel'))
const CronPanel = lazy(() => import('./cron-panel'))
const ToolsPanel = lazy(() => import('./tools-panel'))
const FileEditorPanel = lazy(() => import('./file-editor-panel'))
const CachePanel = lazy(() => import('./cache-panel'))

function defaultLayout () {
  const viewH = Math.max(420, Math.min(760, window.innerHeight - 96))
  return {
    width: Math.min(1100, window.innerWidth - 48),
    height: viewH,
    left: null,
    top: null,
    diaryCalWidth: 420
  }
}

function OpsTabs () {
  const store = window.store
  const active = store.opsCenterTab || 'commands'
  // Only mount tabs the user has opened; keep them for smooth re-switch.
  // Building every panel's children on each render made ops center feel sticky.
  const visitedRef = useRef(new Set([active]))
  visitedRef.current.add(active)

  const defs = [
    { key: 'commands', label: '快捷命令', node: <CommandCenterPanel /> },
    { key: 'lightCode', label: '轻代码/编排', node: <LightCodePanel /> },
    { key: 'diary', label: '运维日志', node: <DiaryPanel /> },
    { key: 'editor', label: '文件编辑', node: <FileEditorPanel request={store.opsFileEditRequest} /> },
    { key: 'status', label: '机器状态', node: <MachineStatusPanel /> },
    { key: 'docker', label: ot('docker'), node: <DockerPanel /> },
    { key: 'distribute', label: ot('distribute'), node: <DistributePanel /> },
    { key: 'rolling', label: ot('rollingExec'), node: <RollingPanel /> },
    { key: 'relay', label: ot('relayTransfer'), node: <RelayPanel /> },
    { key: 'configDiff', label: ot('configDiff'), node: <ConfigDiffPanel /> },
    { key: 'wizards', label: '小白向导', node: <WizardsPanel /> },
    { key: 'tools', label: '运维工具', node: <ToolsPanel /> },
    { key: 'cron', label: ot('cron'), node: <CronPanel /> },
    { key: 'approval', label: ot('approval'), node: <ApprovalPanel /> },
    { key: 'cache', label: '缓存', node: <CachePanel /> },
    { key: 'history', label: ot('history'), node: <HistoryPanel /> }
  ]

  const items = defs.map(d => ({
    key: d.key,
    label: d.label,
    children: visitedRef.current.has(d.key) ? d.node : null
  }))

  return (
    <Suspense fallback={<div className='aligncenter pd3'><Spin /></div>}>
      <Tabs
        activeKey={active}
        onChange={key => store.setOpsCenterTab(key)}
        items={items}
        tabPosition='top'
        size='small'
      />
    </Suspense>
  )
}

export default auto(function OpsCenter () {
  const store = window.store
  const standalone = isStandaloneOpsWindow()
  const visible = standalone || store.opsCenterVisible

  useEffect(() => {
    refsStatic.add('ops-center', {
      open: (tab) => store.openOpsCenter(tab),
      close: () => store.closeOpsCenter()
    })
    store.loadOpsData?.().catch(err => console.error('loadOpsData', err))
    // Prefer disk JSON when configured (Settings → 数据库路径)
    try { loadOpsUiConfigFromDisk() } catch (e) {}
    if (standalone) {
      store.opsCenterVisible = true
      document.title = '运维中心'
      window.pre?.ipcOnEvent?.('ops-window-tab', (_e, tab) => {
        if (tab) store.setOpsCenterTab(tab)
      })
    }
  }, [])

  if (!visible) {
    return null
  }

  const layout = {
    ...defaultLayout(),
    ...(store.opsUiState?.opsCenterLayout || {})
  }

  if (standalone) {
    return (
      <div className='ops-center-modal ops-center-standalone'>
        <div className='ops-center-standalone-header'>
          <div className='ops-center-standalone-title'>
            {ot('opsCenter')}
            <span className='ops-center-standalone-hint'>Alt+Tab 可切换 · 日志与主窗口同步</span>
          </div>
          <div className='ops-center-standalone-actions'>
            <Button
              size='small'
              type='text'
              onClick={() => store.closeOpsCenter()}
            >
              关闭
            </Button>
          </div>
        </div>
        <div className='ops-center-standalone-body'>
          <OpsTabs />
        </div>
      </div>
    )
  }

  return (
    <FloatWindow
      open={visible}
      title={ot('opsCenter')}
      onClose={() => store.closeOpsCenter()}
      width={layout.width}
      height={layout.height}
      left={layout.left}
      top={layout.top}
      zIndex={5200}
      revealKey={store.opsCenterReveal}
      className='ops-center-modal'
      resizable
      onLayoutChange={(next) => store.setOpsCenterLayout(next)}
    >
      <OpsTabs />
    </FloatWindow>
  )
})
