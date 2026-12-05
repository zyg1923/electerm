const { Readable, Writable } = require('stream')

async function readRemoteFileBuffer (client, remotePath) {
  return new Promise((resolve, reject) => {
    const chunks = []
    const writable = new Writable({
      write (chunk, encoding, callback) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
        callback()
      }
    })

    client.downloadTo(writable, remotePath)
      .then(() => resolve(Buffer.concat(chunks)))
      .catch(reject)
  })
}

async function readRemoteFile (client, remotePath) {
  const buf = await readRemoteFileBuffer(client, remotePath)
  return buf.toString()
}

async function readRemoteFileAsBase64 (client, remotePath) {
  const buf = await readRemoteFileBuffer(client, remotePath)
  return buf.toString('base64')
}

async function writeRemoteFile (client, remotePath, str) {
  const readable = new Readable({
    read () {
      this.push(str)
      this.push(null)
    }
  })

  return client.uploadFrom(readable, remotePath)
}

module.exports = {
  readRemoteFile,
  readRemoteFileAsBase64,
  writeRemoteFile
}
