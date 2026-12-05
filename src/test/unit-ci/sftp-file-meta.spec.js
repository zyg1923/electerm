const { describe, it, before } = require('node:test')
const assert = require('node:assert/strict')

let meta

before(async () => {
  meta = await import('../../client/components/sftp/sftp-file-meta.js')
  meta.__resetMetaStoreForTest()
})

describe('sftp-file-meta', () => {
  it('builds stable meta keys', () => {
    const k1 = meta.buildMetaKey({ host: '10.0.0.1', type: 'remote', path: '/var/log/' })
    const k2 = meta.buildMetaKey({ host: '10.0.0.1', type: 'remote', path: '/var/log' })
    assert.equal(k1, k2)
    assert.equal(k1, '10.0.0.1::remote::/var/log')
    // 本地固定 host=local，且盘符小写
    const localKey = meta.buildMetaKey({ host: 'ssh.example', type: 'local', path: 'F:/win_folder/Videos' })
    assert.equal(localKey, 'local::local::f:/win_folder/Videos')
  })

  it('binds local file meta without remote tab host', () => {
    meta.__resetMetaStoreForTest()
    const file = {
      name: 'NVIDIA',
      type: 'local',
      path: 'F:/win_folder/Videos',
      fullPath: 'F:\\win_folder\\Videos\\NVIDIA',
      isDirectory: true
    }
    const key = meta.fileToMetaKey(file, { host: 'jms-server' })
    assert.equal(key, 'local::local::f:/win_folder/Videos/NVIDIA')
    meta.setFileMeta(key, { fields: { owner: 'ops' }, note: 'gpu box' })
    const again = meta.fileToMetaKey(file, { host: 'other-host' })
    assert.equal(again, key)
    assert.equal(meta.getFileMeta(again).fields.owner, 'ops')
  })

  it('migrates legacy local keys wrongly stored under remote host', () => {
    meta.__resetMetaStoreForTest()
    const legacy = 'jms-server::local::f:/win_folder/Videos/NVIDIA'
    meta.setFileMeta(legacy, { fields: { env: 'prod' }, color: '#ff4d4f' })
    const next = meta.getFileMeta('local::local::f:/win_folder/Videos/NVIDIA')
    assert.equal(next.fields.env, 'prod')
    assert.equal(next.color, '#ff4d4f')
  })

  it('stores icon tags note fields pin', () => {
    meta.__resetMetaStoreForTest()
    const key = meta.buildMetaKey({ host: '', type: 'local', path: 'C:/proj/logs' })
    meta.setFileMeta(key, {
      icon: '📋',
      tags: ['important', 'prod'],
      note: '## deploy\nowner: zhang',
      fields: { owner: '张三', env: 'prod' },
      pinned: true
    })
    const m = meta.getFileMeta(key)
    assert.equal(m.icon, '📋')
    assert.deepEqual(m.tags, ['important', 'prod'])
    assert.match(m.note, /deploy/)
    assert.equal(m.fields.owner, '张三')
    assert.equal(m.pinned, true)
  })

  it('tracks heat via access', () => {
    meta.__resetMetaStoreForTest()
    const key = meta.buildMetaKey({ host: 'h', type: 'remote', path: '/a' })
    for (let i = 0; i < 12; i++) meta.touchFileAccess(key)
    const m = meta.getFileMeta(key)
    assert.ok(m.accessCount >= 12)
    assert.ok(meta.heatLevel(m) >= 2)
  })

  it('filters by smart rules', () => {
    meta.__resetMetaStoreForTest()
    const files = [
      { name: 'a.conf', size: 10, isDirectory: false, type: 'local', path: '/', fullPath: '/a.conf' },
      { name: 'big.bin', size: 200 * 1024 * 1024, isDirectory: false, type: 'local', path: '/', fullPath: '/big.bin' },
      { name: 'old.txt', size: 1, modifyTime: Date.now() - 40 * 86400000, isDirectory: false, type: 'local', path: '/', fullPath: '/old.txt' },
      { name: 'new.txt', size: 1, modifyTime: Date.now() - 1 * 86400000, isDirectory: false, type: 'local', path: '/', fullPath: '/new.txt' }
    ]
    const conf = meta.filterFileList(files, { extIn: ['.conf'] })
    assert.equal(conf.length, 1)
    assert.equal(conf[0].name, 'a.conf')

    const big = meta.filterFileList(files, { minSize: 100 * 1024 * 1024 })
    assert.equal(big.length, 1)
    assert.equal(big[0].name, 'big.bin')

    const week = meta.filterFileList(files, { mtimeWithinDays: 7 })
    assert.ok(week.some(f => f.name === 'new.txt'))
    assert.ok(!week.some(f => f.name === 'old.txt'))
  })

  it('batch patches tags', () => {
    meta.__resetMetaStoreForTest()
    const k1 = meta.buildMetaKey({ host: 'h', type: 'remote', path: '/x' })
    const k2 = meta.buildMetaKey({ host: 'h', type: 'remote', path: '/y' })
    meta.batchPatchMeta([k1, k2], { mergeTags: ['pending'], pinned: true })
    assert.ok(meta.getFileMeta(k1).tags.includes('pending'))
    assert.equal(meta.getFileMeta(k2).pinned, true)
  })

  it('detects lang / image hints', () => {
    assert.equal(meta.detectLangIcon('app.ts').lang, 'TS')
    assert.equal(meta.isImageName('cover.png'), true)
    assert.equal(meta.isImageName('a.txt'), false)
  })

  it('lists pinned metas for host', () => {
    meta.__resetMetaStoreForTest()
    const k = meta.buildMetaKey({ host: 'srv', type: 'remote', path: '/opt/deploy' })
    meta.setFileMeta(k, { pinned: true, icon: '🚀' })
    const list = meta.listPinnedMetas('srv', 'remote')
    assert.equal(list.length, 1)
    assert.equal(list[0].path, '/opt/deploy')
  })

  it('parses free hex/rgb and legacy color ids', () => {
    assert.equal(meta.parseColor('#f00').hex, '#ff0000')
    assert.equal(meta.parseColor('rgb(82, 196, 26)').hex, '#52c41a')
    assert.equal(meta.normalizeColorInput('red'), '#ff4d4f')
    assert.equal(meta.normalizeColorInput(''), '')
  })

  it('normalizes color and sortWeight on save', () => {
    meta.__resetMetaStoreForTest()
    const key = meta.buildMetaKey({ host: 'h', type: 'remote', path: '/c' })
    meta.setFileMeta(key, { color: 'rgb(255,0,0)', sortWeight: '10' })
    const m = meta.getFileMeta(key)
    assert.equal(m.color, '#ff0000')
    assert.equal(m.sortWeight, 10)
  })

  it('unified q searches name and metadata', () => {
    meta.__resetMetaStoreForTest()
    const metaMap = {
      '/a.log': { note: 'prod only', tags: ['important'], color: 'red', fields: { owner: '张三' } },
      '/b.log': { note: '', tags: [], color: '' }
    }
    const files = [
      { name: 'a.log', type: 'local', path: '/', fullPath: '/a.log' },
      { name: 'b.log', type: 'local', path: '/', fullPath: '/b.log' }
    ]
    const getMeta = (f) => metaMap[f.fullPath] || {}
    assert.equal(meta.filterFileList(files, { q: 'prod' }, getMeta).length, 1)
    assert.equal(meta.filterFileList(files, { q: '张三' }, getMeta)[0].name, 'a.log')
    assert.equal(meta.filterFileList(files, { q: '重要' }, getMeta)[0].name, 'a.log')
    assert.equal(meta.filterFileList(files, { q: 'a.log' }, getMeta)[0].name, 'a.log')
    assert.equal(meta.filterFileList(files, { q: 'nope' }, getMeta).length, 0)
  })

  it('filters by custom fields key/value', () => {
    meta.__resetMetaStoreForTest()
    const metaMap = {
      '/a.log': { fields: { owner: '张三', env: 'prod' } },
      '/b.log': { fields: { owner: '李四', env: 'dev' } },
      '/c.log': { fields: {} }
    }
    const files = [
      { name: 'a.log', type: 'local', path: '/', fullPath: '/a.log' },
      { name: 'b.log', type: 'local', path: '/', fullPath: '/b.log' },
      { name: 'c.log', type: 'local', path: '/', fullPath: '/c.log' }
    ]
    const getMeta = (f) => metaMap[f.fullPath] || {}
    assert.equal(meta.filterFileList(files, { field: '张三' }, getMeta).length, 1)
    assert.equal(meta.filterFileList(files, { field: 'owner' }, getMeta).length, 2)
    assert.equal(meta.filterFileList(files, { field: 'owner:张' }, getMeta)[0].name, 'a.log')
    assert.equal(meta.filterFileList(files, { field: 'env=dev' }, getMeta)[0].name, 'b.log')
    assert.equal(meta.filterFileList(files, { field: 'nope' }, getMeta).length, 0)
  })

  it('filters with AND across q/tag/color', () => {
    meta.__resetMetaStoreForTest()
    const metaMap = {
      '/a.log': { note: 'prod only', tags: ['important'], color: 'red' },
      '/b.log': { note: '', tags: [], color: '' }
    }
    const files = [
      { name: 'a.log', type: 'local', path: '/', fullPath: '/a.log' },
      { name: 'b.log', type: 'local', path: '/', fullPath: '/b.log' }
    ]
    const getMeta = (f) => metaMap[f.fullPath] || {}
    const hit = meta.filterFileList(files, {
      q: 'prod',
      tagIn: ['important'],
      color: '#ff4d4f'
    }, getMeta)
    assert.equal(hit.length, 1)
    assert.equal(hit[0].name, 'a.log')
    const miss = meta.filterFileList(files, {
      q: 'a',
      color: 'blue'
    }, getMeta)
    assert.equal(miss.length, 0)
  })

  it('sorts pin → weight → hue', () => {
    const rows = [
      { name: '普通绿', meta: { pinned: false, color: '#52c41a' } },
      { name: '置顶绿', meta: { pinned: true, color: '#52c41a' } },
      { name: '普通红', meta: { pinned: false, color: '#ff4d4f' } },
      { name: '置顶红', meta: { pinned: true, color: '#ff4d4f' } },
      { name: '权重先', meta: { pinned: false, color: '#52c41a', sortWeight: 1 } },
      { name: '权重后', meta: { pinned: false, color: '#ff4d4f', sortWeight: 9 } }
    ]
    rows.sort((a, b) => meta.comparePinThenColor(a.meta, b.meta, a.name, b.name))
    assert.deepEqual(rows.map(r => r.name), [
      '置顶红', '置顶绿', '权重先', '权重后', '普通红', '普通绿'
    ])
  })
})
