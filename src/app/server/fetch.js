/**
 * node fetch in server side
 */

const { createProxyAgent } = require('../lib/proxy-agent')

function fetch (options = {}) {
  const rp = require('axios')
  rp.defaults.proxy = false
  const opts = { ...options }
  // Client cannot send functions via postMessage; honor boolean flag here.
  if (opts.acceptHttpError || opts.validateStatus === true) {
    opts.validateStatus = () => true
  }
  delete opts.acceptHttpError
  return rp(opts)
    .then((res) => {
      const data = res.data
      // Keep HTTP status for callers that use acceptHttpError
      if (data && typeof data === 'object' && !Array.isArray(data) && data.status == null) {
        data.__httpStatus = res.status
      }
      return data
    })
    .catch(error => {
      const resp = error && error.response
      if (resp && resp.data && typeof resp.data === 'object') {
        return {
          ...resp.data,
          __httpStatus: resp.status,
          success: resp.data.success === true,
          code: resp.data.code != null ? resp.data.code : resp.status
        }
      }
      return {
        error
      }
    })
}

async function wsFetchHandler (ws, msg) {
  const { id, options, proxy } = msg
  const agent = createProxyAgent(proxy)
  if (agent) {
    options.httpAgent = agent
    options.httpsAgent = agent
  }
  const res = await fetch(options)
  if (res.error) {
    console.log(res.error)
    ws.s({
      error: res.error.message,
      id
    })
  } else {
    ws.s({
      data: res,
      id
    })
  }
}

module.exports = wsFetchHandler
