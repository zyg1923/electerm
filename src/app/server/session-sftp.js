/**
 * terminal/sftp/serial class
 */
const {
  readRemoteFile,
  readRemoteFileAsBase64,
  writeRemoteFile
} = require('./sftp-file')
const { commonExtends } = require('./session-common.js')
const { TerminalBase } = require('./session-base.js')
const {
  getSizeCount,
  getSizeCountWin
} = require('../common/get-folder-size-and-file-count.js')
const globalState = require('./global-state')

const modeDirectoryMask = 0o170000
const modeDirectoryValue = 0o040000
const modeSymbolicValue = 0o120000

class Sftp extends TerminalBase {
  connect (initOptions) {
    return this.remoteInitSftp(initOptions)
  }

  applySshFsOverride = (sshFs) => {
    sshFs.isSshFsFallback = true
    this.sftp = sshFs
    this.isSshFsFallback = true
    // Keep our symlink-aware list / resolveViaShell — sshFs readdir often
    // cannot follow /work → /data1/work the way a shell can.
    const keep = new Set(['list', 'resolveViaShell', 'listViaShell'])
    const proto = Object.getPrototypeOf(sshFs)
    const keys = Object.getOwnPropertyNames(proto)
    for (const method of keys) {
      if (method === 'constructor' || keep.has(method)) {
        continue
      }
      if (typeof sshFs[method] === 'function') {
        this[method] = sshFs[method].bind(sshFs)
      }
    }
  }

  initSshFsFallback = (conn) => {
    const { SshFs } = require('ssh2-scp')
    const opts = {}
    const encode = this.initOptions?.encode || 'utf8'
    if (encode !== 'utf8') {
      opts.encoding = encode
      opts.iconv = require('iconv-lite')
    }
    const sshFs = new SshFs(conn, opts)
    this.applySshFsOverride(sshFs)
  }

  async remoteInitSftp (initOptions) {
    this.initOptions = initOptions
    this.transfers = {}
    const terminalInst = globalState.getSession(initOptions.terminalId)
    if (!terminalInst) {
      throw new Error('Terminal session not found for SFTP')
    }
    const {
      conn
    } = terminalInst
    if (!conn || typeof conn.sftp !== 'function') {
      throw new Error('SSH connection not ready for SFTP (no exec/sftp channel)')
    }
    this.client = conn
    this.enableSsh = initOptions.enableSsh
    try {
      const sftp = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          reject(new Error('SFTP channel open timed out'))
        }, 8000)
        try {
          conn.sftp((err, sftp) => {
            clearTimeout(timer)
            if (err) {
              return reject(err)
            }
            resolve(sftp)
          })
        } catch (err) {
          clearTimeout(timer)
          reject(err)
        }
      })
      this.sftp = sftp
    } catch (err) {
      this.initSshFsFallback(conn)
    }

    globalState.setSession(this.pid, this)
    return 'ok'
  }

  kill () {
    const keys = Object.keys(this.transfers || {})
    for (const k of keys) {
      const jj = this.transfers[k]
      jj && jj.destroy && jj.destroy({ silent: false })
      delete this.transfers[k]
    }
    this.sftp && this.sftp.end && this.sftp.end()
    delete this.sftp
    delete this.initOptions
    this.onEndConn()
  }

  escapePosixPath = (value) => {
    return `"${String(value).replace(/["\\$`]/g, '\\$&')}"`
  }

  escapePowerShellPath = (value) => {
    return `'${String(value).replace(/'/g, "''")}'`
  }

  normalizeWindowsExecPath = (value) => {
    return String(value).replace(/^\/([a-zA-Z]:)/, '$1')
  }

  buildPowerShellCommand = (script) => {
    return `powershell.exe -NoLogo -NonInteractive -NoProfile -Command "${script}"`
  }

  execBuffered (cmd) {
    return new Promise((resolve, reject) => {
      if (!this.enableSsh) {
        return reject(new Error(`do not support ${cmd.split(' ')[0]} operation in sftp mode`))
      }
      const { client } = this
      if (!client || typeof client.exec !== 'function') {
        return reject(new Error('Exec channel not supported for this session type'))
      }
      client.exec(cmd, this.getExecOpts(), (err, stream) => {
        if (err) {
          return reject(err)
        }
        let stdout = Buffer.from('')
        let stderr = Buffer.from('')
        let settled = false
        const settle = (result) => {
          if (settled) {
            return
          }
          settled = true
          resolve(result)
        }
        stream.on('close', (code) => {
          settle({
            code,
            stdout: stdout.toString(),
            stderr: stderr.toString()
          })
        }).on('end', () => {
          settle({
            code: 0,
            stdout: stdout.toString(),
            stderr: stderr.toString()
          })
        }).on('data', (data) => {
          stdout = Buffer.concat([stdout, data])
        })
        stream.stderr.on('data', (data) => {
          stderr = Buffer.concat([stderr, data])
        })
      })
    })
  }

  async getRemoteExecPlatform () {
    if (this.remoteExecPlatform) {
      return this.remoteExecPlatform
    }
    if (!this.remoteExecPlatformPromise) {
      this.remoteExecPlatformPromise = this.execBuffered('cmd.exe /d /s /c ver')
        .then(({ code, stdout, stderr }) => {
          const output = `${stdout}\n${stderr}`.toLowerCase()
          return code === 0 && output.includes('windows')
            ? 'windows'
            : 'posix'
        })
        .catch(() => 'posix')
        .then((platform) => {
          this.remoteExecPlatform = platform
          return platform
        })
    }
    return this.remoteExecPlatformPromise
  }

  async buildRemoteCommand (type, ...paths) {
    const platform = await this.getRemoteExecPlatform()
    if (platform === 'windows') {
      const args = paths
        .map(this.normalizeWindowsExecPath)
        .map(this.escapePowerShellPath)
      if (type === 'rmrf') {
        return this.buildPowerShellCommand(`Remove-Item -LiteralPath ${args[0]} -Force -Recurse`)
      }
      if (type === 'cp') {
        return this.buildPowerShellCommand(`Copy-Item -LiteralPath ${args[0]} -Destination ${args[1]} -Recurse -Force`)
      }
      if (type === 'mv') {
        return this.buildPowerShellCommand(`Move-Item -LiteralPath ${args[0]} -Destination ${args[1]} -Force`)
      }
      if (type === 'folder-size') {
        return this.buildPowerShellCommand(`Get-ChildItem -LiteralPath ${args[0]} -Recurse -File | Measure-Object -Property Length -Sum`)
      }
    }
    const posixArgs = paths.map(this.escapePosixPath)
    if (type === 'rmrf') {
      return `rm -rf ${posixArgs[0]}`
    }
    if (type === 'cp') {
      return `cp -r ${posixArgs[0]} ${posixArgs[1]}`
    }
    if (type === 'mv') {
      return `mv ${posixArgs[0]} ${posixArgs[1]}`
    }
    if (type === 'folder-size') {
      return `du -sh ${posixArgs[0]} && find ${posixArgs[0]} -type f | wc -l`
    }
    throw new Error(`unsupported remote command type: ${type}`)
  }

  /**
   * getHomeDir
   *
   * https://github.com/mscdex/ssh2/blob/master/SFTP.md
   * only support linux / mac
   * @return {Promise}
   */
  getHomeDir () {
    // return this.runCmd('eval echo "~$different_user"')
    // ext_home_dir
    return this.realpath('')
  }

  // getSftpHomeDir () {
  //   // return this.runCmd('eval echo "~$different_user"')
  //   // ext_home_dir
  //   return new Promise((resolve, reject) => {
  //     this.sftp.ext_home_dir('', (err, path) => {
  //       if (err) {
  //         return reject(err)
  //       }
  //       resolve(path)
  //     })
  //   })
  // }

  /**
   * rmdir
   *
   * @param {String} remotePath
   * https://github.com/mscdex/ssh2/blob/master/SFTP.md
   * only support rm -rf
   * @return {Promise}
   */
  rmdir (remotePath) {
    return this.rmrf(remotePath)
      .then(r => {
        return r
      })
      .catch(err => {
        console.error('rm -rf dir error', err)
        return this.removeDirectoryRecursively(remotePath)
      })
  }

  rmrf (remotePath) {
    return this.buildRemoteCommand('rmrf', remotePath)
      .then(cmd => this.runExec(cmd))
    // return new Promise((resolve, reject) => {
    //   const { client } = this
    //   const cmd = `rm -rf "${remotePath}"`
    //   this.runExec(cmd, this.getExecOpts(), (err, stream) => {
    //     if (err) {
    //       return reject(err)
    //     } else {
    //       console.log('rm -rf done', stream)
    //       resolve(1)
    //     }
    //   })
    // })
  }

  async removeDirectoryRecursively (remotePath) {
    const contents = await this.list(remotePath)
    for (const item of contents) {
      const itemPath = `${remotePath}/${item.name}`
      if (item.type === 'd') {
        // Recursively delete subdirectories
        await this.removeDirectoryRecursively(itemPath)
      } else {
        // Delete files
        await this.rm(itemPath)
      }
    }
    // Finally, remove the directory itself
    await this.rmFolder(remotePath)
  }

  /**
   * touch a file
   *
   * @param {String} remotePath
   * https://github.com/mscdex/ssh2/blob/master/SFTP.md
   * @return {Promise}
   */
  touch (remotePath) {
    // if (this.enableSsh) {
    //   return new Promise((resolve, reject) => {
    //     const { client } = this
    //     const cmd = `touch "${remotePath}"`
    //     client.exec(cmd, this.getExecOpts(), err => {
    //       if (err) reject(err)
    //       else resolve(1)
    //     })
    //   })
    // }
    return this.touchFile(remotePath)
  }

  openFile = (remotePath) => {
    return new Promise((resolve, reject) => {
      this.sftp.open(remotePath, 'w', (err, fd) => {
        if (err) {
          return reject(err)
        }
        resolve(fd)
      })
    })
  }

  closeFile = (fd) => {
    return new Promise((resolve, reject) => {
      this.sftp.close(fd, err => {
        if (err) {
          return reject(err)
        }
        resolve(true)
      })
    })
  }

  touchFile = (remotePath) => {
    return this.openFile(remotePath)
      .then(this.closeFile)
  }

  /**
   * cp
   *
   * @param {String} from
   * @param {String} to
   * https://github.com/mscdex/ssh2/blob/master/SFTP.md
   * @return {Promise}
   */
  cp (from, to) {
    return this.buildRemoteCommand('cp', from, to)
      .then(cmd => this.runExec(cmd))
      .then(() => 1)
  }

  /**
   * mv
   *
   * @param {String} from
   * @param {String} to
   * https://github.com/mscdex/ssh2/blob/master/SFTP.md
   * @return {Promise}
   */
  mv (from, to) {
    return this.buildRemoteCommand('mv', from, to)
      .then(cmd => this.runExec(cmd))
      .then(() => 1)
  }

  runExec (cmd) {
    return this.execBuffered(cmd)
      .then(({ code, stdout, stderr }) => {
        if (stderr) {
          throw new Error(stderr.trim())
        }
        if (typeof code === 'number' && code !== 0) {
          throw new Error(stdout.trim() || `Command exited with code ${code}`)
        }
        return stdout
      })
  }

  async getFolderSize (folderPath) {
    const platform = await this.getRemoteExecPlatform()
    const cmd = await this.buildRemoteCommand('folder-size', folderPath)
    const output = await this.runExec(cmd)
    return platform === 'windows'
      ? getSizeCountWin(output)
      : getSizeCount(output)
  }

  /**
   * list remote directory
   *
   * @param {String} remotePath
   * @return {Promise} list
   */
  list (remotePath) {
    return new Promise((resolve, reject) => {
      const { sftp } = this
      if (!sftp || typeof sftp.readdir !== 'function') {
        reject(new Error('SFTP is not ready'))
        return
      }
      let settled = false
      const finish = (err, value) => {
        if (settled) {
          return
        }
        settled = true
        clearTimeout(timer)
        if (err) {
          reject(err)
        } else {
          resolve(value)
        }
      }
      const timer = setTimeout(() => {
        finish(new Error('SFTP list timed out'))
      }, 12000)

      const mapList = (list) => {
        const reg = /-/g
        return (list || []).map(item => {
          const {
            filename,
            longname = '',
            attrs = {}
          } = item
          const {
            size, mtime, atime, uid, gid, mode
          } = attrs
          const typeByMode = typeof mode === 'number'
            ? {
                [modeDirectoryValue]: 'd',
                [modeSymbolicValue]: 'l'
              }[mode & modeDirectoryMask]
            : undefined
          return {
            type: typeByMode || longname.substr(0, 1) || '-',
            name: filename,
            size,
            modifyTime: mtime ? mtime * 1000 : undefined,
            accessTime: atime ? atime * 1000 : undefined,
            mode,
            rights: {
              user: longname.substr(1, 3).replace(reg, ''),
              group: longname.substr(4, 3).replace(reg, ''),
              other: longname.substr(7, 3).replace(reg, '')
            },
            owner: uid,
            group: gid
          }
        })
      }

      const readdirOnce = (p) => new Promise((res, rej) => {
        sftp.readdir(p, (err, list) => {
          if (err) rej(err)
          else {
            try { res(mapList(list)) } catch (e) { rej(e) }
          }
        })
      })

      /**
       * Expand symlink prefixes: /work/a → readlink(/work)=/data1/work → /data1/work/a
       */
      const expandSymlinkPrefix = (p) => new Promise((res) => {
        const raw = String(p || '')
        const parts = raw.split('/').filter(Boolean)
        if (!parts.length || typeof sftp.readlink !== 'function') {
          return res(null)
        }
        const tryAt = (idx, base) => {
          if (idx >= parts.length) return res(base || null)
          const next = `${base}/${parts[idx]}`.replace(/\/+/g, '/')
          sftp.readlink(next, (err, target) => {
            if (!err && target) {
              let expanded
              if (String(target).startsWith('/')) {
                expanded = String(target).replace(/\/+$/, '') || '/'
              } else {
                const parent = base || '/'
                expanded = (parent === '/' ? '' : parent) + '/' + target
                expanded = expanded.replace(/\/+/g, '/')
              }
              const rest = parts.slice(idx + 1)
              const full = rest.length
                ? (expanded.replace(/\/+$/, '') + '/' + rest.join('/'))
                : expanded
              return res(full.replace(/\/+/g, '/') || '/')
            }
            // not a symlink at this segment — keep walking
            tryAt(idx + 1, next === '//' ? '/' : next)
          })
        }
        tryAt(0, '')
      })

      const tryReaddir = async (p) => {
        if (!p) return null
        try {
          return await readdirOnce(p)
        } catch (_) {
          return null
        }
      }

      const finishList = async (listed, dirPath) => {
        // Do NOT block directory listing on shell `ls -la` symlink polish.
        // JumpServer/exec often takes multi-seconds per cd; users see a long
        // spinner for every folder. Symlink prefixes that break readdir are
        // still handled below (realpath / expandSymlinkPrefix / resolveViaShell).
        // Optional polish runs with a short budget; on timeout return raw list.
        try {
          const enriched = await Promise.race([
            this.enrichListSymlinks(dirPath, listed),
            new Promise((resolve) => setTimeout(() => resolve(null), 600))
          ])
          return finish(null, enriched || listed)
        } catch (_) {
          return finish(null, listed)
        }
      }

      const run = async () => {
        const path = remotePath || '/'
        try {
          return await finishList(await readdirOnce(path), path)
        } catch (err) {
          // realpath 整段
          if (typeof sftp.realpath === 'function') {
            try {
              const rp = await new Promise((res, rej) => {
                sftp.realpath(path, (e, t) => e ? rej(e) : res(t))
              })
              if (rp && rp !== path) {
                const listed = await tryReaddir(rp)
                if (listed) return await finishList(listed, path)
              }
            } catch (_) {}
          }
          // 逐级展开软链前缀（/work → /data1/work）
          try {
            const expanded = await expandSymlinkPrefix(path)
            if (expanded && expanded !== path) {
              const listed = await tryReaddir(expanded)
              if (listed) return await finishList(listed, path)
            }
          } catch (_) {}
          // shell cd 跟随软链得到物理路径，再 SFTP readdir
          let physical = null
          try {
            physical = await this.resolveViaShell(path)
            if (physical && physical !== path) {
              const listed = await tryReaddir(physical)
              if (listed) return await finishList(listed, path)
            }
          } catch (_) {}
          // SFTP 对软链/物理路径都列不出时：直接用 shell ls（与终端 cd 一致）
          // 常见于 OpenSSH FollowSymLinks/chroot 与 shell 可见性不一致
          try {
            const viaShell = await this.listViaShell(path)
            if (viaShell && Array.isArray(viaShell)) {
              return await finishList(viaShell, path)
            }
          } catch (_) {}
          if (physical && physical !== path) {
            try {
              const viaShell = await this.listViaShell(physical)
              if (viaShell && Array.isArray(viaShell)) {
                return await finishList(viaShell, path)
              }
            } catch (_) {}
          }
          return finish(err)
        }
      }
      run()
    })
  }

  /**
   * JumpServer / 部分 OpenSSH readdir 会把软链报成普通目录。
   * 用 shell ls -la（与终端一致）一次查出本目录软链及目标，标回 list。
   */
  async enrichListSymlinks (dirPath, list) {
    if (!Array.isArray(list) || !list.length) return list
    let map
    try {
      map = await this.detectDirSymlinks(dirPath)
    } catch (e) {
      console.debug('enrichListSymlinks failed', dirPath, e?.message || e)
      return list
    }
    if (!map || !map.size) return list
    return list.map(item => {
      const t = map.get(item.name)
      if (!t) return item
      return {
        ...item,
        type: 'l',
        linkTarget: t
      }
    })
  }

  detectDirSymlinks (dirPath) {
    const p = String(dirPath || '/').replace(/'/g, "'\\''")
    // 关颜色，避免 ANSI 干扰解析；ls -la 比 find -printf 更通用
    const cmd = "LS_COLORS= ls -la --color=never '" + p + "' 2>/dev/null || LS_COLORS= ls -la '" + p + "' 2>/dev/null || ls -l '" + p + "'"
    return this._execShellCapture(cmd).then(({ out, errOut, code }) => {
      const map = this._parseLsSymlinkMap(out)
      if (!map.size && errOut) {
        console.debug('detectDirSymlinks empty', dirPath, errOut, code)
      }
      return map
    })
  }

  _parseLsSymlinkMap (text) {
    const map = new Map()
    const stripAnsi = (s) => String(s || '').replace(/\u001b\[[0-9;]*m/g, '')
    const lines = stripAnsi(text).replace(/\r/g, '').split('\n')
    for (const raw of lines) {
      const line = raw.trimEnd()
      if (!line || line[0] !== 'l') continue
      const arrow = line.indexOf(' -> ')
      if (arrow < 0) continue
      const target = line.slice(arrow + 4).trim()
      const parts = line.slice(0, arrow).trim().split(/\s+/)
      const name = parts[parts.length - 1]
      if (name && name !== '.' && name !== '..' && target) {
        map.set(name, target)
      }
    }
    return map
  }

  /**
   * Follow symlinks the same way an interactive shell does: cd + pwd -P.
   * Uses the SSH connection already bound to this SFTP session (not a separate
   * tab lookup), so it still works when client-side execCmd cannot find a term.
   */
  resolveViaShell (remotePath) {
    return this._execShellCapture(
      `cd '${String(remotePath || '/').replace(/'/g, `'\\''`)}' && pwd -P`
    ).then(({ out, errOut, code }) => {
      const line = out.replace(/\r/g, '').split('\n').map(s => s.trim()).find(Boolean)
      if (line) return line
      throw new Error(errOut || `cd failed (code ${code})`)
    })
  }

  /**
   * List a directory via shell when SFTP readdir cannot follow symlinks.
   * Same shape as normal list() entries (name / type / size / …).
   */
  listViaShell (remotePath) {
    const p = String(remotePath || '/').replace(/'/g, `'\\''`)
    // Prefer GNU ls; fall back to plain -la / -1pA if options unsupported.
    const cmd = `cd '${p}' && (ls -la --time-style=+%s 2>/dev/null || ls -la 2>/dev/null || ls -1pA)`
    return this._execShellCapture(cmd).then(({ out, errOut, code }) => {
      const text = String(out || '').replace(/\r/g, '')
      if (!text.trim()) {
        throw new Error(errOut || `ls failed (code ${code})`)
      }
      const long = this._parseLsLong(text)
      if (long.length) return long
      // Plain name listing (ls -1pA): dirs end with /
      return text.split('\n')
        .map(s => s.trim())
        .filter(Boolean)
        .filter(name => name !== '.' && name !== '..' && !/^total\s/i.test(name))
        .map(name => {
          const isDirectory = name.endsWith('/')
          const n = isDirectory ? name.slice(0, -1) : name
          return {
            type: isDirectory ? 'd' : '-',
            name: n,
            size: 0,
            modifyTime: undefined,
            accessTime: undefined,
            mode: undefined,
            rights: { user: '', group: '', other: '' },
            owner: undefined,
            group: undefined
          }
        })
        .filter(e => e.name)
    })
  }

  _execShellCapture (cmd) {
    return new Promise((resolve, reject) => {
      const client = this.client || this.conn
      if (!client || typeof client.exec !== 'function') {
        reject(new Error('Exec channel not supported for this session type'))
        return
      }
      const openTimer = setTimeout(() => {
        reject(new Error('SSH exec channel did not open'))
      }, 10000)
      try {
        client.exec(cmd, this.getExecOpts ? this.getExecOpts() : {}, (err, stream) => {
          clearTimeout(openTimer)
          if (err) {
            reject(err)
            return
          }
          if (!stream) {
            reject(new Error('empty exec stream'))
            return
          }
          let out = ''
          let errOut = ''
          stream.on('data', (d) => { out += d.toString() })
          if (stream.stderr) {
            stream.stderr.on('data', (d) => { errOut += d.toString() })
          }
          stream.on('close', (code) => {
            resolve({ out, errOut, code })
          })
        })
      } catch (e) {
        clearTimeout(openTimer)
        reject(e)
      }
    })
  }

  _parseLsLong (text) {
    const lines = String(text || '').replace(/\r/g, '').split('\n')
    const entries = []
    // drwxr-xr-x  2 user group 4096 1710000000 name
    // or without epoch: drwxr-xr-x  2 user group 4096 Oct 30 10:00 name
    const re = /^([dl\-bcps])([rwxstST\-]{9})\s+\d+\s+\S+\s+\S+\s+(\d+)\s+(?:\d{8,}|[A-Za-z]{3}\s+\d+\s+[\d:]+)\s+(.+)$/
    for (const raw of lines) {
      const line = raw.trimEnd()
      if (!line || /^total\s/i.test(line)) continue
      const m = line.match(re)
      if (!m) continue
      let name = m[4]
      let linkTarget = ''
      const kind = m[1]
      if (kind === 'l') {
        const arrow = name.indexOf(' -> ')
        if (arrow >= 0) {
          linkTarget = name.slice(arrow + 4).trim()
          name = name.slice(0, arrow)
        }
      }
      if (!name || name === '.' || name === '..') continue
      const isDir = kind === 'd' || kind === 'l'
      entries.push({
        type: kind,
        name,
        size: Number(m[3]) || 0,
        modifyTime: undefined,
        accessTime: undefined,
        mode: undefined,
        rights: {
          user: m[2].substr(0, 3).replace(/-/g, ''),
          group: m[2].substr(3, 3).replace(/-/g, ''),
          other: m[2].substr(6, 3).replace(/-/g, '')
        },
        owner: undefined,
        group: undefined,
        isDirectory: isDir,
        ...(linkTarget ? { linkTarget } : {})
      })
    }
    return entries
  }

  /**
   * mkdir
   *
   * @param {String} remotePath
   * @param {Object} attributes
   * An object with the following valid properties:

      mode - integer - Mode/permissions for the resource.
      uid - integer - User ID of the resource.
      gid - integer - Group ID of the resource.
      size - integer - Resource size in bytes.
      atime - integer - UNIX timestamp of the access time of the resource.
      mtime - integer - UNIX timestamp of the modified time of the resource.

      When supplying an ATTRS object to one of the SFTP methods:
      atime and mtime can be either a Date instance or a UNIX timestamp.
      mode can either be an integer or a string containing an octal number.
   * https://github.com/mscdex/ssh2/blob/master/SFTP.md
   * @return {Promise}
   */
  mkdir (remotePath, options = {}) {
    return new Promise((resolve, reject) => {
      const { sftp } = this
      sftp.mkdir(remotePath, options, err => {
        if (err) reject(err)
        else resolve(1)
      })
    })
  }

  /**
   * stat
   *
   * @param {String} remotePath
   * https://github.com/mscdex/ssh2/blob/master/SFTP.md
   * @return {Promise} stat
   *  stats.isDirectory()
      stats.isFile()
      stats.isBlockDevice()
      stats.isCharacterDevice()
      stats.isSymbolicLink()
      stats.isFIFO()
      stats.isSocket()
   */
  stat (remotePath) {
    return new Promise((resolve, reject) => {
      const { sftp } = this
      sftp.stat(remotePath, (err, stat) => {
        if (err) reject(err)
        else {
          resolve(
            Object.assign(stat, {
              isDirectory: stat.isDirectory()
            })
          )
        }
      })
    })
  }

  /**
   * readlink
   *
   * @param {String} remotePath
   * https://github.com/mscdex/ssh2/blob/master/SFTP.md
   * @return {Promise} target
   */
  readlink (remotePath) {
    return new Promise((resolve, reject) => {
      const { sftp } = this
      sftp.readlink(remotePath, (err, target) => {
        if (err) reject(err)
        else resolve(target)
      })
    })
  }

  /**
   * realpath
   *
   * @param {String} remotePath
   * https://github.com/mscdex/ssh2/blob/master/SFTP.md
   * @return {Promise} target
   */
  realpath (remotePath) {
    return new Promise((resolve, reject) => {
      const { sftp } = this
      if (!sftp || typeof sftp.realpath !== 'function') {
        reject(new Error('SFTP is not ready'))
        return
      }
      let settled = false
      const finish = (err, value) => {
        if (settled) {
          return
        }
        settled = true
        clearTimeout(timer)
        if (err) {
          reject(err)
        } else {
          resolve(value)
        }
      }
      const timer = setTimeout(() => {
        finish(new Error('SFTP realpath timed out'))
      }, 8000)
      try {
        sftp.realpath(remotePath, (err, target) => {
          if (err) finish(err)
          else finish(null, target)
        })
      } catch (err) {
        finish(err)
      }
    })
  }

  /**
   * lstat
   *
   * @param {String} remotePath
   * https://github.com/mscdex/ssh2/blob/master/SFTP.md
   * @return {Promise} stat
   *  stats.isDirectory()
      stats.isFile()
      stats.isBlockDevice()
      stats.isCharacterDevice()
      stats.isSymbolicLink()
      stats.isFIFO()
      stats.isSocket()
   */
  lstat (remotePath) {
    return new Promise((resolve, reject) => {
      const { sftp } = this
      sftp.lstat(remotePath, (err, stat) => {
        if (err) reject(err)
        else resolve(stat)
      })
    })
  }

  /**
   * chmod
   *
   * @param {String} remotePath
   * https://github.com/mscdex/ssh2/blob/master/SFTP.md
   * @return {Promise}
   */
  chmod (remotePath, mode) {
    return new Promise((resolve, reject) => {
      const { sftp } = this
      sftp.chmod(remotePath, mode, (err) => {
        if (err) reject(err)
        else resolve(1)
      })
    })
  }

  /**
   * rename
   *
   * @param {String} remotePath
   * @param {String} remotePathNew
   * https://github.com/mscdex/ssh2/blob/master/SFTP.md
   * @return {Promise}
   */
  rename (remotePath, remotePathNew) {
    return new Promise((resolve, reject) => {
      const { sftp } = this
      sftp.rename(remotePath, remotePathNew, (err) => {
        if (err) reject(err)
        else resolve(1)
      })
    })
  }

  /**
   * rm delete single file
   *
   * @param {String} remotePath
   * https://github.com/mscdex/ssh2/blob/master/SFTP.md
   * @return {Promise}
   */
  rmFolder (remotePath) {
    return new Promise((resolve, reject) => {
      const { sftp } = this
      sftp.rmdir(remotePath, (err) => {
        if (err) reject(err)
        else resolve(1)
      })
    })
  }

  /**
   * rm delete single file
   *
   * @param {String} remotePath
   * https://github.com/mscdex/ssh2/blob/master/SFTP.md
   * @return {Promise}
   */
  rm (remotePath) {
    return new Promise((resolve, reject) => {
      const { sftp } = this
      sftp.unlink(remotePath, (err) => {
        if (err) reject(err)
        else resolve(1)
      })
    })
  }

  /**
   * readFile single file
   *
   * @param {String} remotePath
   * https://github.com/mscdex/ssh2/blob/master/SFTP.md
   * @return {Promise}
   */
  readFile (remotePath) {
    return readRemoteFile(this.sftp, remotePath)
  }

  readFileAsBase64 (remotePath) {
    return readRemoteFileAsBase64(this.sftp, remotePath)
  }

  /**
   * writeFile single file
   *
   * @param {String} remotePath
   * https://github.com/mscdex/ssh2/blob/master/SFTP.md
   * @return {Promise}
   */
  writeFile (remotePath, str, mode) {
    return writeRemoteFile(this.sftp, remotePath, str, mode)
  }
  // end
}

exports.Sftp = commonExtends(Sftp)
