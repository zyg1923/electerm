/**
 * transfer class
 */

const fs = require('original-fs')
const tar = require('tar')
const _ = require('../lib/lodash.js')
const log = require('../common/log')
const { acquireSftpChannel, releaseSftpChannel } = require('./sftp-channel-pool')

const { FolderTransfer } = require('ssh2-scp/folder-transfer')

class Transfer {
  constructor ({
    remotePath,
    localPath,
    options = {},
    id,
    type = 'download',
    sftp,
    conn,
    sftpId,
    isDirectory = false,
    ws,
    encode = 'utf8'
  }) {
    this.id = id
    const isd = type === 'download'
    this.src = isd ? sftp : fs
    this.dst = isd ? fs : sftp
    this.sftp = sftp
    this.ownsSftp = false
    this.sftpId = sftpId
    this.srcPath = isd ? remotePath : localPath
    this.dstPath = !isd ? remotePath : localPath
    this.conn = conn
    this.pausing = false
    this.hadError = false
    this.isUpload = isd
    this.isDirectory = isDirectory
    this.options = options
    // One thread owns one user-sized slice (e.g. 64MB). Reads inside that
    // slice stay at most 8MB so the shared buffer does not grow with slice size.
    const rawChunk = Number(options.chunkSize) || 32768
    const rawConc = Number(options.concurrency) || 64
    this.chunkSize = Math.max(4096, Math.min(8 * 1024 * 1024 * 1024, rawChunk))
    this.concurrency = Math.max(1, Math.min(256, rawConc))
    this.mode = options.mode
    this.encode = encode
    this.onData = _.throttle((data) => {
      ws.s({
        id: 'transfer:data:' + id,
        data
      })
    }, 200)
    this.timers = {}

    this.ws = ws
    this.initTransfer(type)
  }

  bindConnLifeCycle = () => {
    const conn = this.conn
    if (!conn || this._connBound) {
      return
    }
    this._connBound = true
    this._onConnGone = () => {
      if (this._notified || this.onDestroy) {
        return
      }
      this.onError(new Error('连接已断开'))
      this.destroy({ silent: true })
    }
    try {
      conn.once('close', this._onConnGone)
      conn.once('end', this._onConnGone)
      conn.once('error', this._onConnGone)
    } catch (e) {}
  }

  shouldUseSsh2ScpTransfer = () => {
    if ((this.src && this.src.isSshFsFallback) || (this.dst && this.dst.isSshFsFallback)) {
      return true
    }
    return false
  }

  initTransfer = async (type) => {
    this.bindConnLifeCycle()
    // For regular file transfers (not folder transfers, not SSH FS fallback),
    // create a separate SFTP channel on the same SSH connection so that
    // directory listing and other SFTP operations remain responsive.
    // Each transfer gets its own dedicated channel and closes it when done.
    if (
      !this.isDirectory &&
      this.conn &&
      !this.shouldUseSsh2ScpTransfer()
    ) {
      try {
        const poolSize = Math.max(
          1,
          Number(this.options?.poolSize) || Number(this.concurrency) || 1
        )
        const separateSftp = await acquireSftpChannel(this.conn, poolSize)
        this.sftp = separateSftp
        this.ownsSftp = true
        this.pooledSftp = true
        const isd = type === 'download'
        this.src = isd ? separateSftp : fs
        this.dst = isd ? fs : separateSftp
      } catch (e) {
        // Fallback to the shared SFTP channel (src/dst already set in constructor)
      }
    }

    if (this.shouldUseFolderTransfer(type)) {
      return this.ssh2ScpFolderTransfer(type)
    }
    // Byte resume needs fastXfer; ssh2-scp path always rewrites from 0
    if (this.shouldUseSsh2ScpTransfer() && !(Number(this.options?.startFrom) > 0)) {
      return this.ssh2ScpTransfer(type)
    }
    this.fastXfer(type)
  }

  shouldUseFolderTransfer = (type) => {
    return this.isDirectory &&
      this.conn
  }

  ssh2ScpFolderTransfer = async (type) => {
    try {
      const remotePath = type === 'download' ? this.srcPath : this.dstPath
      const localPath = type === 'download' ? this.dstPath : this.srcPath
      const folderOpts = {
        type,
        remotePath,
        localPath,
        chunkSize: this.chunkSize,
        onProgress: (transferred, total) => {
          this.onData({
            transferred,
            total
          })
        }
      }
      if (this.encode !== 'utf8') {
        folderOpts.iconv = require('iconv-lite')
        folderOpts.encoding = this.encode
      }
      this.scpTransfer = new FolderTransfer(this.conn, tar, folderOpts)
      await this.scpTransfer.startTransfer()
      const state = this.scpTransfer.getState
        ? this.scpTransfer.getState()
        : {}
      this.onEnd({
        transferred: state.transferred,
        size: state.total
      })
    } catch (err) {
      this.onError(err)
    }
  }

  ssh2ScpTransfer = async (type) => {
    try {
      const sshFs = type === 'download' ? this.src : this.dst
      const remotePath = type === 'download' ? this.srcPath : this.dstPath
      const localPath = type === 'download' ? this.dstPath : this.srcPath
      const { Transfer: Ssh2ScpTransfer } = require('ssh2-scp/transfer')
      this.scpTransfer = new Ssh2ScpTransfer(sshFs, {
        type,
        remotePath,
        localPath,
        chunkSize: this.chunkSize,
        onProgress: (transferred) => {
          const n = typeof transferred === 'object' && transferred !== null
            ? Number(transferred.transferred) || 0
            : Number(transferred) || 0
          const now = Date.now()
          if (!this._scpPrev) {
            this._scpPrev = { t: now, n: 0 }
          }
          const dt = Math.max(0.001, (now - this._scpPrev.t) / 1000)
          const d = Math.max(0, n - this._scpPrev.n)
          this._scpPrev = { t: now, n }
          this.onData({
            transferred: n,
            total: this.fsize || n,
            threads: [{ id: 1, bytes: n, speedBps: d / dt }],
            slots: [n]
          })
        }
      })
      await this.scpTransfer.startTransfer()
      this.onEnd()
    } catch (err) {
      this.onError(err)
    }
  }

  tryCreateBuffer = (size) => {
    try {
      return Buffer.allocUnsafe(size)
    } catch (ex) {
      return ex
    }
  }

  // from https://github.com/mscdex/ssh2-streams/blob/master/lib/sftp.js
  fastXfer () {
    const { src, srcPath } = this
    src.open(srcPath, 'r', this.onSrcOpen)
  }

  onSrcOpen = (err, sourceHandle) => {
    if (err) {
      return this.onError(err)
    }
    if (this.onDestroy) {
      return
    }
    const { src } = this
    const th = this

    th.srcHandle = sourceHandle

    src.fstat(th.srcHandle, this.tryStat)
  }

  tryStat = (err, attrs) => {
    const { src, dst, srcPath, dstPath } = this
    const th = this
    if (err) {
      if (src !== fs) {
        // Try stat() for sftp servers that may not support fstat() for
        // whatever reason
        src.stat(srcPath, (err_, attrs_) => {
          if (err_) {
            return th.onError(err_)
          }
          this.tryStat(null, attrs_)
        })
        return
      }
      return th.onError(err)
    }
    this.fsize = attrs.size
    let startFrom = Math.max(0, Number(this.options?.startFrom) || 0)
    if (startFrom > attrs.size) {
      startFrom = 0
    }
    if (attrs.size > 0 && startFrom >= attrs.size) {
      this.startFrom = attrs.size
      this.onData({
        transferred: attrs.size,
        total: attrs.size
      })
      return this.onEnd({
        transferred: attrs.size,
        size: attrs.size
      })
    }
    this.startFrom = startFrom
    if (startFrom > 0) {
      dst.open(dstPath, 'r+', (err, handle) => {
        if (err) {
          this.startFrom = 0
          return dst.open(dstPath, 'w', this.onDstOpen)
        }
        this.onDstOpen(null, handle)
      })
      return
    }
    dst.open(dstPath, 'w', this.onDstOpen)
  }

  onDstOpen = (err, destHandle) => {
    if (err) {
      return this.onError(err)
    }

    if (this.onDestroy) {
      return
    }

    let {
      concurrency,
      chunkSize,
      mode
    } = this
    const { src, dst, dstPath } = this
    const th = this
    // Logical slice is the setting (64MB). Socket reads are 512KB so the
    // progress bar and per-thread speed move smoothly instead of jumping
    // by a whole 8MB whenever one read finishes.
    const readWindow = Math.min(chunkSize, 512 * 1024)

    // internal state variables — startFrom enables byte-level resume
    const startFrom = Math.max(0, Number(th.startFrom) || 0)
    let pdst = startFrom
    let total = startFrom
    let bufsize = readWindow * concurrency

    const { fsize } = this
    const remaining = Math.max(0, fsize - startFrom)

    th.dstHandle = destHandle

    let hadError = false
    /** Per concurrent slot stats — real thread transferred + windowed speed */
    th.slotBytes = []
    th.slotWindowBytes = []
    th.slotWindowStart = Date.now()
    th.slotState = []
    th.slotHistory = []
    th.slotDoneCount = []
    th.slotDoneBytes = []
    th.chunkSeq = 0

    const archiveChunk = (slotId, st) => {
      if (!st || st._archived || !(st.size > 0) || st.transferred < st.size) {
        return
      }
      st._archived = true
      st.status = '完成'
      if (!th.slotHistory[slotId]) th.slotHistory[slotId] = []
      th.slotHistory[slotId].push({
        chunkNo: st.chunkNo,
        offset: st.offset,
        size: st.size
      })
      th.slotDoneCount[slotId] = (th.slotDoneCount[slotId] || 0) + 1
      th.slotDoneBytes[slotId] = (th.slotDoneBytes[slotId] || 0) + st.size
    }

    const buildThreads = () => {
      const now = Date.now()
      const dt = Math.max(0.05, (now - (th.slotWindowStart || now)) / 1000)
      return (th.slotBytes || []).map((bytes, i) => {
        const win = Number(th.slotWindowBytes[i]) || 0
        const st = th.slotState[i] || {}
        const size = Number(st.size) || 0
        const done = Number(st.transferred) || 0
        const speedBps = Math.round(win / dt)
        const history = (th.slotHistory[i] || []).filter(h => h.chunkNo !== st.chunkNo)
        const doneBytes = history.reduce((sum, h) => sum + (Number(h.size) || 0), 0)
        let status = st.status || '进行中'
        if (size > 0 && done >= size) {
          status = '完成'
        }
        return {
          id: i + 1,
          chunkNo: st.chunkNo || 0,
          offset: Number(st.offset) || 0,
          size,
          transferred: done,
          bytes: Number(bytes) || 0,
          speedBps,
          percent: size > 0 ? Math.min(100, Math.floor(done * 100 / size)) : 0,
          status,
          doneCount: history.length,
          doneBytes,
          doneChunks: history.map(h => ({
            chunkNo: h.chunkNo,
            size: h.size,
            offset: h.offset
          }))
        }
      })
    }

    const beginChunk = (slotId, offset, len) => {
      const prev = th.slotState[slotId]
      if (prev) archiveChunk(slotId, prev)
      th.chunkSeq += 1
      th.slotState[slotId] = {
        chunkNo: th.chunkSeq,
        offset,
        size: len,
        transferred: 0,
        status: '进行中'
      }
    }

    const onstep = (transferred, nb, fileSize, slotId) => {
      const n = Math.max(0, Number(nb) || 0)
      if (
        slotId != null &&
        slotId >= 0 &&
        Array.isArray(th.slotBytes) &&
        slotId < th.slotBytes.length
      ) {
        th.slotBytes[slotId] += n
        th.slotWindowBytes[slotId] += n
        const st = th.slotState[slotId]
        if (st) {
          st.transferred = Math.min(st.size || st.transferred + n, st.transferred + n)
          if (st.size > 0 && st.transferred >= st.size) {
            st.status = '完成'
          }
        }
      }
      this.onData({
        transferred,
        total: fileSize || this.fsize || 0,
        slots: th.slotBytes.slice(),
        threads: buildThreads()
      })
    }

    function onerror (err) {
      if (hadError) return
      hadError = true
      if (err) th.hadError = true
      const canCloseSrc = th.srcHandle && (src === fs || (src.outgoing && src.outgoing.state === 'open'))
      const canCloseDst = th.dstHandle && (dst === fs || (dst.outgoing && dst.outgoing.state === 'open'))

      const closeHandles = () => {
        let left = 0
        if (canCloseSrc) ++left
        if (canCloseDst) ++left
        const finish = () => {
          if (--left === 0) {
            if (err) th.onError(err)
            else th.onEnd()
          }
        }
        if (left === 0) {
          if (err) th.onError(err)
          else th.onEnd()
          return
        }
        if (canCloseSrc) {
          src.close(th.srcHandle, () => {
            th.srcHandle = undefined
            finish()
          })
        }
        if (canCloseDst) {
          dst.close(th.dstHandle, () => {
            th.dstHandle = undefined
            finish()
          })
        }
      }

      // Do not preserve source file mtime on destination after transfer.
      // The uploaded/downloaded file should have the transfer time as both
      // create time and modify time, which is the common practice for
      // SFTP/FTP clients (e.g. OpenSSH sftp, FileZilla).
      closeHandles()
    }

    if (fsize <= 0 || remaining <= 0) {
      return onerror()
    }

    // Use less memory where possible
    while (bufsize > remaining) {
      if (concurrency === 1) {
        bufsize = Math.min(readWindow, remaining)
        break
      }
      bufsize -= readWindow
      --concurrency
    }

    th.slotBytes = new Array(concurrency).fill(0)
    th.slotWindowBytes = new Array(concurrency).fill(0)
    th.slotWindowStart = Date.now()

    const readbuf = th.tryCreateBuffer(bufsize)
    if (readbuf instanceof Error) {
      return th.onError(readbuf)
    }

    if (startFrom > 0) {
      onstep(total, 0, fsize, null)
    }

    if (mode !== undefined) {
      dst.fchmod(th.dstHandle, mode, function tryAgain (err) {
        if (err) {
          // Try chmod() for sftp servers that may not support fchmod() for
          // whatever reason
          dst.chmod(dstPath, mode, function (err_) {
            tryAgain()
          })
          return
        }
        startReads()
      })
    } else {
      startReads()
    }

    function onread (err, nb, data, dstpos, datapos, readLen, logicalLeft, slotId) {
      if (hadError) {
        return
      }
      if (err) {
        return onerror(err)
      }

      if (th.onDestroy) {
        return
      }

      datapos = datapos || 0

      dst.write(th.dstHandle, readbuf, datapos, nb, dstpos, writeCb)

      function writeCb (err) {
        if (hadError) {
          return
        }
        if (err) {
          return onerror(err)
        }

        total += nb
        onstep(total, nb, fsize, slotId)

        if (nb < readLen) {
          return singleRead(datapos, dstpos + nb, readLen - nb, logicalLeft - nb, slotId, false)
        }

        const left = logicalLeft - nb
        if (left > 0) {
          const nread = Math.min(readWindow, left)
          return singleRead(slotId * readWindow, dstpos + nb, nread, left, slotId, false)
        }

        const st = th.slotState[slotId]
        if (st) {
          st.status = '完成'
          archiveChunk(slotId, st)
        }

        if (total === fsize || pdst >= fsize) {
          return total === fsize ? onerror() : undefined
        }

        const logical = (pdst + chunkSize > fsize ? fsize - pdst : chunkSize)
        const nread = Math.min(readWindow, logical)
        const filePos = pdst
        pdst += logical
        singleRead(slotId * readWindow, filePos, nread, logical, slotId, true)
      }
    }

    function singleRead (psrc, pdstPos, readLen, logicalLen, slotId, isNewChunk = true) {
      if (th.onDestroy || hadError) {
        return
      }
      if (isNewChunk) {
        beginChunk(slotId, pdstPos, logicalLen)
      }
      if (th.pausing) {
        th.timers[psrc + ':' + pdstPos] = setTimeout(() => {
          singleRead(psrc, pdstPos, readLen, logicalLen, slotId, false)
        }, 2)
        return
      }
      src.read(
        th.srcHandle,
        readbuf,
        psrc,
        readLen,
        pdstPos,
        (err, nb, data) => {
          onread(err, nb, data, pdstPos, psrc, readLen, logicalLen, slotId)
        }
      )
    }

    function startReads () {
      let reads = 0
      while (pdst < fsize && reads < concurrency) {
        const logical = (pdst + chunkSize > fsize ? fsize - pdst : chunkSize)
        const nread = Math.min(readWindow, logical)
        const filePos = pdst
        pdst += logical
        singleRead(reads * readWindow, filePos, nread, logical, reads, true)
        ++reads
      }
    }
  }

  closeOwnedSftp = () => {
    if (this._sftpReleased) {
      return
    }
    if (!(this.ownsSftp && this.sftp)) {
      return
    }
    const channel = this.sftp
    const broken = !!this.hadError
    this._sftpReleased = true
    this.ownsSftp = false
    this.sftp = null
    if (this.pooledSftp && this.conn) {
      releaseSftpChannel(this.conn, channel, { broken })
      return
    }
    try {
      channel.end && channel.end()
    } catch (e) {
      log.error(e)
    }
  }

  onEnd = (data = null, id = this.id, ws = this.ws) => {
    if (this._notified) {
      return
    }
    this._notified = true
    if (this.onData && this.onData.flush) {
      this.onData.flush()
    }
    this.closeOwnedSftp()
    ws?.s({
      id: 'transfer:end:' + id,
      data
    })
  }

  onError = (err = '', id = this.id, ws = this.ws) => {
    if (!err) {
      return this.onEnd()
    }
    if (this._notified) {
      return
    }
    this._notified = true
    this.closeOwnedSftp()
    ws && ws.s({
      id: 'transfer:err:' + id,
      error: {
        message: err.message,
        stack: err.stack
      }
    })
  }

  pause = () => {
    this.pausing = true
    this.scpTransfer && this.scpTransfer.pause && this.scpTransfer.pause()
  }

  resume = () => {
    this.pausing = false
    this.scpTransfer && this.scpTransfer.resume && this.scpTransfer.resume()
  }

  kill = () => {
    if (this._killed) {
      return
    }
    this._killed = true
    // Clear pause timers so they cannot reopen reads after destroy
    if (this.timers) {
      Object.keys(this.timers).forEach(k => {
        clearTimeout(this.timers[k])
        this.timers[k] = null
      })
      this.timers = null
    }
    const src = this.src
    const dst = this.dst
    const srcHandle = this.srcHandle
    const dstHandle = this.dstHandle
    // Close local/remote handles immediately — delayed close leaves Windows locks
    if (src && srcHandle != null && typeof src.close === 'function') {
      try {
        src.close(srcHandle, () => {})
      } catch (e) {
        log.error(e)
      }
    }
    if (dst && dstHandle != null && typeof dst.close === 'function') {
      try {
        dst.close(dstHandle, () => {})
      } catch (e) {
        log.error(e)
      }
    }
    this.srcHandle = null
    this.dstHandle = null
    if (this.ownsSftp && this.sftp) {
      this.closeOwnedSftp()
    }
    this.src = null
    this.dst = null
  }

  destroy = ({ silent = false } = {}) => {
    this.onDestroy = true
    this.pausing = false
    try {
      this.scpTransfer && this.scpTransfer.destroy && this.scpTransfer.destroy()
    } catch (e) {}
    // Close file handles now (not after 200ms) so folders can be deleted
    this.kill()
    if (!silent && !this._notified && this.ws) {
      this.onError(new Error('连接已断开'))
    }
    if (this.ws) {
      try {
        this.ws.close()
      } catch (e) {}
      this.ws = null
    }
  }

  // end
}

module.exports = {
  Transfer,
  transferKeys: [
    'pause',
    'resume',
    'destroy'
  ]
}
