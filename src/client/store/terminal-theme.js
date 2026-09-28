/**
 * theme related functions
 */

import {
  settingMap
} from '../common/constants'
import { convertTheme } from '../common/terminal-theme'
import {
  defaultTheme,
  defaultThemeLight,
  roundedDarkTheme,
  roundedLightTheme
} from '../common/theme-defaults'

export default Store => {
  Store.prototype.getTerminalThemes = function () {
    const t1 = defaultTheme()
    const t2 = defaultThemeLight()
    const t3 = roundedDarkTheme()
    const t4 = roundedLightTheme()
    return [
      t1,
      t2,
      t3,
      t4,
      ...window.store.getItems(settingMap.terminalThemes).filter(d => {
        return d && d.id !== t1.id && d.id !== t2.id &&
          d.id !== t3.id && d.id !== t4.id
      })
    ]
  }

  Store.prototype.setTheme = function (id) {
    window.store.updateConfig({
      theme: id
    })
  }

  Store.prototype.addTheme = function (theme) {
    window.store.addItem(theme, settingMap.terminalThemes)
  }

  Store.prototype.editTheme = function (id, updates) {
    return window.store.editItem(
      id, updates, settingMap.terminalThemes
    )
  }

  Store.prototype.delTheme = function ({ id }) {
    window.store.delItem({ id }, settingMap.terminalThemes)
  }

  Store.prototype.getThemeConfig = function () {
    const { store } = window
    const draft = store.previewThemeDraft
    if (draft && draft.themeConfig) {
      return copy(draft.themeConfig)
    }
    const all = store.getSidebarList(settingMap.terminalThemes)
    const themeId = store.previewThemeId || store.config.theme
    return (all.find(d => d.id === themeId) || {}).themeConfig || {}
  }

  Store.prototype.fixThemes = function (themes) {
    return themes.map(t => {
      const d1 = defaultTheme()
      const d2 = defaultThemeLight()
      const d3 = roundedDarkTheme()
      const d4 = roundedLightTheme()
      const isDefaultTheme = t.id === d1.id
      const isDefaultThemeLight = t.id === d2.id
      const isRoundedDark = t.id === d3.id
      const isRoundedLight = t.id === d4.id
      if (isDefaultTheme) {
        Object.assign(t, d1)
      } else if (isDefaultThemeLight) {
        Object.assign(t, d2)
      } else if (isRoundedDark) {
        Object.assign(t, d3)
      } else if (isRoundedLight) {
        Object.assign(t, d4)
      } else if (!t.uiThemeConfig) {
        t.uiThemeConfig = d1.uiThemeConfig
      }
      return t
    })
  }

  Store.prototype.setItermThemes = function (arr) {
    window.store.itermThemes = arr
  }

  Store.prototype.fetchItermThemes = async function () {
    const list = await window.pre.runGlobalAsync('listItermThemes')
    window.store.setItermThemes(
      list.map(d => {
        const obj = convertTheme(d)
        return {
          ...obj,
          id: 'iterm#' + obj.name,
          readonly: true,
          type: 'iterm'
        }
      })
    )
  }
}
