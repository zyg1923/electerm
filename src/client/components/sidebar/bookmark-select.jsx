/**
 * bookmark select
 */

import { useEffect, useState } from 'react'
import { auto } from 'manate/react'
import TreeList from '../tree-list/tree-list'
import { refsStatic, closeAddMenus } from '../common/ref'

export default auto(function BookmarkSelect (props) {
  const { store, from, autoFocus } = props
  const {
    listStyle,
    openedSideBar,
    leftSidePanelWidth,
    expandedKeys,
    bookmarks,
    bookmarksMap,
    initLoadingData
  } = store
  const [activeItemId, setActiveItemId] = useState('')
  // Keep tree mounted after first open — remounting TreeList every click is janky.
  // Still skip mount until the sidebar bookmarks panel is opened once.
  const wantBookmarks = from !== 'sidebar' || openedSideBar === 'bookmarks'
  const [keepAlive, setKeepAlive] = useState(wantBookmarks)
  useEffect(() => {
    if (wantBookmarks) setKeepAlive(true)
  }, [wantBookmarks])
  const sidebarHidden = from === 'sidebar' && openedSideBar !== 'bookmarks'
  if (!keepAlive) {
    return null
  }
  const onClickItem = (item) => {
    if (!store.pinned) {
      store.setOpenedSideBar('')
    }
    store.onSelectBookmark(item.id)
    refsStatic.get('menu-btn')?.closeMenu?.()
    closeAddMenus()
  }
  const base = {
    bookmarks: bookmarks || [],
    type: 'bookmarks',
    onClickItem,
    onHighlightItem: setActiveItemId,
    activeItemId,
    listStyle,
    staticList: true
  }
  const propsTree = {
    ...base,
    shouldConfirmDel: true,
    bookmarksMap,
    bookmarkGroups: store.getBookmarkGroupsTotal(),
    expandedKeys,
    leftSidePanelWidth,
    bookmarkGroupTree: store.bookmarkGroupTree,
    autoFocus,
    initLoadingData
  }
  return (
    <div
      className={sidebarHidden ? 'bookmark-select-keepalive is-hidden' : 'bookmark-select-keepalive'}
      style={sidebarHidden
        ? { display: 'none' }
        : undefined}
      aria-hidden={sidebarHidden || undefined}
    >
      <TreeList
        {...propsTree}
      />
    </div>
  )
})
