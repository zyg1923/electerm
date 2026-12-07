/**
 * Stand-in for Electron when the Node sidecar is started by Tauri.
 * Installed before any app module is loaded.
 */

const Module = require('module')
const os = require('os')
const path = require('path')
const fs = require('fs')
const { spawn, execFileSync } = require('child_process')

function appDataDir () {
  return process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming')
}

function getPath (name) {
  const home = os.homedir()
  const appData = appDataDir()
  const map = {
    appData,
    home,
    userData: path.join(appData, 'electerm'),
    userCache: path.join(appData, 'electerm'),
    temp: os.tmpdir(),
    exe: process.execPath,
    desktop: path.join(home, 'Desktop'),
    documents: path.join(home, 'Documents'),
    downloads: path.join(home, 'Downloads'),
    logs: path.join(appData, 'electerm', 'logs'),
    crashDumps: path.join(appData, 'electerm', 'logs')
  }
  return map[name] || os.tmpdir()
}

let cachedWorkArea = null

function readWorkArea () {
  if (cachedWorkArea) return cachedWorkArea
  const fallback = { x: 0, y: 0, width: 1440, height: 900 }
  if (process.platform !== 'win32') {
    cachedWorkArea = fallback
    return cachedWorkArea
  }
  try {
    const out = execFileSync('powershell.exe', [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      'Add-Type -AssemblyName System.Windows.Forms; $r=[System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea; "$($r.X),$($r.Y),$($r.Width),$($r.Height)"'
    ], { encoding: 'utf8', windowsHide: true }).trim()
    const parts = out.split(',').map(Number)
    if (parts[2] > 0 && parts[3] > 0) {
      cachedWorkArea = { x: parts[0], y: parts[1], width: parts[2], height: parts[3] }
      return cachedWorkArea
    }
  } catch (e) {}
  cachedWorkArea = fallback
  return cachedWorkArea
}

function display () {
  const area = readWorkArea()
  return {
    workAreaSize: { width: area.width, height: area.height },
    workArea: { x: area.x, y: area.y, width: area.width, height: area.height },
    bounds: { x: area.x, y: area.y, width: area.width, height: area.height },
    scaleFactor: 1
  }
}

function methodStub () {
  const target = function stubFn () { return methodStub() }
  return new Proxy(target, {
    get (_obj, prop) {
      if (prop === 'then' || prop === 'catch') return undefined
      if (prop === 'isEmpty') return () => true
      if (prop === 'isDestroyed') return () => true
      if (prop === 'isEncryptionAvailable') return () => false
      if (prop === 'toString') return () => ''
      if (prop === Symbol.toPrimitive) return () => ''
      return methodStub()
    },
    apply () { return methodStub() },
    construct () { return methodStub() }
  })
}

function openExternal (url) {
  const target = String(url || '')
  if (!target) return
  if (process.platform === 'win32') {
    spawn('cmd', ['/c', 'start', '', target], { detached: true, stdio: 'ignore' }).unref()
    return
  }
  const bin = process.platform === 'darwin' ? 'open' : 'xdg-open'
  spawn(bin, [target], { detached: true, stdio: 'ignore' }).unref()
}

function showItemInFolder (filePath) {
  const p = String(filePath || '')
  if (!p) return
  if (process.platform === 'win32') {
    spawn('explorer', ['/select,', p], { detached: true, stdio: 'ignore' }).unref()
    return
  }
  openExternal(path.dirname(p))
}

const app = {
  getPath,
  getName: () => 'electerm',
  getVersion: () => {
    try {
      return require('../../package.json').version
    } catch (e) {
      return '0.0.0'
    }
  },
  getAppPath: () => path.resolve(__dirname, '../..'),
  setName () {},
  setAppUserModelId () {},
  setDesktopName () {},
  quit () { process.exit(0) },
  exit (code) { process.exit(code || 0) },
  on () { return app },
  once () { return app },
  whenReady: () => Promise.resolve(),
  requestSingleInstanceLock: () => true,
  getFileIcon: async () => methodStub(),
  isReady: () => true,
  getLocale: () => 'zh-CN'
}

const clipboard = {
  readText () {
    if (process.platform !== 'win32') return ''
    try {
      return execFileSync('powershell.exe', ['-NoProfile', '-Command', 'Get-Clipboard'], {
        encoding: 'utf8',
        windowsHide: true
      }).replace(/\r?\n$/, '')
    } catch (e) {
      return ''
    }
  },
  writeText (text) {
    if (process.platform !== 'win32') return
    try {
      const file = path.join(os.tmpdir(), `electerm-clip-${process.pid}.txt`)
      fs.writeFileSync(file, String(text ?? ''), 'utf8')
      execFileSync('powershell.exe', ['-NoProfile', '-Command', `Get-Content -Raw -LiteralPath '${file.replace(/'/g, "''")}' | Set-Clipboard`], {
        windowsHide: true
      })
    } catch (e) {}
  }
}

const electronMock = {
  app,
  shell: {
    openExternal,
    openPath: (p) => {
      openExternal(p)
      return Promise.resolve('')
    },
    showItemInFolder
  },
  clipboard,
  safeStorage: process.platform === 'win32'
    ? require('./win-safe-storage')
    : {
        isEncryptionAvailable: () => false,
        encryptString: (s) => Buffer.from(String(s ?? '')),
        decryptString: () => {
          throw new Error('safeStorage is only implemented for Windows DPAPI')
        }
      },
  screen: {
    getPrimaryDisplay: display,
    getDisplayMatching: display,
    getCursorScreenPoint: () => ({ x: 0, y: 0 })
  },
  nativeImage: {
    createFromPath: () => methodStub(),
    createEmpty: () => methodStub(),
    createFromDataURL: () => methodStub()
  },
  BrowserWindow: {
    getAllWindows: () => [],
    fromWebContents: () => null,
    getFocusedWindow: () => null
  },
  dialog: {
    showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
    showOpenDialogSync: () => ({ canceled: true, filePaths: [] }),
    showSaveDialog: async () => ({ canceled: true, filePath: '' }),
    showSaveDialogSync: () => ({ canceled: true, filePath: '' })
  },
  Menu: {
    setApplicationMenu () {},
    buildFromTemplate: () => ({ popup () {} })
  },
  Tray: function Tray () { return methodStub() },
  Notification: function Notification () { return { show () {} } },
  powerMonitor: { on () {} },
  globalShortcut: {
    register () {},
    unregister () {},
    unregisterAll () {},
    isRegistered () { return false }
  },
  ipcMain: { on () {}, handle () {}, removeHandler () {} },
  webContents: { getAllWebContents: () => [] }
}
electronMock.Notification.isSupported = () => false

const electronProxy = new Proxy(electronMock, {
  get (target, prop) {
    if (prop in target) return target[prop]
    return methodStub()
  }
})

let installed = false

function installElectronShim () {
  if (installed) return electronProxy
  installed = true
  const original = Module.prototype.require
  Module.prototype.require = function (id) {
    if (id === 'electron' || id === 'electron/main' || id === 'electron/common') {
      return electronProxy
    }
    if (id === 'original-fs') return original.call(this, 'fs')
    return original.apply(this, arguments)
  }
  return electronProxy
}

module.exports = { installElectronShim, electronProxy }
