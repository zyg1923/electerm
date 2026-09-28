/**
 * database default should init
 */

function parsor (themeTxt) {
  return themeTxt.split('\n').reduce((prev, line) => {
    let [key = '', value = ''] = line.split('=')
    key = key.trim()
    value = value.trim()
    if (!key || !value) {
      return prev
    }
    prev[key] = value
    return prev
  }, {})
}

const defaultThemeDark = () => {
  return parsor(`
main-dark=#000
main-light=#2E3338
text=#ddd
text-light=#fff
text-dark=#888
text-disabled=#777
primary=#08c
info=#FFD166
success=#06D6A0
error=#EF476F
warn=#E55934
main=#121214
  `)
}
const defaultThemeLightFunc = () => {
  return parsor(`
      main=#ededed
      main-dark=#cccccc
      main-light=#fefefe
      text=#555
      text-light=#777
      text-dark=#444
      text-disabled=#888
      primary=#08c
      info=#FFD166
      success=#06D6A0
      error=#EF476F
      warn=#E55934
    `)
}

const defaultThemeLightTerminal = () => {
  return parsor(`
background=#121214
foreground=#af9a91
cursor=#af9a91
selectionBackground=#575256
cursorAccent=#121214
black=#572100
red=#ba3934
green=#91773f
yellow=#b55600
blue=#5f63b4
magenta=#a17c7b
cyan=#8faea9
white=#af9a91
brightBlack=#4e4b61
brightRed=#d9443f
brightGreen=#d6b04e
brightYellow=#f66813
brightBlue=#8086ef
brightMagenta=#e2c2bb
brightCyan=#a4dce7
brightWhite=#d2c7a9
    `
  )
}

const defaultThemeDarkTerminal = () => {
  return {
    foreground: '#bbbbbb',
    background: '#20111b',
    cursor: '#b5bd68',
    cursorAccent: '#1d1f21',
    selectionBackground: 'rgba(200, 200, 200, 0.6)',
    black: '#575757',
    red: '#FF2C6D',
    green: '#19f9d8',
    yellow: '#FFB86C',
    blue: '#45A9F9',
    magenta: '#FF75B5',
    cyan: '#B084EB',
    white: '#CDCDCD',
    brightBlack: '#757575',
    brightRed: '#FF2C6D',
    brightGreen: '#19f9d8',
    brightYellow: '#FFCC95',
    brightBlue: '#6FC1FF',
    brightMagenta: '#FF9AC1',
    brightCyan: '#BCAAFE',
    brightWhite: '#E6E6E6'
  }
}

export function defaultTheme () {
  return {
    id: 'default',
    name: 'default',
    themeConfig: defaultThemeDarkTerminal(),
    uiThemeConfig: defaultThemeDark()
  }
}

export function defaultThemeLight () {
  return {
    id: 'defaultLight',
    name: 'default light',
    themeConfig: defaultThemeLightTerminal(),
    uiThemeConfig: defaultThemeLightFunc()
  }
}

/**
 * Rounded soft dark theme (built-in, rounded & softer visuals).
 * borderRadius is a custom meta field consumed by store.uiThemeConfig
 * (antd ConfigProvider token) and by main.jsx css-var injection.
 */
const roundedDarkUi = () => {
  return parsor(`
main=#191c22
main-dark=#10131a
main-light=#242834
text=#c6ccd8
text-light=#f0f2f7
text-dark=#8a93a6
text-disabled=#5d6575
primary=#7b8cff
info=#6cb6ff
success=#3ecf8e
error=#ff7a9e
warn=#ffb86b
  `)
}

const roundedDarkTerminal = () => {
  return {
    foreground: '#c6ccd8',
    background: '#191c22',
    cursor: '#7b8cff',
    cursorAccent: '#191c22',
    selectionBackground: 'rgba(123, 140, 255, 0.35)',
    black: '#3b4252',
    red: '#e06c75',
    green: '#98c379',
    yellow: '#e5c07b',
    blue: '#61afef',
    magenta: '#c678dd',
    cyan: '#56b6c2',
    white: '#abb2bf',
    brightBlack: '#5c6370',
    brightRed: '#ff7a9e',
    brightGreen: '#69dbb5',
    brightYellow: '#ffcb8f',
    brightBlue: '#8fb8ff',
    brightMagenta: '#e0a6f0',
    brightCyan: '#7dd8e3',
    brightWhite: '#e6e9f0'
  }
}

const roundedLightUi = () => {
  return parsor(`
main=#f5f6fa
main-dark=#e7e9f0
main-light=#ffffff
text=#5b6375
text-light=#2e3440
text-dark=#8a91a3
text-disabled=#a3aabb
primary=#5b7cfa
info=#4aa8ff
success=#22c08d
error=#f4719e
warn=#f59e5e
  `)
}

const roundedLightTerminal = () => {
  return {
    foreground: '#3f4658',
    background: '#f5f6fa',
    cursor: '#5b7cfa',
    cursorAccent: '#f5f6fa',
    selectionBackground: 'rgba(91, 124, 250, 0.25)',
    black: '#3b4252',
    red: '#cf6170',
    green: '#2e9e6e',
    yellow: '#b8892e',
    blue: '#3d6de0',
    magenta: '#a05bb5',
    cyan: '#2a9ba3',
    white: '#5c6370',
    brightBlack: '#8b93a3',
    brightRed: '#e05f8f',
    brightGreen: '#35b57e',
    brightYellow: '#d19a3f',
    brightBlue: '#5a83ee',
    brightMagenta: '#b76fd0',
    brightCyan: '#35aeb8',
    brightWhite: '#2e3440'
  }
}

export function roundedDarkTheme () {
  return {
    id: 'rounded-dark',
    name: 'Rounded Dark',
    borderRadius: 16,
    rounded: true,
    themeConfig: roundedDarkTerminal(),
    uiThemeConfig: roundedDarkUi()
  }
}

export function roundedLightTheme () {
  return {
    id: 'rounded-light',
    name: 'Rounded Light',
    borderRadius: 16,
    rounded: true,
    themeConfig: roundedLightTerminal(),
    uiThemeConfig: roundedLightUi()
  }
}
