/**
 * tree list for bookmarks
 */

import { memo } from 'react'
import { createTitleTag } from '../../common/create-title'
import classnames from 'classnames'
import highlight from '../common/highlight'
import uid from '../../common/uid'

function areEqual (prevProps, nextProps) {
  const prevSelected = prevProps.selectedItemId === prevProps.item?.id
  const nextSelected = nextProps.selectedItemId === nextProps.item?.id
  const prevSearchSelected = Boolean(prevProps.searchSelected)
  const nextSearchSelected = Boolean(nextProps.searchSelected)

  return prevProps.isGroup === nextProps.isGroup &&
    prevProps.parentId === nextProps.parentId &&
    prevProps.staticList === nextProps.staticList &&
    prevProps.keyword === nextProps.keyword &&
    prevSelected === nextSelected &&
    prevSearchSelected === nextSearchSelected &&
    prevProps.item?.id === nextProps.item?.id &&
    prevProps.itemLevel === nextProps.itemLevel &&
    prevProps.itemColor === nextProps.itemColor &&
    prevProps.itemDescription === nextProps.itemDescription &&
    prevProps.itemLabel === nextProps.itemLabel
}

function TreeListItem (props) {
  const onSelect = (e) => {
    props.onSelect(e)
  }

  const onDragOver = e => {
    props.onDragOver(e)
  }

  const onDragStart = e => {
    props.onDragStart(e)
  }

  const onDragEnter = e => {
    props.onDragEnter(e)
  }

  const onDragLeave = e => {
    props.onDragLeave(e)
  }

  const onDrop = e => {
    props.onDrop(e)
  }

  const {
    item,
    isGroup,
    selectedItemId
  } = props
  const cls = classnames(
    {
      selected: selectedItemId === item.id,
      'search-selected': props.searchSelected
    },
    'tree-item',
    {
      'is-category': isGroup,
      level2: item.level === 2
    }
  )
  const tag = isGroup ? '' : createTitleTag(item)
  const colorTag = isGroup && item.color
    ? (
      <span
        className='category-color-tag'
        style={{
          backgroundColor: item.color
        }}
      />
      )
    : null
  // Prefer short display name; long host/remark stay in tooltip so they don't cover ops
  const rawTitle = isGroup
    ? (item && typeof item === 'object' ? (item.title || '') : '')
    : (item?.title || props.itemLabel || '')
  const title = String(rawTitle || '')
  const titleAll = title +
    (item?.description ? ' - ' + item.description : '') +
    (!isGroup && item?.host
      ? ` · ${(item.username || '') && (item.username + '@')}${item.host}${item.port ? ':' + item.port : ''}`
      : '')
  const titleTip = !isGroup
    ? `${titleAll} · 双击${window.translate('connect')}`
    : titleAll
  const titleHighlight = isGroup
    ? title || 'default'
    : highlight(
      title || String(props.itemLabel || ''),
      props.keyword
    )
  const propsAll = {
    className: cls,
    title: titleTip,
    draggable: true,
    'data-item-id': item.id,
    'data-parent-id': props.parentId,
    'data-is-group': isGroup ? 'true' : 'false',
    onDragOver,
    onDragStart,
    onDragEnter,
    onDragLeave,
    onDrop
  }
  const titleProps = {
    className: 'tree-item-title elli',
    onClick: onSelect,
    onDoubleClick: (ev) => {
      if (isGroup) {
        return
      }
      props.onDoubleClick && props.onDoubleClick(ev)
    },
    'data-item-id': item.id,
    'data-is-group': isGroup ? 'true' : 'false',
    'data-parent-id': props.parentId
  }
  const key = item.id || uid()
  return (
    <div
      {...propsAll}
      key={key}
    >
      <div
        {...titleProps}
      >
        {colorTag}{tag}{titleHighlight}
      </div>
    </div>
  )
}

export default memo(TreeListItem, areEqual)
