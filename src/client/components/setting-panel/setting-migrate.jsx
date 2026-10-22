/**
 * Configure SQLite DB paths + ops UI config JSON path.
 * Changes are written to db-paths.json; DB paths take effect after restart.
 */

import { useEffect, useState } from 'react'
import { Button, Input, Space, Typography, Alert } from 'antd'
import { FolderOpenOutlined, ReloadOutlined, SaveOutlined, ImportOutlined } from '@ant-design/icons'
import { auto } from 'manate/react'
import message from '../common/message'
import {
  loadOpsUiConfigFromDisk,
  saveOpsUiConfigToDisk
} from '../ops/ops-ui-config'

const { Text } = Typography

function loadPaths () {
  try {
    return window.pre.runSync('getDbPaths') || {}
  } catch (e) {
    return {}
  }
}

function loadDefaults () {
  try {
    return window.pre.runSync('getDefaultDbPaths') || {}
  } catch (e) {
    return {}
  }
}

export default auto(function SettingMigrate () {
  const { store } = window
  const [mainPath, setMainPath] = useState('')
  const [dataPath, setDataPath] = useState('')
  const [opsJsonPath, setOpsJsonPath] = useState('')
  const [active, setActive] = useState({})
  const [defaults, setDefaults] = useState({})

  function refresh () {
    const cur = loadPaths()
    const def = loadDefaults()
    setActive(cur)
    setDefaults(def)
    setMainPath(cur.configuredMainDbPath || cur.mainDbPath || '')
    setDataPath(cur.configuredDataDbPath || cur.dataDbPath || '')
    setOpsJsonPath(cur.configuredOpsConfigJsonPath || cur.opsConfigJsonPath || '')
  }

  useEffect(() => {
    refresh()
  }, [])

  async function pickFile (which) {
    try {
      const isJson = which === 'opsJson'
      const res = await window.api.openDialog({
        title: which === 'main'
          ? '选择主库 electerm.db'
          : (which === 'data'
            ? '选择配置库 electerm_data.db'
            : '选择运维配置 JSON'),
        properties: ['openFile', 'promptToCreate'],
        filters: isJson
          ? [
            { name: 'JSON', extensions: ['json'] },
            { name: 'All', extensions: ['*'] }
          ]
          : [
            { name: 'SQLite', extensions: ['db'] },
            { name: 'All', extensions: ['*'] }
          ]
      })
      const file = Array.isArray(res) ? res[0] : null
      if (!file) return
      if (which === 'main') setMainPath(file)
      else if (which === 'data') setDataPath(file)
      else setOpsJsonPath(file)
    } catch (e) {
      message.error(e.message || String(e))
    }
  }

  function save (restartAfter) {
    try {
      const next = window.pre.runSync('setDbPaths', {
        mainDbPath: String(mainPath || '').trim(),
        dataDbPath: String(dataPath || '').trim(),
        opsConfigJsonPath: String(opsJsonPath || '').trim()
      })
      setActive(next || {})
      message.success(restartAfter ? '已保存，正在重启…' : '已保存（数据库路径需重启生效）')
      if (restartAfter) {
        setTimeout(() => store.restart?.(), 400)
      } else {
        refresh()
      }
    } catch (e) {
      message.error(e.message || String(e))
    }
  }

  function resetDefaults () {
    try {
      window.pre.runSync('setDbPaths', {
        mainDbPath: '',
        dataDbPath: '',
        opsConfigJsonPath: ''
      })
      message.success('已恢复默认路径，数据库路径重启后生效')
      refresh()
    } catch (e) {
      message.error(e.message || String(e))
    }
  }

  function exportOpsJson () {
    try {
      // ensure path saved first
      window.pre.runSync('setDbPaths', {
        mainDbPath: String(mainPath || '').trim(),
        dataDbPath: String(dataPath || '').trim(),
        opsConfigJsonPath: String(opsJsonPath || '').trim()
      })
      const r = saveOpsUiConfigToDisk()
      if (r?.ok) {
        message.success('已写入：' + (r.path || opsJsonPath))
        refresh()
      } else {
        message.error('写入失败')
      }
    } catch (e) {
      message.error(e.message || String(e))
    }
  }

  function importOpsJson () {
    try {
      window.pre.runSync('setDbPaths', {
        mainDbPath: String(mainPath || '').trim(),
        dataDbPath: String(dataPath || '').trim(),
        opsConfigJsonPath: String(opsJsonPath || '').trim()
      })
      const data = loadOpsUiConfigFromDisk()
      if (data) {
        message.success('已从 JSON 加载运维配置')
        refresh()
      } else {
        message.warning('文件不存在或为空')
      }
    } catch (e) {
      message.error(e.message || String(e))
    }
  }

  const engine = active.engine || 'sqlite'

  return (
    <div className='pd2 setting-migrate'>
      <Alert
        type='info'
        showIcon
        className='mg1b'
        message='数据库与运维配置 JSON 可分别指定路径'
        description={(
          <div>
            <div>主库 electerm.db：书签、历史、运维数据、localKv 等</div>
            <div>配置库 electerm_data.db：应用设置（userConfig）</div>
            <div>运维配置 JSON：运维中心布局/选项等（替代运维中心内导入导出）</div>
            <div className='mg1t'>改数据库路径并保存后需重启才会加载新文件。</div>
          </div>
        )}
      />

      <div className='mg2t'>
        <Text strong>主库路径（electerm.db）</Text>
        <Space.Compact className='width-100 mg1t' style={{ width: '100%' }}>
          <Input
            value={mainPath}
            onChange={e => setMainPath(e.target.value)}
            placeholder={defaults.mainDbPath || ''}
          />
          <Button icon={<FolderOpenOutlined />} onClick={() => pickFile('main')}>浏览</Button>
        </Space.Compact>
      </div>

      <div className='mg2t'>
        <Text strong>配置库路径（electerm_data.db）</Text>
        <Space.Compact className='width-100 mg1t' style={{ width: '100%' }}>
          <Input
            value={dataPath}
            onChange={e => setDataPath(e.target.value)}
            placeholder={defaults.dataDbPath || ''}
          />
          <Button icon={<FolderOpenOutlined />} onClick={() => pickFile('data')}>浏览</Button>
        </Space.Compact>
      </div>

      <div className='mg2t'>
        <Text strong>运维配置 JSON（ops-ui-config.json）</Text>
        <Space.Compact className='width-100 mg1t' style={{ width: '100%' }}>
          <Input
            value={opsJsonPath}
            onChange={e => setOpsJsonPath(e.target.value)}
            placeholder={defaults.opsConfigJsonPath || ''}
          />
          <Button icon={<FolderOpenOutlined />} onClick={() => pickFile('opsJson')}>浏览</Button>
        </Space.Compact>
        <Space wrap className='mg1t'>
          <Button icon={<SaveOutlined />} onClick={exportOpsJson}>写入当前配置到 JSON</Button>
          <Button icon={<ImportOutlined />} onClick={importOpsJson}>从 JSON 加载</Button>
        </Space>
      </div>

      <div className='mg2t'>
        <Space wrap>
          <Button type='primary' onClick={() => save(true)} icon={<ReloadOutlined />}>
            保存并重启
          </Button>
          <Button onClick={() => save(false)}>仅保存</Button>
          <Button onClick={resetDefaults}>恢复默认路径</Button>
        </Space>
      </div>

      <div className='mg3t font12'>
        <div>引擎：{engine}</div>
        <div>当前已加载主库：{active.mainDbPath || '-'}</div>
        <div>当前已加载配置库：{active.dataDbPath || '-'}</div>
        <div>运维配置 JSON：{active.opsConfigJsonPath || '-'}</div>
        <div>路径配置文件：{active.configFilePath || defaults.configFilePath || '-'}</div>
        <div className='mg1t'>
          说明：路径写在固定的 db-paths.json。加密密钥仍在默认用户目录的 storage-key.enc，换机时请一并拷贝。
        </div>
      </div>
    </div>
  )
})
