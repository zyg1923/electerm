/**
 * Export / package electerm DB files for sharing with others.
 */

const fs = require('fs')
const { resolve, basename, dirname } = require('path')
const { getResolvedDbPaths } = require('./db-paths-config')

function stamp () {
  const d = new Date()
  const p = n => String(n).padStart(2, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`
}

function safeCopy (src, dest) {
  if (!src || !fs.existsSync(src)) {
    return { ok: false, skipped: true, src }
  }
  fs.mkdirSync(dirname(dest), { recursive: true })
  fs.copyFileSync(src, dest)
  return { ok: true, src, dest, size: fs.statSync(dest).size }
}

/**
 * Copy active DB files into destDir/electerm-db-YYYYMMDD-HHMMSS/
 * @param {string} destDir
 * @param {object} [paths] from getDbPaths()
 */
function exportDbBackup (destDir, paths = {}) {
  if (!destDir || typeof destDir !== 'string') {
    throw new Error('请选择导出目录')
  }
  const resolved = {
    ...getResolvedDbPaths(),
    ...paths
  }
  const folder = resolve(destDir, `electerm-db-${stamp()}`)
  fs.mkdirSync(folder, { recursive: true })

  const copies = []
  const mainSrc = resolved.mainDbPath || resolved.configuredMainDbPath
  const dataSrc = resolved.dataDbPath || resolved.configuredDataDbPath
  const opsSrc = resolved.opsConfigJsonPath || resolved.configuredOpsConfigJsonPath
  const dbFolder = resolved.dbFolder

  if (mainSrc) {
    copies.push(safeCopy(mainSrc, resolve(folder, basename(mainSrc) || 'electerm.db')))
  }
  if (dataSrc) {
    copies.push(safeCopy(dataSrc, resolve(folder, basename(dataSrc) || 'electerm_data.db')))
  }
  if (opsSrc) {
    copies.push(safeCopy(opsSrc, resolve(folder, basename(opsSrc) || 'ops-ui-config.json')))
  }

  // NeDB / 额外文件：打包同目录下常见 electerm* 文件
  if (dbFolder && fs.existsSync(dbFolder)) {
    for (const name of fs.readdirSync(dbFolder)) {
      if (!/^electerm/i.test(name) && name !== 'local-kv.json' && name !== 'ops-ui-config.json') {
        continue
      }
      const src = resolve(dbFolder, name)
      const dest = resolve(folder, name)
      if (fs.existsSync(dest)) continue
      if (fs.statSync(src).isFile()) {
        copies.push(safeCopy(src, dest))
      }
    }
  }

  const readme = [
    'Electerm 数据库备份包',
    `导出时间: ${new Date().toLocaleString()}`,
    '',
    '给别人使用：',
    '1. 把本文件夹拷过去',
    '2. 对方打开「运维中心 → 运维工具 → 数据资产」',
    '3. 点「使用此备份」选择本文件夹（或其中的 .db），保存路径后重启',
    '',
    '也可在「设置 → 数据库路径」手动指定 electerm.db / electerm_data.db。',
    '',
    '文件列表：',
    ...copies.filter(c => c.ok).map(c => `- ${basename(c.dest)} (${c.size} bytes)`)
  ].join('\n')
  fs.writeFileSync(resolve(folder, 'README.txt'), readme, 'utf8')

  const okFiles = copies.filter(c => c.ok)
  if (!okFiles.length) {
    throw new Error('未找到可导出的数据库文件')
  }
  return {
    ok: true,
    folder,
    files: okFiles.map(c => ({ name: basename(c.dest), size: c.size }))
  }
}

module.exports = {
  exportDbBackup
}
