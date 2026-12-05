/**
 * preload
 */

const { ipcRenderer, contextBridge, webFrame, webUtils } = require('electron')

contextBridge.exposeInMainWorld(
  'api', {
    getZoomFactor: () => webFrame.getZoomFactor(),
    setZoomFactor: (nl) => webFrame.setZoomFactor(nl),
    getPathForFile: (file) => {
      try {
        return webUtils.getPathForFile(file)
      } catch (error) {
        console.warn('webUtils.getPathForFile failed:', error)
        return null
      }
    },
    openDialog: (opts) => {
      return ipcRenderer.invoke('show-open-dialog-sync', opts)
    },
    saveDialog: (opts) => {
      return ipcRenderer.invoke('show-save-dialog', opts)
    },
    ipcOnEvent: (event, cb) => {
      ipcRenderer.on(event, cb)
    },
    ipcOffEvent: (event, cb) => {
      ipcRenderer.removeListener(event, cb)
    },
    runGlobalAsync: (name, ...args) => {
      // contextBridge already structured-clones page→preload args; keep a
      // JSON round-trip here so accidental Proxies/functions never hit IPC.
      let plainArgs = args
      try {
        plainArgs = JSON.parse(JSON.stringify(args))
      } catch (e) {
        console.error('[preload] runGlobalAsync clone failed', name, e)
        throw e
      }
      return ipcRenderer.invoke('async', {
        name,
        args: plainArgs
      })
    },
    runSync: (name, ...args) => {
      let plainArgs = args
      try {
        plainArgs = JSON.parse(JSON.stringify(args))
      } catch (e) {
        console.error('[preload] runSync clone failed', name, e)
        throw e
      }
      return ipcRenderer.sendSync('sync-func', {
        name,
        args: plainArgs
      })
    },
    /** Must be called synchronously inside dragstart for OS file drag-out */
    startFileDrag: (filePaths) => {
      ipcRenderer.send('ondragstart', filePaths)
    },
    sendMcpResponse: (response) => {
      ipcRenderer.send('mcp-response', response)
    },
    onWebviewAuthRequest: (cb) => {
      const handler = (event, data) => cb(data)
      ipcRenderer.on('webview-auth-request', handler)
      return () => ipcRenderer.removeListener('webview-auth-request', handler)
    },
    sendWebviewAuthResponse: (response) => {
      ipcRenderer.send('webview-auth-response', response)
    }
  }
)
