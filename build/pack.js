/**
 * Local package build (frontend + app assets).
 * Usage: node build/pack.js  |  build\pack.cmd
 *
 * 1) force-stop Vite/Electron (avoids EBUSY on work/app)
 * 2) clean → compile (vite-build once) → prepare-file
 *
 * This step only prepares work/app. Installer / portable need further commands.
 */

const { execSync } = require('child_process')
const { resolve } = require('path')
const { existsSync } = require('fs')
const os = require('os')

const root = resolve(__dirname, '..')
const version = require(resolve(root, 'package.json')).version

function run (label, cmd, { ignoreError = false } = {}) {
  console.log(`\n[pack] === ${label} ===\n$ ${cmd}`)
  try {
    execSync(cmd, {
      cwd: root,
      stdio: 'inherit',
      env: process.env,
      windowsHide: true
    })
  } catch (e) {
    if (ignoreError) {
      console.warn(`[pack] warn: ${label} failed (continue)`)
      return
    }
    throw e
  }
}

function sleep (ms) {
  try {
    if (os.platform() === 'win32') {
      execSync(
        `ping -n ${Math.max(2, Math.ceil(ms / 1000) + 1)} 127.0.0.1 >nul`,
        { stdio: 'ignore', windowsHide: true }
      )
    } else {
      execSync(`sleep ${Math.ceil(ms / 1000)}`, { stdio: 'ignore' })
    }
  } catch (e) {}
}

function printOutputMap () {
  const workApp = resolve(root, 'work/app')
  const workAppJs = resolve(workApp, 'app.js')
  const dist = resolve(root, 'dist')
  const winUnpacked = resolve(dist, 'win-unpacked')
  const winExe = resolve(winUnpacked, 'electerm.exe')
  const installerHint = resolve(dist, `electerm-${version}-win-x64-installer.exe`)
  const portableZip = resolve(dist, 'electerm-portable-with-data.zip')
  let desktopZip = resolve(os.homedir(), 'Desktop', 'electerm-portable-with-data.zip')
  if (process.env.DESKTOP) {
    desktopZip = resolve(process.env.DESKTOP, 'electerm-portable-with-data.zip')
  } else if (existsSync('F:\\win_folder\\Desktop')) {
    desktopZip = 'F:\\win_folder\\Desktop\\electerm-portable-with-data.zip'
  }

  console.log('\n========================================')
  console.log('[pack] 完成 — 产物位置')
  console.log('========================================')
  console.log('')
  console.log('【本步产物 · 应用目录】')
  console.log(`  ${workApp}`)
  console.log(`  ${existsSync(workAppJs) ? '✓' : '✗'} app.js`)
  console.log('')
  console.log('【完整安装包 · NSIS】（需再跑 build\\exe.cmd）')
  console.log(`  ${installerHint}`)
  console.log(`  目录: ${dist}`)
  console.log('')
  console.log('【便携版 · 未打包目录】（electron-builder 生成）')
  console.log(`  ${winUnpacked}`)
  console.log(`  ${existsSync(winExe) ? '✓' : '·'} electerm.exe${existsSync(winExe) ? '' : '（尚无，先 exe / win 构建）'}`)
  console.log('')
  console.log('【便携版 · 带数据库 zip】（需再跑 portable-release\\pack-portable-with-data.cmd）')
  console.log(`  ${portableZip}`)
  console.log(`  桌面副本: ${desktopZip}`)
  console.log('')
  console.log('下一步:')
  console.log('  完整安装包 →  .\\build\\exe.cmd')
  console.log('  便携+数据  →  .\\portable-release\\pack-portable-with-data.cmd')
  console.log('========================================\n')
}

console.log('[pack] electerm package build starting…')
run('stop frontend/backend (unlock work/app)', 'node build/stop.js', { ignoreError: true })
sleep(2000)
run('clean', 'npm run clean', { ignoreError: true })
sleep(500)
// compile already runs vite-build once — do NOT run vite-build before this
run('compile (vite-build + copy + pug)', 'npm run compile')
run('prepare-file', 'npm run prepare-file')
printOutputMap()
