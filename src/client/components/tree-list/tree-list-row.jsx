import { memo } from 'react'
import { Dropdown } from 'antd'
import TreeExpander from './tree-expander'
import TreeListItem from './tree-list-item'
import TreeItemOp from './tree-item-op'
import { treeLevelIndent } from './tree-list-layout'
import createName from '../../common/create-title'

// memoized: VirtualTreeList re-renders every scroll frame and re-invokes
// renderItem for the whole visible window; without memo each row (including
// the antd Popconfirm/Tooltip in TreeItemOp) re-renders per frame.
// `expanded` is a boolean (not the expandedKeys array) because the array is
// mutated in place, so identity-based memo comparison would miss changes.
function TreeListRow (props) {
  const {
    row,
    keyword,
    expanded,
    activeItemId,
    searchSelectedRowKey,
    staticList,
    leftSidePanelWidth,
    handleExpand,
    handleUnExpand,
    del,
    openAll,
    openMoveModal,
    editItem,
    addSubCat,
    onSelect,
    onDoubleClick,
    duplicateItem,
    onDragStart,
    onDrop,
    onDragEnter,
    onDragLeave,
    onDragOver,
    isHidden,
    getBookmarkContextMenu
  } = props
  const { item, isGroup, parentId, depth } = row
  const groupHasChildren = Boolean(
    item?.bookmarkIds?.length ||
    item?.bookmarkGroupIds?.length
  )
  const itemProps = {
    item,
    isGroup,
    parentId,
    itemLabel: isGroup ? (item?.title || '') : createName(item),
    itemColor: item?.color,
    itemDescription: item?.description,
    itemLevel: item?.level,
    leftSidePanelWidth,
    staticList,
    selectedItemId: activeItemId,
    searchSelected: searchSelectedRowKey === row.key,
    del,
    openAll,
    openMoveModal,
    editItem,
    addSubCat,
    onSelect,
    onDoubleClick,
    duplicateItem,
    onDragStart,
    onDrop,
    onDragEnter,
    onDragLeave,
    onDragOver,
    keyword
  }

  const op = (
    <TreeItemOp
      item={item}
      isGroup={isGroup}
      staticList={staticList}
      del={del}
      openAll={openAll}
      openMoveModal={openMoveModal}
      editItem={editItem}
      addSubCat={addSubCat}
      duplicateItem={duplicateItem}
    />
  )

  if (!isGroup) {
    const menu = typeof getBookmarkContextMenu === 'function'
      ? getBookmarkContextMenu(item)
      : null
    const rowInner = (
      <div
        className={`tree-list-row${isHidden ? ' is-hidden' : ''}`}
        style={{ paddingLeft: depth * treeLevelIndent }}
        data-item-id={item?.id}
        data-is-group='false'
        onDoubleClick={onDoubleClick}
      >
        <TreeListItem {...itemProps} />
        {op}
      </div>
    )
    if (!menu?.items?.length) {
      return rowInner
    }
    return (
      <Dropdown
        menu={menu}
        trigger={['contextMenu']}
        destroyOnHidden
      >
        {rowInner}
      </Dropdown>
    )
  }

  return (
    <div
      className={`tree-list-row${isHidden ? ' is-hidden' : ''}`}
      style={{ paddingLeft: Math.max(0, (depth - 1) * treeLevelIndent) }}
    >
      <div className='tree-list-row-group'>
        <TreeExpander
          level={parentId}
          group={item}
          hasChildren={groupHasChildren}
          shouldOpen={expanded}
          onExpand={handleExpand}
          onUnExpand={handleUnExpand}
        />
        <TreeListItem {...itemProps} />
        {op}
      </div>
    </div>
  )
}

export default memo(TreeListRow)
