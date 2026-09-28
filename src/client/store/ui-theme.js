/**
 * ui theme functions
 */

import {
  settingMap
} from '../common/constants'
import {
  defaultTheme
} from '../common/theme-defaults'

import copy from 'json-deep-copy'

export default Store => {
  Store.prototype.getUiThemeConfig = function () {
    const { store } = window
    const draft = store.previewThemeDraft
    if (draft && draft.uiThemeConfig) {
      return copy({
        ...draft.uiThemeConfig,
        borderRadius: draft.borderRadius != null
          ? draft.borderRadius
          : 8
      })
    }
    const themeId = store.previewThemeId || store.config.theme
    const theme = store.getSidebarList(settingMap.terminalThemes)
      .find(d => d.id === themeId)
    if (theme && theme.uiThemeConfig) {
      return copy({
        ...theme.uiThemeConfig,
        borderRadius: theme.borderRadius != null
          ? theme.borderRadius
          : 8
      })
    }
    return copy({
      ...defaultTheme().uiThemeConfig,
      borderRadius: defaultTheme().borderRadius != null
        ? defaultTheme().borderRadius
        : 8
    })
  }
}
