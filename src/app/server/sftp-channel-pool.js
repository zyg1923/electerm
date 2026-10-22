/**
 * Reuse SFTP channels on one SSH connection.
 * Size follows the user's concurrency setting so channels are not
 * opened and closed for every file.
 */

const pools = new WeakMap()

function openChannel (conn) {
  return new Promise((resolve, reject) => {
    let settled = false
    const timer = setTimeout(() => {
      settled = true
      reject(new Error('sftp channel timeout'))
    }, 8000)
    conn.sftp((err, sftp) => {
      clearTimeout(timer)
      if (settled) {
        try {
          sftp && sftp.end && sftp.end()
        } catch (e) {}
        return
      }
      if (err) {
        return reject(err)
      }
      resolve(sftp)
    })
  })
}

function getPool (conn, max) {
  let pool = pools.get(conn)
  if (!pool) {
    pool = {
      max: Math.max(1, Number(max) || 1),
      live: 0,
      idle: [],
      waiters: []
    }
    pools.set(conn, pool)
    const drop = () => {
      pools.delete(conn)
      for (const ch of pool.idle) {
        try { ch.end && ch.end() } catch (e) {}
      }
      pool.idle = []
      pool.waiters = []
    }
    try {
      conn.once('close', drop)
      conn.once('end', drop)
    } catch (e) {}
  }
  pool.max = Math.max(1, Number(max) || pool.max || 1)
  trimIdle(pool)
  return pool
}

function trimIdle (pool) {
  const healthy = []
  for (const ch of pool.idle) {
    if (!channelAlive(ch)) {
      pool.live = Math.max(0, pool.live - 1)
      try { ch.end && ch.end() } catch (e) {}
    } else {
      healthy.push(ch)
    }
  }
  const inUse = Math.max(0, pool.live - healthy.length)
  const keep = Math.max(0, pool.max - inUse)
  while (healthy.length > keep) {
    const ch = healthy.pop()
    pool.live = Math.max(0, pool.live - 1)
    try { ch.end && ch.end() } catch (e) {}
  }
  pool.idle = healthy
}

function channelAlive (ch) {
  if (!ch) return false
  if (ch.destroyed) return false
  const st = ch.outgoing && ch.outgoing.state
  if (st && st !== 'open') return false
  return true
}

async function acquireSftpChannel (conn, max) {
  const pool = getPool(conn, max)
  while (pool.idle.length) {
    const ch = pool.idle.pop()
    if (channelAlive(ch)) {
      return ch
    }
    pool.live = Math.max(0, pool.live - 1)
  }
  if (pool.live < pool.max) {
    pool.live += 1
    try {
      return await openChannel(conn)
    } catch (err) {
      pool.live = Math.max(0, pool.live - 1)
      throw err
    }
  }
  return new Promise((resolve, reject) => {
    pool.waiters.push({ resolve, reject })
  })
}

function releaseSftpChannel (conn, channel, { broken = false } = {}) {
  const pool = pools.get(conn)
  if (!pool) {
    try { channel && channel.end && channel.end() } catch (e) {}
    return
  }
  if (broken || !channelAlive(channel)) {
    pool.live = Math.max(0, pool.live - 1)
    try { channel && channel.end && channel.end() } catch (e) {}
    const waiter = pool.waiters.shift()
    if (waiter && pool.live < pool.max) {
      pool.live += 1
      openChannel(conn).then(waiter.resolve).catch((err) => {
        pool.live = Math.max(0, pool.live - 1)
        waiter.reject(err)
      })
    }
    return
  }
  const waiter = pool.waiters.shift()
  if (waiter) {
    waiter.resolve(channel)
    return
  }
  pool.idle.push(channel)
  trimIdle(pool)
}

module.exports = {
  acquireSftpChannel,
  releaseSftpChannel
}
