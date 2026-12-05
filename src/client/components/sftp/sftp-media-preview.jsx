/**
 * 音频 / 视频预览控件：播放、进度拖动、±10s、倍速；音频额外波形。
 */

import { Component, createRef } from 'react'
import { Button, Select, Slider, Space } from 'antd'

function fmtTime (sec) {
  if (!Number.isFinite(sec) || sec < 0) return '0:00'
  const s = Math.floor(sec % 60)
  const m = Math.floor(sec / 60)
  return `${m}:${String(s).padStart(2, '0')}`
}

const RATES = [
  { value: 0.5, label: '0.5x' },
  { value: 0.75, label: '0.75x' },
  { value: 1, label: '1x' },
  { value: 1.25, label: '1.25x' },
  { value: 1.5, label: '1.5x' },
  { value: 2, label: '2x' }
]

export class MediaPreviewPlayer extends Component {
  mediaRef = createRef()
  waveRef = createRef()
  state = {
    playing: false,
    current: 0,
    duration: 0,
    rate: 1,
    waveReady: false,
    waveError: ''
  }

  _peaks = null
  _raf = 0

  componentDidMount () {
    this.bindMedia()
    if (this.props.kind === 'audio') {
      this.buildWaveform()
    }
  }

  componentDidUpdate (prev) {
    if (prev.src !== this.props.src) {
      this.setState({ playing: false, current: 0, duration: 0, waveReady: false, waveError: '' })
      this._peaks = null
      this.bindMedia()
      if (this.props.kind === 'audio') this.buildWaveform()
    }
  }

  componentWillUnmount () {
    cancelAnimationFrame(this._raf)
    const el = this.mediaRef.current
    if (el) {
      el.pause()
      el.removeAttribute('src')
      el.load()
    }
  }

  bindMedia = () => {
    const el = this.mediaRef.current
    if (!el) return
    el.playbackRate = this.state.rate
  }

  onLoaded = () => {
    const el = this.mediaRef.current
    if (!el) return
    this.setState({
      duration: Number.isFinite(el.duration) ? el.duration : 0
    })
  }

  onTime = () => {
    const el = this.mediaRef.current
    if (!el) return
    this.setState({ current: el.currentTime || 0 })
    if (this.props.kind === 'audio') this.drawWave(el.currentTime)
  }

  toggle = async () => {
    const el = this.mediaRef.current
    if (!el) return
    if (el.paused) {
      try {
        await el.play()
        this.setState({ playing: true })
      } catch (e) {
        this.setState({ playing: false })
      }
    } else {
      el.pause()
      this.setState({ playing: false })
    }
  }

  seekBy = (delta) => {
    const el = this.mediaRef.current
    if (!el) return
    const next = Math.max(0, Math.min(el.duration || 0, (el.currentTime || 0) + delta))
    el.currentTime = next
    this.setState({ current: next })
    if (this.props.kind === 'audio') this.drawWave(next)
  }

  onSeek = (v) => {
    const el = this.mediaRef.current
    if (!el) return
    el.currentTime = v
    this.setState({ current: v })
    if (this.props.kind === 'audio') this.drawWave(v)
  }

  onRate = (rate) => {
    const el = this.mediaRef.current
    if (el) el.playbackRate = rate
    this.setState({ rate })
  }

  buildWaveform = async () => {
    const { src } = this.props
    if (!src || typeof window === 'undefined') return
    try {
      const res = await fetch(src)
      const buf = await res.arrayBuffer()
      const ctx = new (window.AudioContext || window.webkitAudioContext)()
      const audio = await ctx.decodeAudioData(buf.slice(0))
      const ch = audio.getChannelData(0)
      const bars = 180
      const block = Math.floor(ch.length / bars) || 1
      const peaks = []
      for (let i = 0; i < bars; i++) {
        let sum = 0
        const start = i * block
        for (let j = 0; j < block; j++) {
          sum += Math.abs(ch[start + j] || 0)
        }
        peaks.push(sum / block)
      }
      const max = Math.max(...peaks, 0.0001)
      this._peaks = peaks.map(p => p / max)
      this._durationForWave = audio.duration
      try { ctx.close() } catch (e) {}
      this.setState({ waveReady: true, waveError: '' })
      this.drawWave(0)
    } catch (e) {
      this.setState({
        waveReady: false,
        waveError: e?.message || '波形解析失败（编码可能不被 WebAudio 支持）'
      })
    }
  }

  drawWave = (currentTime = 0) => {
    const canvas = this.waveRef.current
    const peaks = this._peaks
    if (!canvas || !peaks) return
    const dpr = window.devicePixelRatio || 1
    const cssW = canvas.clientWidth || 640
    const cssH = canvas.clientHeight || 96
    canvas.width = Math.floor(cssW * dpr)
    canvas.height = Math.floor(cssH * dpr)
    const ctx = canvas.getContext('2d')
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, cssW, cssH)
    ctx.fillStyle = 'rgba(127,127,127,0.18)'
    ctx.fillRect(0, 0, cssW, cssH)
    const mid = cssH / 2
    const barW = cssW / peaks.length
    const progress = this._durationForWave
      ? Math.min(1, currentTime / this._durationForWave)
      : 0
    const progressX = progress * cssW
    peaks.forEach((p, i) => {
      const x = i * barW
      const h = Math.max(2, p * (cssH * 0.86))
      ctx.fillStyle = x <= progressX ? '#1677ff' : 'rgba(255,255,255,0.35)'
      ctx.fillRect(x + 1, mid - h / 2, Math.max(1, barW - 2), h)
    })
    ctx.fillStyle = '#faad14'
    ctx.fillRect(progressX, 0, 2, cssH)
  }

  onWaveClick = (e) => {
    const canvas = this.waveRef.current
    const el = this.mediaRef.current
    if (!canvas || !el || !this._durationForWave) return
    const rect = canvas.getBoundingClientRect()
    const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width))
    const t = ratio * this._durationForWave
    el.currentTime = t
    this.setState({ current: t })
    this.drawWave(t)
  }

  renderControls () {
    const { current, duration, playing, rate } = this.state
    return (
      <div className='sftp-media-controls'>
        <Space wrap>
          <Button size='small' type='primary' onClick={this.toggle}>
            {playing ? '暂停' : '播放'}
          </Button>
          <Button size='small' onClick={() => this.seekBy(-10)}>-10s</Button>
          <Button size='small' onClick={() => this.seekBy(10)}>+10s</Button>
          <Select
            size='small'
            style={{ width: 88 }}
            value={rate}
            options={RATES}
            onChange={this.onRate}
          />
          <span className='sftp-media-time'>
            {fmtTime(current)} / {fmtTime(duration)}
          </span>
        </Space>
        <Slider
          className='sftp-media-slider'
          min={0}
          max={Math.max(duration || 0, 0.1)}
          step={0.05}
          value={Math.min(current, duration || 0)}
          tooltip={{ formatter: fmtTime }}
          onChange={this.onSeek}
        />
      </div>
    )
  }

  render () {
    const { kind, src, fileName } = this.props
    const { waveReady, waveError } = this.state
    if (!src) return <div className='sftp-file-preview-error'>无媒体数据</div>

    if (kind === 'audio') {
      return (
        <div className='sftp-media-preview sftp-media-audio'>
          <div className='sftp-media-title'>{fileName || '音频'}</div>
          <canvas
            ref={this.waveRef}
            className='sftp-media-wave'
            onClick={this.onWaveClick}
            title='点击波形跳转'
          />
          {!waveReady && waveError
            ? <div className='sftp-media-wave-tip'>{waveError}</div>
            : <div className='sftp-media-wave-tip'>波形（点击可跳转）</div>}
          <audio
            ref={this.mediaRef}
            src={src}
            preload='metadata'
            onLoadedMetadata={this.onLoaded}
            onTimeUpdate={this.onTime}
            onPlay={() => this.setState({ playing: true })}
            onPause={() => this.setState({ playing: false })}
            onEnded={() => this.setState({ playing: false })}
          />
          {this.renderControls()}
        </div>
      )
    }

    return (
      <div className='sftp-media-preview sftp-media-video'>
        <video
          ref={this.mediaRef}
          className='sftp-media-video-el'
          src={src}
          preload='metadata'
          onLoadedMetadata={this.onLoaded}
          onTimeUpdate={this.onTime}
          onPlay={() => this.setState({ playing: true })}
          onPause={() => this.setState({ playing: false })}
          onEnded={() => this.setState({ playing: false })}
          onClick={this.toggle}
        />
        {this.renderControls()}
      </div>
    )
  }
}
