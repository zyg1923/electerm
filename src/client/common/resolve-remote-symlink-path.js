/**
 * Resolve remote paths that go through symlink components
 * (e.g. /work → /data1/work, so /work/a/b must become /data1/work/a/b).
 *
 * Many SFTP servers fail readdir / realpath on a path that still contains a
 * symlink prefix. Prefer readlink per segment, then realpath as backup.
 */

import normalizeRemotePath from './normalize-remote-path'

function collapseDots (p) {
  const parts = []
  for (const seg of String(p || '').split('/')) {
    if (!seg || seg === '.') continue
    if (seg === '..') {
      parts.pop()
      continue
    }
    parts.push(seg)
  }
  return '/' + parts.join('/')
}

function joinRemote (base, rel) {
  const r = String(rel || '')
  if (r.startsWith('/')) {
    return collapseDots(normalizeRemotePath(r) || r)
  }
  const b = !base || base === '/' ? '' : String(base).replace(/\/+$/, '')
  return collapseDots(normalizeRemotePath(`${b}/${r}`) || `${b}/${r}`)
}

/**
 * Expand intermediate symlinks via readlink (most reliable), then realpath.
 * @param {{ readlink?: Function, realpath?: Function }} sftp
 * @param {string} remotePath
 * @returns {Promise<string>}
 */
export async function realpathWalk (sftp, remotePath) {
  const path = normalizeRemotePath(remotePath || '/') || '/'
  if (path === '/') return '/'
  const parts = path.split('/').filter(Boolean)
  let cur = ''
  for (const part of parts) {
    const next = `${cur}/${part}`
    let link = null
    if (typeof sftp?.readlink === 'function') {
      link = await sftp.readlink(next).catch(() => null)
    }
    if (link) {
      // absolute or relative to parent of the link (cur)
      cur = joinRemote(cur || '/', link)
      continue
    }
    if (typeof sftp?.realpath === 'function') {
      const resolved = await sftp.realpath(next).catch(() => null)
      if (resolved) {
        cur = normalizeRemotePath(resolved) || resolved
        continue
      }
    }
    cur = next
  }
  return cur || '/'
}

/**
 * Try list(path); on failure expand symlinks then retry.
 * @param {{ list: Function, readlink?: Function, realpath?: Function }} sftp
 * @param {string} remotePath
 * @param {(sftp: object, path: string) => Promise<any[]>} [listFn]
 * @returns {Promise<{ path: string, list: any[] }>}
 */
export async function listRemoteThroughSymlinks (sftp, remotePath, listFn) {
  const path = normalizeRemotePath(remotePath || '/') || '/'
  const doList = listFn || ((s, p) => s.list(p))

  const tryList = async (p) => {
    const list = await doList(sftp, p)
    return { path: p, list: Array.isArray(list) ? list : [] }
  }

  try {
    return await tryList(path)
  } catch (err) {
    const candidates = []

    // 1) realpath 整段
    if (typeof sftp?.realpath === 'function') {
      const full = await sftp.realpath(path).catch(() => null)
      const fullNorm = full ? normalizeRemotePath(full) : null
      if (fullNorm && fullNorm !== path) candidates.push(fullNorm)
    }

    // 2) 逐级 readlink / realpath（/work/langfuse/...）
    const walked = await realpathWalk(sftp, path).catch(() => null)
    if (walked && walked !== path) candidates.push(walked)

    // 3) 若路径以已知软链前缀开头，再试「只展开第一段」
    //    e.g. readlink(/work) → /data1/work，拼回后缀
    const parts = path.split('/').filter(Boolean)
    if (parts.length >= 2 && typeof sftp?.readlink === 'function') {
      const first = `/${parts[0]}`
      const link = await sftp.readlink(first).catch(() => null)
      if (link) {
        const rest = parts.slice(1).join('/')
        const rewritten = joinRemote(joinRemote('/', link), rest)
        if (rewritten && rewritten !== path) candidates.push(rewritten)
      }
    }

    // 3b) 服务端 shell：cd 跟随软链 → 物理路径（SFTP 会话自带 SSH conn）
    if (typeof sftp?.resolveViaShell === 'function') {
      const physical = await sftp.resolveViaShell(path).catch(() => null)
      if (physical) {
        const norm = normalizeRemotePath(physical) || physical
        if (norm && norm !== path) candidates.push(norm)
      }
    }

    const seen = new Set([path])
    for (const cand of candidates) {
      if (!cand || seen.has(cand)) continue
      seen.add(cand)
      try {
        return await tryList(cand)
      } catch (_) {}
    }
    throw err
  }
}
