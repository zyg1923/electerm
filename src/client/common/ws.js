/**
 * ws function for sftp/file transfer communication
 */

import generate from './uid'
import wait from './wait'
import { pick } from 'lodash-es'

const onces = {}
const wss = {}
const persists = {}
const deadSessionPorts = new Map()
const DEAD_PORT_TTL_MS = 20000

function sessionPortKey (host, port) {
  return `${host || ''}:${port}`
}

function isDeadSessionPort (host, port) {
  const until = deadSessionPorts.get(sessionPortKey(host, port))
  if (!until) {
    return false
  }
  if (Date.now() > until) {
    deadSessionPorts.delete(sessionPortKey(host, port))
    return false
  }
  return true
}

function markDeadSessionPort (host, port) {
  if (port == null || port === '') {
    return
  }
  deadSessionPorts.set(sessionPortKey(host, port), Date.now() + DEAD_PORT_TTL_MS)
}

function send (data) {
  window.worker.postMessage(data)
}

class Ws {
  constructor (id, persist) {
    this.id = id
    this.persist = !!persist
  }

  onceIds = []

  s (data) {
    send({
      action: 's',
      args: [data],
      wsId: this.id
    })
  }

  async once (func, id) {
    const maxWait = 300
    let waited = 0
    while (this.closed) {
      if (++waited >= maxWait) {
        console.warn('ws once timeout waiting for reconnection', id)
        func({
          error: {
            message: 'sftp connection closed'
          }
        })
        return
      }
      await wait(100)
    }
    this.onceIds.push(id)
    onces[id] = {
      resolve: (...args) => {
        func(...args)
        delete onces[id]
        this.onceIds = this.onceIds.filter(d => d !== id)
      }
    }
    send({
      id,
      wsId: this.id,
      action: 'once'
    })
  }

  addEventListener (type = 'message', cb = this.cb) {
    this.cb = cb
    const id = generate()
    if (!this.eids) {
      this.eids = new Set()
    }
    if (!this.cbToId) {
      this.cbToId = new Map()
    }
    this.eids.add(id)
    this.cbToId.set(cb, id)
    persists[id] = {
      resolve: cb
    }
    send({
      id,
      wsId: this.id,
      type,
      action: 'addEventListener'
    })
  }

  removeEventListener (type, cb) {
    if (!this.cbToId || !this.cbToId.has(cb)) {
      return
    }
    const id = this.cbToId.get(cb)
    this.cbToId.delete(cb)
    this.eids.delete(id)
    delete persists[id]
    send({
      id,
      wsId: this.id,
      type,
      action: 'removeEventListener'
    })
  }

  onclose () {

  }

  clearOnces () {
    if (this.eids) {
      for (const eid of this.eids) {
        delete persists[eid]
      }
      this.eids.clear()
    }
    if (this.cbToId) {
      this.cbToId.clear()
    }
    const ids = [...this.onceIds]
    ids.forEach(k => {
      delete onces[k]
    })
    this.onceIds = []
  }

  close () {
    this.onclose()
    if (this.persist) {
      this.closed = true
      return
    }
    this.clearOnces()
    send({
      action: 'close',
      wsId: this.id
    })
    delete wss[this.id]
  }
}

function onEvent (e) {
  if (!e || !e.data) {
    return false
  }
  const {
    id,
    data,
    action,
    persist
  } = e.data
  if (wss[id] && action === 'close') {
    const ws = wss[id]
    ws.onclose()
    if (ws.persist) {
      ws.closed = true
    } else {
      ws.clearOnces()
      delete wss[id]
    }
    return
  }
  if (persists[id]) {
    persists[id].resolve(data)
  } else if (onces[id]) {
    if (action === 'create') {
      if (!wss[id]) {
        wss[id] = new Ws(id, persist)
      } else {
        wss[id].addEventListener()
        wss[id].closed = false
      }
      onces[id].resolve(wss[id])
    } else if (action === 'create-failed') {
      const message = e.data?.error?.message || 'websocket connect failed'
      const pending = onces[id]
      delete onces[id]
      const portMatch = /:(\d+)/.exec(message)
      if (portMatch) {
        const hostMatch = /(\d+\.\d+\.\d+\.\d+)/.exec(message)
        markDeadSessionPort(hostMatch ? hostMatch[1] : '127.0.0.1', portMatch[1])
      }
      if (pending.reject) {
        pending.reject(new Error(message))
      } else {
        pending.resolve(null)
      }
      return
    } else {
      onces[id].resolve(data)
    }
    delete onces[id]
  }
}

window.worker.addEventListener('message', onEvent)

export default (type, id, sftpId = '', persist, port) => {
  const opts = pick(window.store.config, [
    'host',
    'port',
    'tokenElecterm',
    'server',
    'urlPath'
  ])
  if (port) {
    opts.port = port
  }
  if (type === 'sftp' && isDeadSessionPort(opts.host, opts.port)) {
    return Promise.reject(new Error(
      `websocket connect failed (${type}) ${opts.host}:${opts.port} — session port dead or token mismatch; reconnect SSH tab`
    ))
  }
  return new Promise((resolve, reject) => {
    send({
      id,
      action: 'create',
      persist,
      type,
      args: [
        type,
        id,
        sftpId,
        opts
      ]
    })
    onces[id] = {
      resolve,
      reject
    }
  })
}
