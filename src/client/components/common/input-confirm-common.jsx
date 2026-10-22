import React, { useState, useEffect, useRef } from 'react'
import { CheckOutlined, CloseOutlined } from '@ant-design/icons'
import { Space } from 'antd'
import './input-confirm-common.styl'

export default function InputConfirmCommon ({
  value,
  onChange,
  inputComponent: InputComponent,
  addonBefore,
  addonAfter,
  ...rest
}) {
  const [localValue, setLocalValue] = useState(value)
  const [isEditing, setIsEditing] = useState(false)
  const skipBlurRef = useRef(false)
  // Snapshot when user starts editing — ✕ restores this, not a mid-edit prop
  const editStartRef = useRef(value)

  useEffect(() => {
    if (!isEditing) {
      setLocalValue(value)
      editStartRef.current = value
    }
  }, [value, isEditing])

  function handleChange (e) {
    const newValue = e && e.target ? e.target.value : e
    if (!isEditing) {
      editStartRef.current = value
    }
    setLocalValue(newValue)
    setIsEditing(true)
  }

  function handleConfirm () {
    onChange(localValue)
    setIsEditing(false)
  }

  function handleCancel () {
    setLocalValue(editStartRef.current)
    setIsEditing(false)
  }

  function handleBlur () {
    if (skipBlurRef.current) {
      skipBlurRef.current = false
      return
    }
    if (isEditing) {
      handleConfirm()
    }
  }

  function onIconMouseDown (e) {
    // Prevent input blur before icon click (blur was confirming, so ✕ did nothing)
    e.preventDefault()
    skipBlurRef.current = true
  }

  const icons = isEditing
    ? (
      <>
        <CheckOutlined
          onMouseDown={onIconMouseDown}
          onClick={handleConfirm}
          className='mg1x pointer'
        />
        <CloseOutlined
          onMouseDown={onIconMouseDown}
          onClick={handleCancel}
          className='pointer'
        />
      </>
      )
    : null
  const { className, ...restProps } = rest
  const cls = className ? `${className} input-confirm` : 'input-confirm'
  const beforeAddon = addonBefore || null
  const afterAddon = addonAfter || icons
    ? (
      <Space.Addon>
        {addonAfter}
        {icons}
      </Space.Addon>
      )
    : null

  const childProps = {
    ...restProps,
    value: localValue,
    onChange: handleChange,
    onBlur: handleBlur
  }

  const inputElement = <InputComponent {...childProps} />

  return (
    <Space.Compact className={cls}>
      {beforeAddon}
      {inputElement}
      {afterAddon}
    </Space.Compact>
  )
}
