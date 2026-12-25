/**
 * Make sure work/app native modules can load under the local Electron.
 * serialport and node-pty already ship win32-x64 prebuilds, so a GitHub
 * download is only attempted when those files are missing.
 */

const { execSync } = require('child_process')
const { resolve, dirname } = require('path')
const {
  existsSync,
  readdirSync,
  cpSync,
  mkdirSync
} = require('fs')

const root = resolve(__dirname, '..')
const NATIVE_MODS = [
  '@serialport/bindings-cpp',
  'node-pty'
]

function hasNodeBinary (dir) {
  if (!existsSync(dir)) return false
  return readdirSync(dir).some(name => name.endsWith('.node'))
}

function hasLocalNative (modDir) {
  return hasNodeBinary(resolve(modDir, 'prebuilds', 'win32-x64')) ||
    hasNodeBinary(resolve(modDir, 'build', 'Release'))
}

function copyNativeFromRoot (mod, workMod, rootMod) {
  let copied = false
  for (const sub of ['build', 'prebuilds', 'lib']) {
    const from = resolve(rootMod, sub)
    const to = resolve(workMod, sub)
    if (!existsSync(from)) continue
    mkdirSync(dirname(to), { recursive: true })
    cpSync(from, to, { recursive: true, force: true })
    console.log(`[native] copied ${mod}/${sub} from root node_modules`)
    copied = true
  }
  return copied && hasLocalNative(workMod)
}

function prepareNativeModules (electronVer) {
  for (const mod of NATIVE_MODS) {
    const workMod = resolve(root, 'work/app/node_modules', mod)
    const rootMod = resolve(root, 'node_modules', mod)
    if (!existsSync(workMod)) {
      console.log(`[native] skip (missing in work/app): ${mod}`)
      continue
    }
    if (hasLocalNative(workMod)) {
      console.log(`[native] ${mod} already has win32-x64 prebuild, skip download`)
      continue
    }
    if (existsSync(rootMod) && copyNativeFromRoot(mod, workMod, rootMod)) {
      console.log(`[native] ${mod} restored from root node_modules, skip download`)
      continue
    }
    console.log(`[native] prepare ${mod} for electron@${electronVer}`)
    try {
      execSync(
        `npx --yes prebuild-install -r electron -t ${electronVer} --verbose`,
        {
          cwd: workMod,
          stdio: 'inherit',
          env: {
            ...process.env,
            npm_config_build_from_source: 'false'
          },
          windowsHide: true,
          shell: true,
          timeout: 25000
        }
      )
      console.log(`[native] prebuild-install ok: ${mod}`)
    } catch (e) {
      console.warn(`[native] prebuild-install failed: ${mod}`)
      if (existsSync(rootMod)) copyNativeFromRoot(mod, workMod, rootMod)
    }
    if (!hasLocalNative(workMod)) {
      console.warn(`[native] WARN: ${mod} has no win32-x64 .node (serial/pty may fail)`)
    }
  }
}

module.exports = { prepareNativeModules }
