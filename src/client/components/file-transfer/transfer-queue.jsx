import { Component } from 'react'
import { action } from 'manate'
import { refsStatic } from '../common/ref'

export default class Queue extends Component {
  constructor (props) {
    super(props)
    this.queue = []
    this.processing = false
    this.id = 'transfer-queue'
    refsStatic.add(this.id, this)
  }

  componentWillUnmount () {
    this.queue = []
    this.processing = false
  }

  addToQueue = (operation, ...args) => {
    this.queue.push({ operation, args })
    this.processQueue()
  }

  processQueue = async () => {
    if (this.queue.length === 0 || this.processing === true) {
      return
    }
    this.processing = true
    const { operation, args } = this.queue.shift()

    try {
      await this.executeOperation(operation, ...args)
    } catch (error) {
      console.error('Error processing operation:', error)
    }
    this.processing = false
    this.processQueue()
  }

  executeOperation = (operation, ...args) => {
    return new Promise((resolve) => {
      const { fileTransfers } = window.store
      const [id, updateObj] = args
      let completed = false
      const end = () => {
        if (completed) {
          return
        }
        completed = true
        clearTimeout(safetyTimer)
        resolve()
      }
      // Never let one update block the whole transfer queue forever
      const safetyTimer = setTimeout(() => {
        console.warn('[transfer-queue] operation timeout, forcing end', operation, id)
        end()
      }, 2000)

      try {
        if (operation === 'update') {
          const index = fileTransfers.findIndex(t => t.id === id)
          if (index < 0) {
            return end()
          }
          Object.assign(fileTransfers[index], updateObj || {})
          return end()
        }
        if (operation === 'delete') {
          const index = fileTransfers.findIndex(t => t.id === id)
          if (index < 0) {
            return end()
          }
          fileTransfers.splice(index, 1)
          return end()
        }
        if (operation === 'insert') {
          fileTransfers.push(id)
          return end()
        }
        if (operation === 'moveTop') {
          action(() => {
            const index = fileTransfers.findIndex(t => t.id === id)
            if (index < 0 || index === 0) {
              return
            }
            const transfer = fileTransfers[index]
            fileTransfers.splice(index, 1)
            fileTransfers.unshift(transfer)
          })()
          return end()
        }
        end()
      } catch (e) {
        console.error('[transfer-queue] apply failed', e)
        end()
      }
    })
  }

  render () {
    return null
  }
}
