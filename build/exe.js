/**
 * Build a Windows installer EXE (NSIS).
 * Flow: pack (work/app) → fetch Electron native prebuilds → electron-builder
 *
 * Avoids requiring Visual Studio by default (npmRebuild=false + prebuild-install).
 * Force native rebuild (needs VS Build Tools): set EXE_REBUILD=1
 * Skip pack if work/app already ready: set EXE_SKIP_PACK=1
 *
 * Usage:
 *   node build/exe.js
 *   build\exe.cmd
 *
 * Output:
 *   dist\electerm-<version>-win-x64-installer.exe
 */

const { execSync } = require('child_process')
const { resolve } = require('path')
const {
  existsSync,
  readdirSync,
  writeFileSync
} = require('fs')
const os = require('os')
const { prepareNativeModules } = require('./prepare-native')

const root = resolve(__dirname, '..')
const forceRebuild = process.env.EXE_REBUILD === '1'
const skipPack = process.env.EXE_SKIP_PACK === '1'

function run (label, cmd, opts = {}) {
  console.log(`\n[exe] === ${label} ===\n$ ${cmd}`)
  execSync(cmd, {
    cwd: root,
    stdio: 'inherit',
    env: process.env,
    windowsHide: true,
    ...opts
  })
}

function getElectronVersion () {
  try {
    return require(resolve(root, 'node_modules/electron/package.json')).version
  } catch (e) {
    return '42.8.1'
  }
}

if (os.platform() !== 'win32') {
  console.error('[exe] Windows only')
  process.exit(1)
}

const version = require(resolve(root, 'package.json')).version
const electronVer = getElectronVersion()
const builder = resolve(root, 'node_modules/.bin/electron-builder.cmd')
const builderJs = resolve(root, 'node_modules/electron-builder/cli.js')
const builderCmd = existsSync(builder)
  ? `"${builder}"`
  : `node "${builderJs}"`

console.log('[exe] build Windows NSIS installer…')
console.log(`[exe] electron=${electronVer} rebuild=${forceRebuild ? 'yes' : 'no (prebuild)'}`)

if (skipPack) {
  console.log('[exe] EXE_SKIP_PACK=1 — skip pack')
} else {
  run('prepare work/app (pack)', 'node build/pack.js')
}

const installSrcPath = resolve(root, 'work/app/lib/install-src.js')
writeFileSync(installSrcPath, "module.exports = 'win-x64-installer.exe'\n")

if (!forceRebuild) {
  prepareNativeModules(electronVer)
}

const config = existsSync(resolve(root, 'electron-builder.json'))
  ? 'electron-builder.json'
  : 'build/electron-builder.json'

const rebuildFlag = forceRebuild
  ? '-c.npmRebuild=true'
  : '-c.npmRebuild=false'

// Reuse local node_modules/electron/dist (no GitHub download) when present.
// electron-builder.json publish channel uses ${env.WORKFLOW_NAME}; define it
// locally and disable publishing so a local build never needs CI env.
const localElectronDist = resolve(root, 'node_modules/electron/dist')
const electronDistFlags = existsSync(resolve(localElectronDist, 'electron.exe'))
  ? `-c.electronDist=node_modules/electron/dist -c.electronVersion=${electronVer}`
  : ''
process.env.WORKFLOW_NAME = process.env.WORKFLOW_NAME || 'local'

try {
  run(
    'electron-builder nsis',
    `${builderCmd} --win nsis --publish never --config ${config} ${rebuildFlag} ${electronDistFlags}`
  )
} catch (e) {
  if (forceRebuild) throw e
  console.error('\n[exe] build failed. If error mentions Visual Studio / node-gyp:')
  console.error('  1) Install "Visual Studio Build Tools" + Desktop C++ workload, then:')
  console.error('       set EXE_REBUILD=1 && build\\exe.cmd')
  console.error('  2) Or retry with prebuilds (default): build\\exe.cmd')
  throw e
}

const dist = resolve(root, 'dist')
const winUnpacked = resolve(dist, 'win-unpacked')
const portableZip = resolve(dist, 'electerm-portable-with-data.zip')

console.log('\n========================================')
console.log('[exe] 完成 — 产物位置')
console.log('========================================')
console.log('')
console.log('【完整安装包 · NSIS】')
if (existsSync(dist)) {
  const exes = readdirSync(dist).filter(n => /\.exe$/i.test(n))
  if (exes.length) {
    for (const name of exes) {
      console.log(`  ✓ ${resolve(dist, name)}`)
    }
  } else {
    console.log(`  · 期望: ${resolve(dist, `electerm-${version}-win-x64-installer.exe`)}`)
  }
} else {
  console.log('  ✗ dist 目录不存在')
}
console.log('')
console.log('【便携版 · 未打包目录】')
console.log(`  ${winUnpacked}`)
console.log(`  ${existsSync(resolve(winUnpacked, 'electerm.exe')) ? '✓' : '·'} electerm.exe`)
console.log('')
console.log('【便携版 · 带数据库 zip】（再跑下面命令）')
console.log(`  ${portableZip}`)
console.log('  命令: .\\portable-release\\pack-portable-with-data.cmd')
console.log('========================================\n')
