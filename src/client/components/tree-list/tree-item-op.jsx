import {
  CloseOutlined,
  CopyOutlined,
  EditOutlined,
  FolderAddOutlined,
  FolderOpenOutlined,
  RightSquareOutlined
} from '@ant-design/icons'
import {
  Popconfirm,
  Tooltip
} from 'antd'
import { useState } from 'react'
import {
  defaultBookmarkGroupId
} from '../../common/constants'

const e = window.translate

function OpBtn ({ title, children }) {
  return (
    <Tooltip title={title} mouseEnterDelay={0.2}>
      <span className='tree-control-btn-wrap'>
        {children}
      </span>
    </Tooltip>
  )
}

export default function TreeItemOp (props) {
  const [pendingDeleteItem, setPendingDeleteItem] = useState(null)
  const {
    item,
    isGroup,
    staticList,
    del,
    openAll,
    openMoveModal,
    editItem,
    addSubCat,
    duplicateItem
  } = props

  if (!item) {
    return null
  }

  const isDefaultGroup = item.id === defaultBookmarkGroupId
  const canShowSharedOps = !staticList && !isDefaultGroup

  const handleDel = (event) => {
    del(pendingDeleteItem || item, event)
    setPendingDeleteItem(null)
  }

  const handleDeleteOpenChange = (open) => {
    setPendingDeleteItem(open ? item : null)
  }

  const handleOpenMoveModal = (event) => {
    openMoveModal(event, item, isGroup)
  }

  const handleEditItem = (event) => {
    editItem(event, item, isGroup)
  }

  const handleAddSubCat = (event) => {
    addSubCat(event, item)
  }

  const handleDuplicateItem = (event) => {
    duplicateItem(event, item)
  }

  const handleOpenAll = () => {
    openAll(item)
  }

  const buttons = []

  if (isGroup && !staticList) {
    buttons.push(
      <OpBtn key='new-tree' title={`${e('new')} ${e('bookmarkCategory')}`}>
        <FolderAddOutlined
          onClick={handleAddSubCat}
          className='pointer tree-control-btn'
        />
      </OpBtn>
    )
  }

  if (isGroup && staticList) {
    buttons.push(
      <OpBtn key='open-all-tree' title={e('openAll')}>
        <FolderOpenOutlined
          onClick={handleOpenAll}
          className='pointer open-all-icon tree-control-btn'
        />
      </OpBtn>
    )
  }

  if (!isGroup && !staticList && item.id) {
    buttons.push(
      <OpBtn key='duplicate-tree' title={e('duplicate')}>
        <CopyOutlined
          className='pointer tree-control-btn'
          onClick={handleDuplicateItem}
        />
      </OpBtn>
    )
  }

  if (canShowSharedOps) {
    buttons.push(
      <OpBtn key='move-tree' title={e('moveTo')}>
        <RightSquareOutlined
          className='pointer tree-control-btn'
          onClick={handleOpenMoveModal}
        />
      </OpBtn>
    )
  }

  if (!isDefaultGroup && !staticList) {
    buttons.push(
      <OpBtn key='delete-tree' title={e('del')}>
        <Popconfirm
          title={e('del') + '?'}
          onConfirm={handleDel}
          onCancel={() => setPendingDeleteItem(null)}
          onOpenChange={handleDeleteOpenChange}
          okText={e('del')}
          cancelText={e('cancel')}
          placement='top'
        >
          <CloseOutlined className='pointer tree-control-btn' />
        </Popconfirm>
      </OpBtn>
    )
  }

  const shouldShowEdit = isGroup ? !staticList : true
  if (shouldShowEdit) {
    buttons.push(
      <OpBtn key='edit-tree' title={e('edit')}>
        <EditOutlined
          onClick={handleEditItem}
          className='pointer edit-icon tree-control-btn'
        />
      </OpBtn>
    )
  }

  if (!buttons.length) {
    return null
  }

  return (
    <div
      className={`tree-item-op-wrap${pendingDeleteItem ? ' is-active' : ''}`}
      onClick={e => e.stopPropagation()}
      onMouseDown={e => e.stopPropagation()}
    >
      {buttons}
    </div>
  )
}
