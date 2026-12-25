/**
 * One-shot Windows release: stop → pack → NSIS installer → portable zip.
 * Installer and zip stay in dist. Nothing is copied to the desktop.
 *
 * Usage:
 *   build\build.cmd
 *   node build/build.js
 *
 * Env:
 *   BUILD_SKIP_PACK=1     skip compile/prepare (reuse work/app)
 *   BUILD_SKIP_PORTABLE=1 skip portable zip with local data
 *   DESKTOP=D:\path       override desktop folder
 */

const { execSync } = require('child_process')
const { resolve, basename } = require('path')
const {
  existsSync,
  readdirSync,
  copyFileSync,
  mkdirSync
} = require('fs')
const os = require('os')

const root = resolve(__dirname, '..')
const version = require(resolve(root, 'package.json')).version
const skipPack = process.env.BUILD_SKIP_PACK === '1' || process.env.EXE_SKIP_PACK === '1'
const skipPortable = process.env.BUILD_SKIP_PORTABLE === '1'

function run (label, cmd, opts = {}) {
  console.log(`\n[build] === ${label} ===\n$ ${cmd}`)
  execSync(cmd, {
    cwd: root,
    stdio: 'inherit',
    env: process.env,
    windowsHide: true,
    ...opts
  })
}

function resolveDesktop () {
  if (process.env.DESKTOP && existsSync(process.env.DESKTOP)) {
    return process.env.DESKTOP
  }
  const preferred = 'F:\\win_folder\\Desktop'
  if (existsSync(preferred)) {
    return preferred
  }
  try {
    const { execSync: ex } = require('child_process')
    const folder = ex(
      'powershell -NoProfile -Command "[Environment]::GetFolderPath(\'Desktop\')"',
      { encoding: 'utf8', windowsHide: true }
    ).trim()
    if (folder && existsSync(folder)) {
      return folder
    }
  } catch (e) {}
  return resolve(os.homedir(), 'Desktop')
}

function copyToDesktop (src, desktop) {
  if (!existsSync(src)) {
    return null
  }
  if (!existsSync(desktop)) {
    mkdirSync(desktop, { recursive: true })
  }
  const dest = resolve(desktop, basename(src))
  copyFileSync(src, dest)
  return dest
}

function findInstallerExe (dist) {
  if (!existsSync(dist)) return null
  const names = readdirSync(dist).filter(n =>
    /\.exe$/i.test(n) && /installer/i.test(n)
  )
  if (names.length) {
    // prefer versioned name
    const preferred = names.find(n => n.includes(version)) || names[0]
    return resolve(dist, preferred)
  }
  // any top-level exe (avoid win-unpacked)
  const any = readdirSync(dist).filter(n => /\.exe$/i.test(n))
  return any.length ? resolve(dist, any[0]) : null
}

if (os.platform() !== 'win32') {
  console.error('[build] Windows only')
  process.exit(1)
}

const dist = resolve(root, 'dist')
const winExe = resolve(dist, 'win-unpacked', 'electerm.exe')
const portableZip = resolve(dist, 'electerm-portable-with-data.zip')

console.log('[build] electerm one-shot Windows release')
console.log(`[build] version=${version}`)
console.log(`[build] output=${dist}`)
console.log(`[build] skipPack=${skipPack} skipPortable=${skipPortable}`)

run('stop electerm / electron', 'node build/stop.js')

// 1) NSIS installer (includes pack unless skipped)
process.env.EXE_SKIP_PACK = skipPack ? '1' : '0'
run(
  'NSIS installer (exe.js)',
  'node build/exe.js'
)

const installer = findInstallerExe(dist)

// 2) Portable zip with local DB, kept in dist
if (!skipPortable) {
  if (!existsSync(winExe)) {
    console.warn(`[build] skip portable: missing ${winExe}`)
  } else {
    process.env.PORTABLE_SKIP_DESKTOP = '1'
    run(
      'portable zip with data',
      'cmd /c "portable-release\\pack-portable-with-data.cmd nopause"'
    )
  }
}

console.log('\n========================================')
console.log('[build] 完成 — 产物留在 dist')
console.log('========================================')
console.log('')
console.log('【完整安装包 · NSIS exe】')
console.log(`  ${installer || '（未找到 installer.exe）'}`)
console.log('')
console.log('【便携版 · 带数据库 zip】')
console.log(`  ${existsSync(portableZip) ? portableZip : '（未生成）'}`)
console.log('')
console.log('【便携目录】')
console.log(`  ${resolve(dist, 'win-unpacked')}`)
console.log(`  ${existsSync(winExe) ? '✓' : '✗'} electerm.exe`)
console.log('========================================\n')

if (!installer && !existsSync(winExe)) {
  process.exit(1)
}
