/**
 * curl ↔ form ↔ OkHttp (Java) converters.
 * OkHttp reverse-parse is best-effort for common Request.Builder patterns only.
 */

export const CURL_METHODS = ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'HEAD']

function shellSingle (s) {
  return "'" + String(s).replace(/'/g, "'\\''") + "'"
}

function unquote (s) {
  const t = String(s ?? '').trim()
  if ((t.startsWith("'") && t.endsWith("'")) || (t.startsWith('"') && t.endsWith('"'))) {
    return t.slice(1, -1).replace(/\\'/g, "'").replace(/\\"/g, '"')
  }
  return t
}

/**
 * Split curl command into argv-like tokens (handles quotes).
 */
export function tokenizeCurl (input) {
  const s = String(input || '').replace(/\\\r?\n/g, ' ').trim()
  const tokens = []
  let cur = ''
  let quote = ''
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]
    if (quote) {
      if (ch === '\\' && i + 1 < s.length) {
        cur += s[++i]
        continue
      }
      if (ch === quote) {
        quote = ''
        continue
      }
      cur += ch
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      continue
    }
    if (/\s/.test(ch)) {
      if (cur) {
        tokens.push(cur)
        cur = ''
      }
      continue
    }
    cur += ch
  }
  if (cur) tokens.push(cur)
  return tokens
}

function emptyForm () {
  return {
    url: '',
    method: 'GET',
    headers: [],
    params: [],
    body: '',
    bodyType: 'none',
    timeout: 30,
    followRedirect: true
  }
}

function splitUrlQuery (u) {
  const s = String(u || '').trim()
  const qi = s.indexOf('?')
  if (qi < 0) return { base: s, query: '' }
  return { base: s.slice(0, qi), query: s.slice(qi + 1) }
}

/**
 * 'a=1&b=2' → [{key:'a', value:'1'}, {key:'b', value:'2'}]
 */
export function queryToParams (query) {
  const params = []
  String(query || '')
    .split('&')
    .map(x => x.trim())
    .filter(Boolean)
    .forEach(pair => {
      const idx = pair.indexOf('=')
      if (idx < 0) params.push({ key: pair, value: '' })
      else params.push({ key: pair.slice(0, idx), value: pair.slice(idx + 1) })
    })
  return params
}

/**
 * [{key:'a', value:'1'}] → 'a=1'
 */
export function paramsToQuery (params) {
  return (params || [])
    .map(p => {
      const k = String(p?.key || '').trim()
      if (!k) return ''
      const v = String(p?.value ?? '')
      return v ? `${encodeURIComponent(k)}=${encodeURIComponent(v)}` : encodeURIComponent(k)
    })
    .filter(Boolean)
    .join('&')
}

/**
 * Merge URL query params (from the Params editor) into a url.
 * Existing query in url is kept; same-name keys are overridden by params.
 */
export function mergeUrlWithParams (url, params) {
  const { base, query } = splitUrlQuery(url)
  const list = queryToParams(query)
  for (const p of params || []) {
    const k = String(p?.key || '').trim()
    if (!k) continue
    const idx = list.findIndex(x => x.key === k)
    if (idx >= 0) list[idx] = { key: k, value: String(p.value ?? '') }
    else list.push({ key: k, value: String(p.value ?? '') })
  }
  const q = paramsToQuery(list)
  return q ? `${base}?${q}` : base
}

/**
 * Parse curl command → form fields.
 */
export function parseCurlCommand (input) {
  const form = emptyForm()
  const tokens = tokenizeCurl(input)
  if (!tokens.length) {
    throw new Error('空命令')
  }
  let i = 0
  if (/^curl(\.exe)?$/i.test(tokens[0])) {
    i = 1
  }
  const dataParts = []
  let dataIsForm = false
  let dataIsFormData = false
  let dataIsBinary = false
  while (i < tokens.length) {
    const t = tokens[i]
    const next = () => {
      i++
      if (i >= tokens.length) throw new Error('参数不完整: ' + t)
      return tokens[i]
    }
    if (t === '-X' || t === '--request') {
      form.method = String(next()).toUpperCase()
    } else if (t === '-H' || t === '--header') {
      const hv = next()
      const idx = hv.indexOf(':')
      if (idx > 0) {
        form.headers.push({
          key: hv.slice(0, idx).trim(),
          value: hv.slice(idx + 1).trim()
        })
      }
    } else if (t === '-L' || t === '--location') {
      form.followRedirect = true
    } else if (t === '--max-time' || t === '-m') {
      form.timeout = Number(next()) || 30
    } else if (t === '-F' || t === '--form') {
      dataParts.push(next())
      dataIsFormData = true
      if (form.method === 'GET') form.method = 'POST'
    } else if (t === '--data-binary') {
      dataParts.push(next())
      dataIsBinary = true
      if (form.method === 'GET') form.method = 'POST'
    } else if (t === '-d' || t === '--data' || t === '--data-raw') {
      dataParts.push(next())
      if (form.method === 'GET') form.method = 'POST'
    } else if (t === '--data-urlencode') {
      dataParts.push(next())
      dataIsForm = true
      if (form.method === 'GET') form.method = 'POST'
    } else if (t === '-A' || t === '--user-agent') {
      form.headers.push({ key: 'User-Agent', value: next() })
    } else if (t === '-u' || t === '--user') {
      form.headers.push({ key: 'Authorization', value: 'Basic ' + next() })
    } else if (t === '-e' || t === '--referer') {
      form.headers.push({ key: 'Referer', value: next() })
    } else if (t.startsWith('-') && t.includes('L')) {
      // combined short flags like -sL
      if (t.includes('L')) form.followRedirect = true
    } else if (t.startsWith('-')) {
      // skip unknown flags; consume value if looks like --long=val already handled
      if (/^--[^=]+=/.test(t)) {
        // ignore
      } else if (/^--/.test(t) || /^-[A-Za-z]$/.test(t)) {
        // may have value — peek
        if (i + 1 < tokens.length && !tokens[i + 1].startsWith('-') && !/^https?:/i.test(tokens[i + 1])) {
          // don't consume URL-looking; for unknown flag with value skip one
          const knownNoVal = ['-I', '-i', '-v', '-s', '-S', '-k', '-f', '-g', '-G', '-N']
          if (!knownNoVal.includes(t) && !t.startsWith('--no-') && t !== '--compressed') {
            i++
          }
        }
      }
    } else if (/^https?:\/\//i.test(t) || (!form.url && t.includes('/'))) {
      const u = unquote(t)
      const { base, query } = splitUrlQuery(u)
      if (query) {
        form.url = base
        form.params = queryToParams(query)
      } else {
        form.url = u
      }
    }
    i++
  }
  if (dataParts.length) {
    form.body = dataParts.join('\n')
    if (dataIsFormData) {
      form.bodyType = 'formdata'
    } else if (dataIsBinary && dataParts.length === 1 && dataParts[0].startsWith('@')) {
      form.bodyType = 'binary'
      form.body = dataParts[0].slice(1)
    } else {
      form.bodyType = dataIsForm ? 'form' : 'raw'
    }
  }
  if (!form.url) {
    throw new Error('未能解析出 URL，请检查 curl 命令')
  }
  return form
}

export function buildCurlCommand ({
  url = '',
  method = 'GET',
  headers = [],
  params = [],
  body = '',
  bodyType = 'none',
  timeout = 30,
  followRedirect = true
} = {}) {
  const u0 = String(url || '').trim()
  if (!u0) {
    throw new Error('请填写 URL')
  }
  const u = mergeUrlWithParams(u0, params)
  const m = String(method || 'GET').toUpperCase()
  const hs = (headers || []).filter(h => String(h.key || '').trim())
  if (bodyType === 'json' && body && !hs.some(h => /^content-type$/i.test(h.key))) {
    hs.push({ key: 'Content-Type', value: 'application/json' })
  }
  const lines = ['curl']
  const line = (x) => lines.push(x)
  if (m !== 'GET') {
    line(`-X ${m}`)
  }
  if (followRedirect) {
    line('-L')
  }
  if (timeout) {
    line(`--max-time ${String(Number(timeout) || 30)}`)
  }
  for (const h of hs) {
    const k = String(h.key || '').trim()
    if (!k) continue
    const v = String(h.value ?? '')
    line(`-H ${shellSingle(`${k}: ${v}`)}`)
  }
  const hasBody = body && bodyType !== 'none' && m !== 'GET' && m !== 'HEAD'
  if (hasBody) {
    if (bodyType === 'form') {
      String(body).split(/\r?\n/).map(l => l.trim()).filter(Boolean).forEach(item => {
        line(`--data-urlencode ${shellSingle(item)}`)
      })
    } else if (bodyType === 'formdata') {
      String(body).split(/\r?\n/).map(l => l.trim()).filter(Boolean).forEach(item => {
        line(`-F ${shellSingle(item)}`)
      })
    } else if (bodyType === 'binary') {
      line(`--data-binary ${shellSingle('@' + String(body).trim())}`)
    } else {
      line(`--data-binary ${shellSingle(body)}`)
    }
  }
  line(shellSingle(u))
  return lines
    .map((l, i) => (i === 0 ? l : `  ${l}`) + (i < lines.length - 1 ? ' \\' : ''))
    .join('\n')
}

function javaString (s) {
  return JSON.stringify(String(s ?? ''))
}

/**
 * Form → OkHttp Java snippet (common style).
 */
export function buildOkHttpJava ({
  url = '',
  method = 'GET',
  headers = [],
  params = [],
  body = '',
  bodyType = 'none',
  timeout = 30
} = {}) {
  const u0 = String(url || '').trim()
  if (!u0) {
    throw new Error('请填写 URL')
  }
  const u = mergeUrlWithParams(u0, params)
  const m = String(method || 'GET').toUpperCase()
  const lines = []
  lines.push('OkHttpClient client = new OkHttpClient.Builder()')
  lines.push(`    .connectTimeout(${Number(timeout) || 30}, TimeUnit.SECONDS)`)
  lines.push(`    .readTimeout(${Number(timeout) || 30}, TimeUnit.SECONDS)`)
  lines.push('    .build();')
  lines.push('')

  let mediaType = 'text/plain; charset=utf-8'
  const ct = (headers || []).find(h => /^content-type$/i.test(h.key))
  if (ct?.value) mediaType = ct.value
  else if (bodyType === 'form') mediaType = 'application/x-www-form-urlencoded'
  else if (bodyType === 'formdata') mediaType = 'multipart/form-data'

  const hasBody = body && bodyType !== 'none' && m !== 'GET' && m !== 'HEAD'
  if (hasBody) {
    const payload = bodyType === 'form'
      ? String(body).split(/\r?\n/).map(l => l.trim()).filter(Boolean).join('&')
      : body
    lines.push(`MediaType mediaType = MediaType.parse(${javaString(mediaType)});`)
    lines.push(`RequestBody body = RequestBody.create(mediaType, ${javaString(payload)});`)
    lines.push('')
  }

  lines.push('Request.Builder rb = new Request.Builder()')
  lines.push(`    .url(${javaString(u)});`)
  for (const h of headers || []) {
    const k = String(h.key || '').trim()
    if (!k) continue
    if (/^content-type$/i.test(k) && hasBody) continue
    lines.push(`rb.addHeader(${javaString(k)}, ${javaString(h.value ?? '')});`)
  }

  if (hasBody) {
    if (m === 'POST') lines.push('rb.post(body);')
    else if (m === 'PUT') lines.push('rb.put(body);')
    else if (m === 'PATCH') lines.push('rb.patch(body);')
    else if (m === 'DELETE') lines.push('rb.delete(body);')
    else lines.push(`rb.method(${javaString(m)}, body);`)
  } else if (m === 'DELETE') {
    lines.push('rb.delete();')
  } else if (m !== 'GET' && m !== 'HEAD') {
    lines.push(`rb.method(${javaString(m)}, null);`)
  } else if (m === 'HEAD') {
    lines.push('rb.head();')
  }

  lines.push('Request request = rb.build();')
  lines.push('')
  lines.push('try (Response response = client.newCall(request).execute()) {')
  lines.push('    if (!response.isSuccessful()) throw new IOException("Unexpected code " + response);')
  lines.push('    System.out.println(response.body() != null ? response.body().string() : "");')
  lines.push('}')
  return lines.join('\n')
}

/**
 * Best-effort OkHttp Java → form.
 * Supports common patterns:
 *   .url("...") / .url('...')
 *   .addHeader("k", "v") / .header(...)
 *   .get() .post(body) .put .patch .delete .head .method("POST", body)
 *   RequestBody.create(..., "payload") / create("payload", mediaType)
 */
export function parseOkHttpJava (input) {
  const src = String(input || '')
  if (!/Request\.Builder|OkHttpClient|\.url\s*\(/i.test(src)) {
    throw new Error('未识别为 OkHttp 代码（需含 Request.Builder / .url(...)）')
  }
  const form = emptyForm()

  const urlM = src.match(/\.url\s*\(\s*("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')\s*\)/)
  if (urlM) {
    form.url = unquote(urlM[1])
  }

  const headerRe = /\.(?:addHeader|header)\s*\(\s*("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')\s*,\s*("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')\s*\)/g
  let hm
  while ((hm = headerRe.exec(src))) {
    form.headers.push({ key: unquote(hm[1]), value: unquote(hm[2]) })
  }

  if (/\.post\s*\(/i.test(src)) form.method = 'POST'
  else if (/\.put\s*\(/i.test(src)) form.method = 'PUT'
  else if (/\.patch\s*\(/i.test(src)) form.method = 'PATCH'
  else if (/\.delete\s*\(/i.test(src)) form.method = 'DELETE'
  else if (/\.head\s*\(/i.test(src)) form.method = 'HEAD'
  else if (/\.get\s*\(/i.test(src)) form.method = 'GET'

  const methodM = src.match(/\.method\s*\(\s*("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')/)
  if (methodM) {
    form.method = unquote(methodM[1]).toUpperCase()
  }

  // RequestBody.create(mediaType, "body") or create("body", mediaType)
  const bodyM = src.match(/RequestBody\.create\s*\(\s*[^,]+,\s*("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')\s*\)/) ||
    src.match(/RequestBody\.create\s*\(\s*("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')\s*,/)
  if (bodyM) {
    form.body = unquote(bodyM[1])
    if (/x-www-form-urlencoded/i.test(src)) {
      form.bodyType = 'form'
      form.body = form.body.split('&').join('\n')
    }
  }

  const timeoutM = src.match(/(?:connectTimeout|readTimeout|callTimeout)\s*\(\s*(\d+)/)
  if (timeoutM) {
    form.timeout = Number(timeoutM[1]) || 30
  }

  if (!form.url) {
    throw new Error('未能从 OkHttp 代码解析出 URL（请使用 .url("https://...")）')
  }
  return form
}

/**
 * OkHttp Java → curl string (via form).
 */
export function okHttpToCurl (input) {
  const form = parseOkHttpJava(input)
  return {
    form,
    curl: buildCurlCommand(form)
  }
}

/**
 * curl → OkHttp Java (via form).
 */
export function curlToOkHttp (input) {
  const form = parseCurlCommand(input)
  return {
    form,
    okhttp: buildOkHttpJava(form)
  }
}
