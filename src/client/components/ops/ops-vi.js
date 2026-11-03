/**
 * Detect vi/vim typed at the shell prompt so the GUI editor can open instead.
 */

export function parseViCommand (cmd) {
  const s = String(cmd || '').trim()
  if (!s) {
    return null
  }
  if (/(?:^|\s)--raw\b/.test(s)) {
    return null
  }
  const m = s.match(/^(?:sudo\s+)?(?:\/usr\/bin\/)?(vi|vim|nvim|view|edit|cat)(?:\s+([\s\S]+))?$/)
  if (!m) {
    return null
  }
  const rest = (m[2] || '').trim()
  if (!rest) {
    return { editor: m[1], path: '' }
  }
  const quoted = rest.match(/^(?:"([^"]+)"|'([^']+)')/)
  if (quoted) {
    return { editor: m[1], path: quoted[1] || quoted[2] || '' }
  }
  // 保留以 . 开头的隐藏文件（如 .env）；只丢掉 -option / +cmd
  const parts = rest.split(/\s+/).filter(part => {
    if (!part) return false
    if (part.startsWith('+')) return false
    // 单独的 -xx 选项不要；但 -.xxx / ./xxx / 路径里的点要保留
    if (/^-[a-zA-Z0-9]/.test(part)) return false
    return true
  })
  return { editor: m[1], path: parts[parts.length - 1] || '' }
}
