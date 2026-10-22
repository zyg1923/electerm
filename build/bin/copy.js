const { resolve } = require('path')
const { existsSync, mkdirSync, copyFileSync, readdirSync } = require('fs')
const { cp, echo } = require('shelljs')

const toImages = resolve(__dirname, '../../work/app/assets/images/')
const toIcons = resolve(__dirname, '../../work/app/assets/icons')
const toRounded = resolve(__dirname, '../../work/app/assets/rounded-icons')

mkdirSync(toImages, { recursive: true })

// Brand images
const resImgs = resolve(
  __dirname,
  '../../node_modules/@electerm/electerm-resource/res/imgs'
)
if (existsSync(resImgs)) {
  cp('-r', resolve(resImgs, '*'), toImages)
  echo('[copy] res/imgs → assets/images')
}

// Tray icon (old tray-icons/* path no longer ships in electerm-resource)
const trayCandidates = [
  resolve(__dirname, '../../node_modules/@electerm/electerm-resource/build-res/linux/16x16.png'),
  resolve(__dirname, '../../node_modules/@electerm/electerm-resource/res/imgs/electerm-round-128x128.png')
]
const trayDest = resolve(toImages, 'electerm-tray.png')
for (const src of trayCandidates) {
  if (existsSync(src)) {
    copyFileSync(src, trayDest)
    echo('[copy] tray → assets/images/electerm-tray.png')
    break
  }
}

// File-type icons
const from0 = resolve(__dirname, '../../node_modules/electerm-icons/icons')
if (existsSync(from0)) {
  cp('-r', from0, toIcons)
  echo('[copy] electerm-icons → assets/icons')
} else {
  echo('[copy] skip electerm-icons (missing)')
}

// Rounded icons from source
const fromRounded = resolve(__dirname, '../../src/client/entry/rounded-icons')
if (existsSync(fromRounded) && readdirSync(fromRounded).length) {
  cp('-r', fromRounded, toRounded)
  echo('[copy] rounded-icons → assets/rounded-icons')
} else {
  echo('[copy] skip rounded-icons (missing or empty)')
}
