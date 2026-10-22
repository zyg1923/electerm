/**
 * web worker
 */

self.insts = {}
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

function createWs (
  type,
  id,
  sftpId = '',
  config
) {
  // init gloabl ws — SFTP talks to the *session* port (not always main :30975)
  const { host, port, tokenElecterm } = config || {}
  if (!host || !port || !tokenElecterm) {
    console.error('ws create missing config', { host, port, hasToken: !!tokenElecterm, type })
    return Promise.resolve(null)
  }
  if (type === 'sftp' && isDeadSessionPort(host, port)) {
    return Promise.resolve(null)
  }
  const wsUrl = `ws://${host}:${port}/${type}/${id}?&sftpId=${sftpId}&token=${tokenElecterm}`
  const ws = new WebSocket(wsUrl)
  ws.s = msg => {
    try {
      ws.send(JSON.stringify(msg))
    } catch (e) {
      console.error('ws send error', e)
    }
  }
  ws.id = id
  ws.once = (callack, id) => {
    const func = (evt) => {
      const arg = JSON.parse(evt.data)
      if (id === arg.id) {
        callack(arg)
        ws.removeEventListener('message', func)
      }
    }
    ws.addEventListener('message', func)
  }
  return new Promise((resolve) => {
    let settled = false
    const done = (value) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(value)
    }
    const timer = setTimeout(() => {
      try { ws.close() } catch (e) {}
      console.warn('ws create timeout', wsUrl)
      done(null)
    }, 15000)
    ws.onopen = () => {
      if (self.insts[ws.id]) {
        ws.dup = true
        ws.close()
        done(null)
      } else {
        done(ws)
      }
    }
    // Do not settle on error alone — Chromium often emits error then close;
    // only close-without-open / timeout means failure (avoid false negatives).
    ws.onerror = () => {
      console.warn('ws create error', wsUrl)
    }
    ws.onclose = () => {
      if (!settled) {
        console.warn('ws create closed before open', wsUrl)
        done(null)
        return
      }
      if (ws.dup) {
        return
      }
      send({
        id: ws.id,
        action: 'close'
      })
      delete self.insts[ws.id]
    }
  })
}

function send (data) {
  self.postMessage(data)
}

async function onMsg (e) {
  const {
    id,
    wsId,
    args,
    action,
    type,
    persist
  } = e.data
  if (action === 'create') {
    let inst = self.insts[id]
    if (inst instanceof WebSocket) {
      if (inst.readyState === WebSocket.OPEN) {
        return send({
          action,
          id,
          persist
        }, '*')
      }
      try { inst.close() } catch (e) {}
      delete self.insts[id]
      inst = null
    }
    if (inst) {
      return false
    }
    const ws = await createWs(...args)
    if (ws) {
      self.insts[id] = ws
      send({
        action,
        persist,
        id
      }, '*')
    } else {
      const cfg = (args && args[3]) || {}
      const kind = (args && args[0]) || type || 'ws'
      if (kind === 'sftp') {
        markDeadSessionPort(cfg.host, cfg.port)
      }
      send({
        action: 'create-failed',
        id,
        error: {
          message: `websocket connect failed (${kind}) ${cfg.host || '?'}:${cfg.port || '?'} — session port dead or token mismatch; reconnect SSH tab`
        }
      }, '*')
    }
    return
  } else if (action === 'once') {
    const ws = self.insts[wsId]
    if (ws) {
      const cb = (data) => {
        send({
          id,
          wsId,
          data
        })
      }
      ws.once(cb, id)
    }
  } else if (action === 'close') {
    const ws = self.insts[wsId]
    if (ws) {
      ws.close()
    }
  } else if (action === 's') {
    const ws = self.insts[wsId]
    if (ws) {
      ws.s(...args)
    }
  } else if (action === 'addEventListener') {
    const ws = self.insts[wsId]
    if (ws) {
      if (!ws.cbs) {
        ws.cbs = {}
      }
      const cb = (e) => {
        send({
          wsId,
          id,
          data: {
            data: e.data
          }
        })
      }
      ws.cbs[id] = cb
      ws.addEventListener(type, cb)
    }
  } else if (action === 'removeEventListener') {
    const ws = self.insts[wsId]
    if (ws && ws.cbs && ws.cbs[id]) {
      ws.removeEventListener(type, ws.cbs[id])
      delete ws.cbs[id]
    }
  }
}

self.addEventListener('message', onMsg)
setTimeout(() => {
  send({
    action: 'worker-init'
  })
}, 10)
