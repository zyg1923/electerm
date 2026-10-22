/**
 * Workbench HTTP via main-process axios (avoids Worker postMessage cloning issues).
 */

function redactHeaders (headers = {}) {
  const out = {}
  for (const [k, v] of Object.entries(headers || {})) {
    const key = String(k)
    const val = v == null ? '' : String(v)
    if (/authorization|blade-auth|token|cookie/i.test(key)) {
      out[key] = val.length > 24
        ? `${val.slice(0, 18)}…(${val.length} chars)`
        : val
    } else {
      out[key] = v
    }
  }
  return out
}

function truncateBody (data, max = 8000) {
  if (data == null) return data
  try {
    const s = typeof data === 'string' ? data : JSON.stringify(data)
    if (s.length <= max) {
      return typeof data === 'string' ? data : JSON.parse(s)
    }
    return s.slice(0, max) + `…(truncated, ${s.length} chars)`
  } catch (e) {
    return String(data).slice(0, max)
  }
}

function buildRequestMeta (options = {}) {
  return {
    url: options.url,
    method: String(options.method || 'GET').toUpperCase(),
    timeout: options.timeout ?? 60000,
    headers: redactHeaders(options.headers || {}),
    params: options.params ?? null,
    data: truncateBody(options.data)
  }
}

function buildErrorBody (error, options, attempt) {
  const req = buildRequestMeta(options)
  const code = error.code || error.errno || ''
  const isTimeout = /ETIMEDOUT|ECONNABORTED|timeout/i.test(
    `${code} ${error.message || ''}`
  )
  return {
    success: false,
    code: -1,
    msg: error.message || String(error),
    __httpStatus: error.response?.status || 0,
    __networkError: true,
    __timeout: isTimeout,
    __attempt: attempt,
    errorCode: code || undefined,
    errno: error.errno || undefined,
    syscall: error.syscall || undefined,
    address: error.address || undefined,
    port: error.port || undefined,
    request: req,
    response: error.response
      ? {
          status: error.response.status,
          statusText: error.response.statusText,
          headers: redactHeaders(error.response.headers || {}),
          data: truncateBody(error.response.data)
        }
      : null,
    detail: error.response?.data || null
  }
}

async function workbenchHttpRequest (options = {}) {
  const axios = require('axios')
  axios.defaults.proxy = false
  const {
    url,
    method = 'GET',
    headers = {},
    data,
    timeout = 60000,
    params,
    retries = 1
  } = options || {}
  if (!url || typeof url !== 'string') {
    return {
      success: false,
      code: -1,
      msg: 'missing url',
      __httpStatus: 0,
      request: buildRequestMeta(options)
    }
  }

  const axiosOpts = {
    url,
    method,
    headers,
    data,
    params,
    timeout,
    proxy: false,
    validateStatus: () => true
  }

  const maxAttempts = Math.max(1, Number(retries) + 1)
  let lastError
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res = await axios(axiosOpts)
      const body = res.data
      if (body && typeof body === 'object' && !Array.isArray(body)) {
        if (body.__httpStatus == null) body.__httpStatus = res.status
        body.__request = buildRequestMeta({ url, method, headers, data, params, timeout })
        return body
      }
      return {
        data: body,
        __httpStatus: res.status,
        success: res.status >= 200 && res.status < 300,
        code: res.status,
        __request: buildRequestMeta({ url, method, headers, data, params, timeout })
      }
    } catch (error) {
      lastError = error
      const retryable = /ETIMEDOUT|ECONNRESET|ECONNABORTED|ENOTFOUND|EAI_AGAIN|socket hang up/i.test(
        `${error.code || ''} ${error.message || ''}`
      )
      if (retryable && attempt < maxAttempts) {
        await new Promise(r => setTimeout(r, 800 * attempt))
        continue
      }
      return buildErrorBody(error, { url, method, headers, data, params, timeout }, attempt)
    }
  }
  return buildErrorBody(lastError || new Error('unknown'), { url, method, headers, data, params, timeout }, maxAttempts)
}

module.exports = {
  workbenchHttpRequest
}
