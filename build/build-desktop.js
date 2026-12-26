/**
 * Daily build: stop → pack → win-unpacked → desktop shortcut.
 * Does not build the NSIS installer or the portable zip.
 *
 * Usage:
 *   build\build-desktop.cmd
 *   node build/build-desktop.js
 */

const { execSync } = require('child_process')
const { resolve } = require('path')
const { existsSync, writeFileSync } = require('fs')
const os = require('os')
const { prepareNativeModules } = require('./prepare-native')

const root = resolve(__dirname, '..')
const skipPack = process.env.BUILD_SKIP_PACK === '1' || process.env.EXE_SKIP_PACK === '1'

function run (label, cmd) {
  console.log(`\n[desktop] === ${label} ===\n$ ${cmd}`)
  execSync(cmd, {
    cwd: root,
    stdio: 'inherit',
    env: process.env,
    windowsHide: true
  })
}

function getElectronVersion () {
  try {
    return require(resolve(root, 'node_modules/electron/package.json')).version
  } catch (e) {
    return '42.8.1'
  }
}

function resolveDesktop () {
  if (process.env.DESKTOP && existsSync(process.env.DESKTOP)) {
    return process.env.DESKTOP
  }
  const preferred = 'F:\\win_folder\\Desktop'
  if (existsSync(preferred)) return preferred
  try {
    const folder = execSync(
      'powershell -NoProfile -Command "[Environment]::GetFolderPath(\'Desktop\')"',
      { encoding: 'utf8', windowsHide: true }
    ).trim()
    if (folder && existsSync(folder)) return folder
  } catch (e) {}
  return resolve(os.homedir(), 'Desktop')
}

function writeShortcut (desktop, exePath) {
  const lnk = resolve(desktop, 'electerm.lnk')
  const workDir = resolve(exePath, '..')
  // Write a .ps1 so cmd/powershell quoting cannot strip the description string.
  const script = resolve(os.tmpdir(), 'electerm-desktop-shortcut.ps1')
  writeFileSync(script, [
    '$ErrorActionPreference = "Stop"',
    '$s = (New-Object -ComObject WScript.Shell).CreateShortcut($env:ELECTERM_LNK)',
    '$s.TargetPath = $env:ELECTERM_EXE',
    '$s.Arguments = ""',
    '$s.WorkingDirectory = $env:ELECTERM_DIR',
    '$s.WindowStyle = 1',
    "$s.Description = 'electerm'",
    '$s.Save()',
    'if (-not (Test-Path -LiteralPath $env:ELECTERM_LNK)) { exit 1 }'
  ].join('\r\n'))
  execSync(`powershell -NoProfile -ExecutionPolicy Bypass -File "${script}"`, {
    cwd: root,
    stdio: 'inherit',
    windowsHide: true,
    env: {
      ...process.env,
      ELECTERM_LNK: lnk,
      ELECTERM_EXE: exePath,
      ELECTERM_DIR: workDir
    }
  })
  if (!existsSync(lnk)) {
    throw new Error(`shortcut was not created: ${lnk}`)
  }
  return lnk
}

if (os.platform() !== 'win32') {
  console.error('[desktop] Windows only')
  process.exit(1)
}

const electronVer = getElectronVersion()
const builder = resolve(root, 'node_modules/.bin/electron-builder.cmd')
const builderJs = resolve(root, 'node_modules/electron-builder/cli.js')
const builderCmd = existsSync(builder) ? `"${builder}"` : `node "${builderJs}"`
const config = existsSync(resolve(root, 'electron-builder.json'))
  ? 'electron-builder.json'
  : 'build/electron-builder.json'
const localElectronDist = resolve(root, 'node_modules/electron/dist')
const electronDistFlags = existsSync(resolve(localElectronDist, 'electron.exe'))
  ? `-c.electronDist=node_modules/electron/dist -c.electronVersion=${electronVer}`
  : ''
const winExe = resolve(root, 'dist', 'win-unpacked', 'electerm.exe')

console.log('[desktop] build unpacked app and put shortcut on desktop')
console.log(`[desktop] electron=${electronVer}`)

run('stop electerm / electron', 'node build/stop.js')

if (skipPack) {
  console.log('[desktop] BUILD_SKIP_PACK=1 — skip pack')
} else {
  run('prepare work/app (pack)', 'node build/pack.js')
}

prepareNativeModules(electronVer)

process.env.WORKFLOW_NAME = process.env.WORKFLOW_NAME || 'local'
run(
  'electron-builder dir',
  `${builderCmd} --win dir --publish never --config ${config} -c.npmRebuild=false ${electronDistFlags}`
)

if (!existsSync(winExe)) {
  console.error(`[desktop] missing ${winExe}`)
  process.exit(1)
}

const desktop = resolveDesktop()
const lnk = writeShortcut(desktop, winExe)

console.log('\n========================================')
console.log('[desktop] 完成')
console.log(`  程序: ${winExe}`)
console.log(`  桌面: ${lnk}`)
console.log('========================================\n')
