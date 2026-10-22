/**
 * Local project favorites for ops diary (synced from workbench list).
 */

import uid from '../../common/uid'
import { getItem, setItem, removeItem } from '../../common/safe-local-storage'

const PROJECTS_LS_KEY = 'ops-diary-projects'
const LAST_PROJECT_LS_KEY = 'ops-diary-last-project-id'

export function getLastProjectId () {
  try {
    return String(getItem(LAST_PROJECT_LS_KEY) || '')
  } catch (e) {
    return ''
  }
}

export function setLastProjectId (id) {
  const v = String(id || '')
  try {
    if (v) setItem(LAST_PROJECT_LS_KEY, v)
    else removeItem(LAST_PROJECT_LS_KEY)
  } catch (e) {}
  return v
}

/** Prefer last-used project; else first; else empty. */
export function pickDefaultProject (list = listDiaryProjects()) {
  const arr = Array.isArray(list) ? list : []
  if (!arr.length) return { projectId: '', projectName: '' }
  const lastId = getLastProjectId()
  const hit = lastId
    ? arr.find(p => String(p.id) === lastId)
    : null
  const chosen = hit || arr[0]
  return {
    projectId: String(chosen.id || ''),
    projectName: String(chosen.name || '')
  }
}

export function listDiaryProjects () {
  try {
    const raw = getItem(PROJECTS_LS_KEY)
    const list = raw ? JSON.parse(raw) : []
    return Array.isArray(list) ? list : []
  } catch (e) {
    return []
  }
}

export function saveDiaryProjects (list) {
  const next = Array.isArray(list) ? list : []
  try {
    setItem(PROJECTS_LS_KEY, JSON.stringify(next))
  } catch (e) {}
  return next
}

export function upsertDiaryProject (partial = {}) {
  const list = listDiaryProjects().slice()
  const id = String(partial.id || uid())
  const row = {
    id,
    name: String(partial.name || '').trim() || id,
    code: String(partial.code || ''),
    fromRemote: !!partial.fromRemote,
    updatedAt: Date.now()
  }
  const idx = list.findIndex(x => String(x.id) === id)
  if (idx >= 0) list[idx] = { ...list[idx], ...row }
  else list.unshift(row)
  return saveDiaryProjects(list)
}

export function removeDiaryProject (id) {
  return saveDiaryProjects(
    listDiaryProjects().filter(x => String(x.id) !== String(id))
  )
}

/** Merge remote project list into local favorites (by id). */
export function mergeRemoteProjects (remoteList = []) {
  const map = new Map(listDiaryProjects().map(p => [String(p.id), p]))
  for (const r of remoteList) {
    const id = String(r.id)
    const prev = map.get(id)
    map.set(id, {
      id,
      name: r.name || prev?.name || id,
      code: r.code || prev?.code || '',
      fromRemote: true,
      updatedAt: Date.now()
    })
  }
  return saveDiaryProjects([...map.values()].sort((a, b) =>
    String(a.name).localeCompare(String(b.name), 'zh')
  ))
}

/** Full replace local projects with remote list (全量同步). */
export function replaceRemoteProjects (remoteList = []) {
  const next = (Array.isArray(remoteList) ? remoteList : []).map((r) => {
    const id = String(r.id)
    return {
      id,
      name: String(r.name || id),
      code: String(r.code || ''),
      fromRemote: true,
      updatedAt: Date.now()
    }
  }).sort((a, b) => String(a.name).localeCompare(String(b.name), 'zh'))
  return saveDiaryProjects(next)
}
