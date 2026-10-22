/**
 * sftp through ws
 */

import generate from './uid'
import Transfer from './transfer'
import { transferTypeMap, instSftpKeys as keys } from './constants'
import initWs from './ws'

const transferKeys = Object.keys(transferTypeMap)

class Sftp {
  async init (terminalId, port) {
    const id = generate()
    const ws = await initWs('sftp', id, terminalId, undefined, port)
    if (!ws) {
      throw new Error('sftp websocket unavailable (backend not ready or session closed)')
    }
    this.ws = ws
    this.id = id
    this.terminalId = terminalId
    this.port = port
    ws.s({
      action: 'sftp-new',
      id,
      type: this.type,
      terminalId
    })
    const th = this
    this.ws = ws
    keys.forEach(func => {
      th[func] = async (...args) => {
        if (transferKeys.includes(func)) {
          return Transfer({
            sftpId: id,
            isFtp: this.type === 'ftp',
            ...args[0],
            terminalId,
            type: func,
            port
          })
        }
        const fid = generate()
        const uid = func + ':' + fid
        // let ws = await initWs()
        return new Promise((resolve, reject) => {
          let settled = false
          const timer = setTimeout(() => {
            done(new Error(func + ' timed out'))
          }, 15000)
          const done = (err, data) => {
            if (settled) {
              return
            }
            settled = true
            clearTimeout(timer)
            if (err) {
              reject(err)
            } else {
              resolve(data)
            }
          }
          // Register the reply handler before sending, so a fast response
          // cannot arrive before the listener exists and leave the caller hanging.
          ws.once((arg) => {
            if (!arg || arg.error) {
              const message = arg?.error?.message || (func + ' failed')
              console.debug('sftp error', message)
              return done(new Error(message))
            }
            done(null, arg.data)
          }, uid)
          ws.s({
            action: 'sftp-func',
            id,
            uid,
            func,
            args,
            terminalId,
            type: this.type
          })
        })
      }
    })
  }

  async destroy () {
    const { ws } = this
    if (!ws) {
      return
    }
    try {
      ws.s({
        action: 'sftp-destroy',
        id: this.id,
        terminalId: this.terminalId
      })
    } catch (e) {}
    try {
      ws.close()
    } catch (e) {}
  }
}

export default async (terminalId, type = 'sftp', port) => {
  const sftp = new Sftp()
  sftp.type = type
  await sftp.init(terminalId, port)
  return sftp
}
