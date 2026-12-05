const fss = require('fs/promises')
const fs = require('fs')
const log = require('../common/log')
const path = require('path')
const { isWin, isMac, tempDir } = require('../common/runtime-constants')
const uid = require('../common/uid')
const { promisify } = require('util')
const { exec, spawn } = require('child_process')
const execAsync = promisify(exec)
const { getSizeCount, getSizeCountWin } = require('../common/get-folder-size-and-file-count.js')

const ROOT_PATH = '/'

function encodeUtf8Base64 (value) {
  return Buffer.from(String(value), 'utf8').toString('base64')
}

// Encoding function
function encodeUint8Array (uint8Arr) {
  return Buffer.from(uint8Arr).toString('base64')
}

// Decoding function
function decodeBase64String (base64String) {
  return new Uint8Array(Buffer.from(base64String, 'base64'))
}

const isWinDrive = function (path) {
  return /^\w+:$/.test(path)
}

async function dirHasChildren (dirPath) {
  try {
    const names = await fss.readdir(dirPath)
    return names.length > 0
  } catch {
    return false
  }
}

/**
 * run cmd
 * @param {string} cmd
 */
const run = (cmd) => {
  const { Bash } = require('node-bash')
  const ps = new Bash({
    executableOptions: {
      '--login': true
    }
  })
  return ps.invokeCommand(cmd)
    .then(s => s.stdout.toString())
}

/**
 * run windows cmd
 * @param {string} cmd
 */
const runWinCmd = (cmd) => {
  return execAsync(`powershell.exe -Command "${cmd}"`)
}

function spawnDetachedCommand (command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      detached: false,
      stdio: ['ignore', 'ignore', 'pipe'],
      ...options
    })
    let stderr = ''

    child.stderr.on('data', data => {
      stderr += data.toString()
    })
    child.on('error', reject)

    let settled = false
    const settle = (err) => {
      if (settled) {
        return
      }
      settled = true
      clearTimeout(timer)
      child.unref()
      if (err) {
        reject(err)
      } else {
        resolve()
      }
    }

    child.on('close', code => {
      if (code !== 0) {
        settle(new Error(stderr.trim() || `Command exited with code ${code}`))
      } else {
        settle(null)
      }
    })

    const timer = setTimeout(() => settle(null), 5000)
  })
}

/**
 * Escape a string for safe use inside POSIX single quotes.
 * Within single quotes the only special character is the single quote itself;
 * escape it by closing the quote, inserting an escaped quote, and reopening:
 *   '  ->  '\''
 */
function escapePosixShellArg (value) {
  return String(value).replace(/'/g, "'\\''")
}

/**
 * Escape a string for safe use inside PowerShell single-quoted strings.
 * Single quotes are escaped by doubling them:  '  ->  ''
 */
function escapePowerShellArg (value) {
  return String(value).replace(/'/g, "''")
}

function getFolderSizeWin (folderPath) {
  const safePath = escapePowerShellArg(folderPath)
  return runWinCmd(
    `Get-ChildItem -Path '${safePath}' -Recurse | Where-Object { ! $_.PSIsContainer } | Measure-Object -Property Length -Sum`
  ).then(res => getSizeCountWin(res.stdout))
}

function getFolderSize (folderPath) {
  if (isWin) {
    return getFolderSizeWin(folderPath)
  }
  const safePath = escapePosixShellArg(folderPath)
  return run(`du -sh '${safePath}' && find '${safePath}' -type f | wc -l`)
    .then(getSizeCount)
}

/**
 * rm -rf directory
 * @param {string} localFolderPath absolute path of directory
 */
const rmrf = (localFolderPath) => {
  return fss.rm(localFolderPath, { recursive: true, force: true })
}

/** Active local copies — can be aborted so Windows file locks are released */
const activeCopies = new Map()

/**
 * Abortable recursive copy. Native fs.cp cannot be cancelled and will keep
 * destination files locked until the whole tree finishes.
 */
async function cpRecursive (src, dest, state) {
  if (state?.aborted) {
    const err = new Error('copy aborted')
    err.code = 'ABORT_ERR'
    throw err
  }
  const stat = await fss.stat(src)
  if (stat.isDirectory()) {
    await fss.mkdir(dest, { recursive: true })
    const entries = await fss.readdir(src)
    for (const entry of entries) {
      if (state?.aborted) {
        const err = new Error('copy aborted')
        err.code = 'ABORT_ERR'
        throw err
      }
      await cpRecursive(path.join(src, entry), path.join(dest, entry), state)
    }
  } else {
    await fss.copyFile(src, dest)
  }
}

/**
 * cp from to
 * @param {string} from absolute source path
 * @param {string} to absolute destination path
 * @param {string} [copyId] optional id so abortCp(copyId) can stop and release locks
 */
const cp = async (from, to, copyId) => {
  const state = { aborted: false }
  if (copyId) {
    activeCopies.set(String(copyId), state)
  }
  try {
    // Always use abortable walk — native fs.cp holds locks and cannot cancel
    await cpRecursive(from, to, state)
    return true
  } finally {
    if (copyId) {
      activeCopies.delete(String(copyId))
    }
  }
}

/**
 * Abort an in-flight local cp started with copyId. Releases file locks ASAP
 * (after the current file finishes copyFile).
 */
const abortCp = async (copyId) => {
  const state = activeCopies.get(String(copyId || ''))
  if (state) {
    state.aborted = true
  }
  return true
}

/**
 * mv from to
 * @param {string} from absolute source path
 * @param {string} to absolute destination path
 */
const mv = async (from, to) => {
  try {
    await fss.rename(from, to)
  } catch (error) {
    if (!error || error.code !== 'EXDEV') {
      throw error
    }
    // Cross-device move: copy then remove
    await cp(from, to)
    await fss.rm(from, { recursive: true, force: true })
  }
  return true
}

/**
 * touch file
 * @param {string} localFolderPath absolute path
 */
const touch = (localFilePath) => {
  return fss.writeFile(localFilePath, '')
}

/**
 * open file
 * @param {string} localFolderPath absolute path
 */
const openFile = (localFilePath) => {
  if (isWin) {
    const script = '$path = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String($env:ELECTERM_OPEN_FILE_PATH_B64)); Invoke-Item -LiteralPath $path'
    return spawnDetachedCommand('powershell.exe', [
      '-NoLogo',
      '-NonInteractive',
      '-Command',
      script
    ], {
      windowsHide: true,
      env: {
        ...process.env,
        ELECTERM_OPEN_FILE_PATH_B64: encodeUtf8Base64(localFilePath)
      }
    })
  }
  return spawnDetachedCommand(isMac ? 'open' : 'xdg-open', [localFilePath])
}

/**
 * zip file
 * @param {string} localFolerPath absolute path of a folder
 */
const zipFolder = (localFolerPath) => {
  const n = uid()
  const p = path.resolve(tempDir, `electerm-temp-${n}.tar`)
  const cwd = path.dirname(localFolerPath)
  const file = path.basename(localFolerPath)
  const tar = require('tar')
  return tar.c({
    gzip: false,
    file: p,
    cwd
  }, [file])
    .then(() => p)
}

const handleWindowsDrive = async (localFilePath, targetFolderPath) => {
  const tar = require('tar')
  const tempExtractDir = path.join(tempDir, `electerm-unzip-${uid()}`)
  await fss.mkdir(tempExtractDir, { recursive: true })

  try {
    await tar.x({ file: localFilePath, C: tempExtractDir })
    const items = await fss.readdir(tempExtractDir)

    await Promise.all(items.map(async (item) => {
      const from = path.join(tempExtractDir, item)
      const to = path.join(targetFolderPath, item)
      await mv(from, to)
    }))
  } finally {
    await rmrf(tempExtractDir).catch(log.error)
  }
}

/**
 * unzip file
 * @param {string} localFilePath absolute path of a zip file
 * @param {string} targetFolderPath absolute path of unzip target folder
 */
const unzipFile = async (localFilePath, targetFolderPath) => {
  const tar = require('tar')
  if (isWin && isWinDrive(targetFolderPath)) {
    await handleWindowsDrive(localFilePath, targetFolderPath)
  } else {
    await tar.x({ file: localFilePath, C: targetFolderPath })
  }
  return 1
}

async function listWindowsRootPath () {
  const drives = await new Promise((resolve, reject) => {
    const { exec } = require('child_process')
    const command = 'powershell.exe -Command "Get-PSDrive -PSProvider FileSystem | Select-Object -ExpandProperty Root"'

    exec(command, { encoding: 'utf8' }, (error, stdout, stderr) => {
      if (error) {
        reject(error)
        return
      }
      if (stderr) {
        reject(new Error(stderr))
        return
      }
      const drives = stdout.split('\r\n')
        .map(line => line.trim())
        // Accept any valid Windows path that ends with backslash
        .filter(line => /^[^<>:"/\\|?*]+:\\$/.test(line))
        .map(drive => drive.slice(0, -1)) // Remove trailing backslash
      resolve(drives)
    })
  })
  const distros = await listWslDistros()
  return [...drives, ...distros]
}

async function listWslDistros () {
  try {
    const { stdout } = await execAsync('wsl.exe -l -q', { encoding: 'buffer' })
    const output = Buffer.from(stdout).toString('utf16le').replace(/^\uFEFF/, '')
    const distros = output.split(/\r?\n/)
      .map(line => line.trim())
      .filter(Boolean)
      .map(name => '\\\\wsl.localhost\\' + name)
    return distros
  } catch {
    return []
  }
}

const readCustom = (p1, len, ...args) => {
  return new Promise((resolve, reject) => {
    const nlen = Number(len)
    if (!Number.isInteger(nlen) || nlen < 0 || nlen > 0x7fffffff) {
      return reject(new Error('invalid read length'))
    }
    fs.read(p1, new Uint8Array(nlen), ...args, (err, n, buffer) => {
      if (err) {
        return reject(err)
      }
      return resolve({ n, newArr: encodeUint8Array(buffer) })
    })
  })
}

const writeCustom = (p1, arr) => {
  return new Promise((resolve, reject) => {
    const narr = decodeBase64String(arr)
    fs.write(p1, narr, (err, n) => {
      if (err) {
        return reject(err)
      }
      return resolve(1)
    })
  })
}

const openCustom = async (...args) => {
  return new Promise((resolve, reject) => {
    fs.open(...args, (err, n) => {
      if (err) {
        return reject(err)
      }
      return resolve(n)
    })
  })
}

const closeCustom = async (...args) => {
  return new Promise((resolve, reject) => {
    fs.close(...args, (err) => {
      if (err) {
        return reject(err)
      }
      return resolve(true)
    })
  })
}

const statCustom = async (...args) => {
  const st = await fss.stat(...args)
  st.isD = st.isDirectory()
  st.isF = st.isFile()
  return st
}

const fsExport = Object.assign(
  {},
  fss,
  {
    getFolderSize,
    run,
    runWinCmd,
    rmrf,
    touch,
    cp,
    abortCp,
    mv,
    openFile,
    zipFolder,
    unzipFile,
    readCustom,
    writeCustom,
    openCustom,
    closeCustom,
    statCustom
  },
  {
    readdirAsync: (_path) => {
      if (_path === ROOT_PATH && isWin) {
        return listWindowsRootPath()
      }
      let path = _path
      if (isWin && isWinDrive(path)) {
        path = path + '\\'
      }
      return fss.readdir(path)
    },
    statAsync: (...args) => {
      return fss.stat(...args)
        .then(res => {
          return {
            ...res,
            isDirectory: res.isDirectory()
          }
        })
    },
    lstatAsync: (...args) => {
      return fss.lstat(...args)
        .then(res => {
          return {
            ...res,
            isDirectory: res.isDirectory(),
            isSymbolicLink: res.isSymbolicLink()
          }
        })
    },
    readlink: (p) => {
      return fss.readlink(p)
    },
    readdirWithStats: async (_path) => {
      if (_path === ROOT_PATH && isWin) {
        const names = await listWindowsRootPath()
        return names.map(name => ({
          name,
          size: 0,
          accessTime: 0,
          modifyTime: 0,
          mode: 0,
          owner: 0,
          group: 0,
          isDirectory: true,
          isSymbolicLink: false,
          target: '',
          hasChildren: true
        }))
      }
      let dir = _path
      if (isWin && isWinDrive(dir)) {
        dir = dir + '\\'
      }
      const dirents = await fss.readdir(dir, { withFileTypes: true })
      return Promise.all(dirents.map(async (d) => {
        const full = path.join(dir, d.name)
        let isDirectory = d.isDirectory()
        const isSymbolicLink = d.isSymbolicLink()
        let target = ''
        let st = null
        if (isSymbolicLink) {
          target = await fss.readlink(full).catch(() => '')
          st = await fss.stat(full).catch(() => null)
          if (st) {
            isDirectory = st.isDirectory()
          }
        } else {
          st = await fss.lstat(full).catch(() => null)
        }
        return {
          name: d.name,
          size: st ? Number(st.size) || 0 : 0,
          accessTime: st ? Number(st.atimeMs) || 0 : 0,
          modifyTime: st ? Number(st.mtimeMs) || 0 : 0,
          mode: st ? st.mode || 0 : 0,
          owner: st ? st.uid || 0 : 0,
          group: st ? st.gid || 0 : 0,
          isDirectory,
          isSymbolicLink,
          target,
          hasChildren: isDirectory ? await dirHasChildren(full) : false
        }
      }))
    },
    readFile: (...args) => {
      return fss.readFile(...args, 'utf8')
    },
    readFileAsBase64: (...args) => {
      return fss.readFile(...args)
        .then(res => {
          return res.toString('base64')
        })
    },
    writeFile: (path, txt, mode) => {
      return fss.writeFile(path, txt, { mode })
        .then(() => true)
        .catch((e) => {
          log.error('fs.writeFile', e)
          return false
        })
    }
  }
)

module.exports = {
  fsExport
}
