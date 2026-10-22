/**
 * Last directory a shell command would cd into.
 * Compound commands (`&&`, `||`, `;`, `|`, newlines) are scanned in order.
 * When several cds appear, the last one wins. Relative paths stack:
 * `cd /a && cd b` from anywhere becomes `/a/b`.
 */

import resolve, { osResolve } from '../../common/resolve.js'

const CD_COMMANDS = new Set([
  'cd',
  'chdir',
  'pushd',
  'set-location',
  'sl'
])

function splitShellStatements (input) {
  const parts = []
  let buf = ''
  let quote = ''
  for (let i = 0; i < input.length; i++) {
    const ch = input[i]
    if (quote) {
      buf += ch
      if (ch === quote && !escaped(input, i)) {
        quote = ''
      }
      continue
    }
    if (ch === '"' || ch === '\'') {
      quote = ch
      buf += ch
      continue
    }
    const two = input.slice(i, i + 2)
    if (two === '&&' || two === '||') {
      parts.push(buf)
      buf = ''
      i++
      continue
    }
    if (ch === ';' || ch === '\n' || ch === '|') {
      parts.push(buf)
      buf = ''
      continue
    }
    buf += ch
  }
  if (buf) {
    parts.push(buf)
  }
  return parts
}

function escaped (input, index) {
  let slashes = 0
  for (let i = index - 1; i >= 0 && input[i] === '\\'; i--) {
    slashes++
  }
  return slashes % 2 === 1
}

function tokenize (input) {
  const tokens = []
  let buf = ''
  let quote = ''
  const push = () => {
    if (buf !== '') {
      tokens.push(buf)
    }
    buf = ''
  }
  for (let i = 0; i < input.length; i++) {
    const ch = input[i]
    if (quote) {
      if (ch === quote && !escaped(input, i)) {
        quote = ''
      } else if (ch === '\\' && quote === '"' && i + 1 < input.length) {
        buf += input[++i]
      } else {
        buf += ch
      }
      continue
    }
    if (ch === '"' || ch === '\'') {
      quote = ch
      continue
    }
    if (/\s/.test(ch)) {
      push()
      continue
    }
    buf += ch
  }
  push()
  return tokens
}

function cdArgument (statement) {
  const tokens = tokenize(statement.trim())
  let i = 0
  while (i < tokens.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(tokens[i])) {
    i++
  }
  while (i < tokens.length && /^(builtin|command)$/i.test(tokens[i])) {
    i++
  }
  if (i >= tokens.length) {
    return undefined
  }
  const cmd = tokens[i].toLowerCase()
  if (!CD_COMMANDS.has(cmd)) {
    return undefined
  }
  i++
  while (i < tokens.length) {
    const tok = tokens[i]
    if (tok === '--') {
      i++
      break
    }
    if (/^\/d$/i.test(tok)) {
      i++
      continue
    }
    if (tok.startsWith('-') && tok !== '-') {
      i++
      continue
    }
    break
  }
  if (i >= tokens.length) {
    return ''
  }
  return tokens[i]
}

function applyRelative (cwd, path, windows) {
  const parts = String(path).split(/[/\\]/).filter(part => part && part !== '.')
  let cursor = cwd
  for (const part of parts) {
    cursor = windows ? osResolve(cursor, part) : resolve(cursor, part)
  }
  return cursor
}

function applyCd (raw, cwd, windows) {
  const path = String(raw == null ? '' : raw).trim()
  if (!path || path === '-' || path === '~' || path.startsWith('~/') || path.includes('$') || path.includes('`')) {
    return ''
  }
  if (windows) {
    if (/^[a-zA-Z]:[\\/]/.test(path) || path.startsWith('\\\\')) {
      return path.replace(/\//g, '\\')
    }
  } else if (path.startsWith('/')) {
    return path
  }
  if (!cwd) {
    return ''
  }
  return applyRelative(cwd, path, windows)
}

export function cdTargetFromCommand (command, cwd, { windows = false } = {}) {
  const statements = splitShellStatements(String(command || ''))
  let cursor = cwd || ''
  let resolved = ''
  let unknown = false
  for (const statement of statements) {
    const raw = cdArgument(statement)
    if (raw === undefined) {
      continue
    }
    const next = applyCd(raw, cursor, windows)
    if (!next) {
      unknown = true
      continue
    }
    cursor = next
    resolved = next
    unknown = false
  }
  if (unknown) {
    return ''
  }
  return resolved
}
