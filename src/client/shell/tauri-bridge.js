/**
 * Injected by the Tauri window before page scripts.
 * Replaces Electron preload (window.api) with calls into the Node sidecar.
 * Sync IPC uses a same-machine XHR without a JSON content-type, so the
 * browser does not issue a CORS preflight.
 */
(function () {
  var port = window.__ELECTERM_SIDECAR_PORT__
  if (!port) return
  var base = 'http://127.0.0.1:' + port
  var listeners = {}

  function syncCall (pathname, name, args) {
    var xhr = new XMLHttpRequest()
    xhr.open('POST', base + pathname, false)
    xhr.setRequestHeader('Content-Type', 'text/plain;charset=UTF-8')
    xhr.send(JSON.stringify({ name: name, args: args || [] }))
    var body = {}
    try { body = JSON.parse(xhr.responseText || '{}') } catch (e) { body = {} }
    if (xhr.status >= 400) {
      throw new Error(body.error || ('sidecar ' + xhr.status))
    }
    return body.result
  }

  function currentWindow () {
    var tauri = window.__TAURI__
    if (!tauri) return null
    if (tauri.window && tauri.window.getCurrentWindow) return tauri.window.getCurrentWindow()
    if (tauri.webviewWindow && tauri.webviewWindow.getCurrentWebviewWindow) {
      return tauri.webviewWindow.getCurrentWebviewWindow()
    }
    return null
  }

  var windowOps = {
    minimize: 'minimize',
    maximize: 'maximize',
    unmaximize: 'unmaximize',
    hideApp: 'hide',
    showApp: 'show',
    closeApp: 'hide'
  }

  function asyncCall (name, args) {
    return fetch(base + '/async', {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
      body: JSON.stringify({ name: name, args: args || [] })
    }).then(function (res) {
      return res.json().then(function (body) {
        if (!res.ok) throw new Error(body.error || ('sidecar ' + res.status))
        return body.result
      })
    })
  }

  window.api = {
    getZoomFactor: function () { return 1 },
    setZoomFactor: function () {},
    getPathForFile: function () { return null },
    openDialog: function (opts) {
      var tauri = window.__TAURI__
      if (tauri && tauri.core && tauri.core.invoke) {
        return tauri.core.invoke('open_dialog', { opts: opts || {} })
      }
      return Promise.resolve({ canceled: true, filePaths: [] })
    },
    saveDialog: function (opts) {
      var tauri = window.__TAURI__
      if (tauri && tauri.core && tauri.core.invoke) {
        return tauri.core.invoke('save_dialog', { opts: opts || {} })
      }
      return Promise.resolve({ canceled: true, filePath: '' })
    },
    ipcOnEvent: function (event, cb) {
      if (!listeners[event]) listeners[event] = []
      listeners[event].push(cb)
    },
    ipcOffEvent: function (event, cb) {
      var list = listeners[event] || []
      listeners[event] = list.filter(function (fn) { return fn !== cb })
    },
    runGlobalAsync: function (name) {
      var args = Array.prototype.slice.call(arguments, 1)
      var op = windowOps[name]
      if (op) {
        var win = currentWindow()
        if (win && typeof win[op] === 'function') {
          return Promise.resolve(win[op]())
        }
      }
      return asyncCall(name, args)
    },
    runSync: function (name) {
      var args = Array.prototype.slice.call(arguments, 1)
      return syncCall('/sync', name, args)
    },
    startFileDrag: function () {},
    sendMcpResponse: function () {},
    onWebviewAuthRequest: function () { return function () {} },
    sendWebviewAuthResponse: function () {}
  }
})()
