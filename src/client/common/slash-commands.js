/**
 * Slash quick-commands: type `/` or `/名称 参数...` in any terminal
 * (PowerShell / CMD / SSH) to filter and run custom quick commands.
 *
 * Absolute paths with more segments (e.g. `/usr/bin`) stay out of slash mode.
 *
 * Args:
 *   /重新部署 test --skip-back --skip-nas
 *   → fills {{args}} in the quick command, or appends to the command if
 *     no placeholder is used. Also supports {{arg1}} {{arg2}} / {{$1}} {{$2}}.
 */

export function parseSlashCommandInput (cmd) {
  if (typeof cmd !== 'string') {
    return null
  }
  if (cmd === '/') {
    return { query: '', args: '', rawName: '' }
  }
  // name: no whitespace / path separators; rest of line = args
  const m = /^\/([^\s\\/]+)(?:\s+(.*))?$/.exec(cmd)
  if (!m) {
    return null
  }
  return {
    query: String(m[1] || '').toLowerCase(),
    args: m[2] != null ? String(m[2]).trimEnd() : '',
    rawName: m[1] || ''
  }
}

function splitArgs (args) {
  const s = String(args || '').trim()
  if (!s) return []
  const out = []
  let cur = ''
  let quote = ''
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]
    if (quote) {
      if (ch === quote) {
        quote = ''
      } else {
        cur += ch
      }
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      continue
    }
    if (/\s/.test(ch)) {
      if (cur) {
        out.push(cur)
        cur = ''
      }
      continue
    }
    cur += ch
  }
  if (cur) out.push(cur)
  return out
}

/**
 * Apply slash-line args to a command template.
 * - {{args}} → full remainder after command name
 * - {{arg1}} / {{$1}} → 1-based positional tokens
 * - If args present and no placeholder used → append ` args`
 */
export function applySlashArgs (cmd, args = '') {
  if (cmd == null) return cmd
  let out = String(cmd)
  const a = args == null ? '' : String(args)
  const parts = splitArgs(a)
  const hadArgsPlaceholder = out.includes('{{args}}')
  const hadPositional = /\{\{(?:arg|\$)\d+\}\}/.test(out)

  if (hadArgsPlaceholder) {
    out = out.replaceAll('{{args}}', a)
  }
  out = out.replace(/\{\{arg(\d+)\}\}/g, (_, n) => parts[Number(n) - 1] || '')
  out = out.replace(/\{\{\$(\d+)\}\}/g, (_, n) => parts[Number(n) - 1] || '')

  if (a && !hadArgsPlaceholder && !hadPositional) {
    out = out.replace(/\s+$/, '') + (out ? ' ' : '') + a
  }
  return out
}

export function matchSlashQuickCommands (query, quickCommands = [], args = '') {
  const q = (query || '').toLowerCase()
  const list = Array.isArray(quickCommands) ? quickCommands : []
  return list
    .filter(qm => {
      if (!qm) {
        return false
      }
      const name = String(qm.name || '').toLowerCase()
      if (!name) {
        return false
      }
      if (!q) {
        return true
      }
      if (name.includes(q) || name.startsWith(q)) {
        return true
      }
      return (qm.labels || []).some(l => String(l).toLowerCase().includes(q))
    })
    .map(qm => {
      const cmds = qm.commands?.length
        ? qm.commands.map(c => c.command).filter(Boolean)
        : (qm.command ? [qm.command] : [])
      const preview = cmds[0]
        ? applySlashArgs(cmds[0], args)
        : ''
      const hintParts = [
        args ? `参数: ${args}` : '',
        preview || cmds.join(' → ')
      ].filter(Boolean)
      return {
        id: 'S:' + qm.id,
        qmId: qm.id,
        type: 'S',
        command: '/' + (qm.name || '') + (args ? ' ' + args : ''),
        slashArgs: args || '',
        hint: hintParts.join(' · ').slice(0, 120)
      }
    })
}
