/**
 * Compact color preview: swatch + hex + rgb
 */

import { parseColor, normalizeColorInput } from './sftp-file-meta'

export function formatColorParts (colorInput) {
  const parsed = parseColor(colorInput)
  if (!parsed) {
    const hex = normalizeColorInput(colorInput)
    if (!hex) return null
    return { hex, rgb: '', r: 0, g: 0, b: 0 }
  }
  return {
    hex: parsed.hex,
    rgb: `rgb(${parsed.r}, ${parsed.g}, ${parsed.b})`,
    r: parsed.r,
    g: parsed.g,
    b: parsed.b
  }
}

/** 悬停详情 / 弹层用 */
export function ColorPreviewBlock ({ color, className = '' }) {
  const parts = formatColorParts(color)
  if (!parts) return null
  return (
    <div className={'sftp-color-preview-block ' + className}>
      <span
        className='sftp-color-preview-swatch'
        style={{ background: parts.hex }}
      />
      <div className='sftp-color-preview-texts'>
        <div className='sftp-color-preview-line'>
          <span className='sftp-color-preview-label'>颜色</span>
          <span className='sftp-color-preview-hex'>{parts.hex}</span>
        </div>
        {parts.rgb
          ? (
            <div className='sftp-color-preview-line'>
              <span className='sftp-color-preview-label'>RGB</span>
              <span className='sftp-color-preview-rgb'>{parts.rgb}</span>
            </div>
            )
          : null}
      </div>
    </div>
  )
}

/** 列表「颜色」列：只显示色点，Hex/RGB 放 title 悬停看 */
export function ColorPreviewCell ({ color, weight, onClick }) {
  const parts = formatColorParts(color)
  const tip = parts
    ? [parts.hex, parts.rgb, weight != null ? `权重 ${weight}` : null].filter(Boolean).join(' · ')
    : '点击设置颜色'
  return (
    <span
      className={'sftp-meta-color-cell is-editable is-dot-only' + (parts ? '' : ' is-empty-cell')}
      title={tip}
      onClick={onClick}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <span
        className={'sftp-meta-color-dot' + (parts ? '' : ' is-empty')}
        style={parts ? { background: parts.hex } : undefined}
      />
      {weight != null
        ? <span className='sftp-meta-weight'>#{weight}</span>
        : null}
    </span>
  )
}

export default ColorPreviewBlock
