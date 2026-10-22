/**
 * Common bookmark category select component
 */

import { TreeSelect, Form } from 'antd'
import formatBookmarkGroups from './bookmark-group-tree-format'
import { formItemLayout as defaultFormItemLayout } from '../../../common/form-layout'

const FormItem = Form.Item
const e = window.translate

export default function BookmarkCategorySelect ({
  bookmarkGroups = [],
  form,
  formItemLayout = defaultFormItemLayout,
  name = 'category',
  onChange,
  formData = {} // kept for call-site compatibility
}) {
  const tree = formatBookmarkGroups(bookmarkGroups)

  const handleCategoryChange = (categoryId) => {
    // New bookmarks keep random default color; category change does not overwrite it.
    if (onChange) {
      onChange(categoryId)
    }
  }

  return (
    <FormItem
      {...formItemLayout}
      label={e('bookmarkCategory')}
      name={name}
    >
      <TreeSelect
        treeData={tree}
        treeDefaultExpandAll
        showSearch
        onChange={handleCategoryChange}
      />
    </FormItem>
  )
}
