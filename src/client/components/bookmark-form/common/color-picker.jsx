import React from 'react'
import { ColorPicker as AntColorPicker, Button } from 'antd'
import { defaultColors, getRandomHexColor } from '../../../common/rand-hex-color.js'
import './color-picker.styl'

export function ColorPicker ({ value, onChange, ref, disabled, isRgba }) {
  const toStr = (color) => (
    isRgba ? color.toRgbString() : color.toHexString()
  )

  const trigger = (
    <div
      ref={ref}
      className='color-picker-choose'
      style={{ backgroundColor: value }}
    />
  )

  if (disabled) return trigger

  return (
    <AntColorPicker
      value={value || undefined}
      disabledAlpha={!isRgba}
      placement='bottomLeft'
      autoAdjustOverflow={false}
      onChange={color => onChange?.(toStr(color))}
      presets={[
        {
          label: '推荐色',
          colors: defaultColors
        }
      ]}
      panelRender={(panel) => (
        <div className='color-picker-panel'>
          {panel}
          <div className='color-picker-random'>
            <Button
              size='small'
              block
              onClick={(e) => {
                e.preventDefault()
                e.stopPropagation()
                onChange?.(getRandomHexColor())
              }}
            >
              随机颜色
            </Button>
          </div>
        </div>
      )}
    >
      {trigger}
    </AntColorPicker>
  )
}
