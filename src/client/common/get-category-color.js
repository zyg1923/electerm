/**
 * Default color for a new bookmark: always a random hex.
 * (Category color is no longer auto-applied on create.)
 */

import { getRandomHexColor } from './rand-hex-color.js'

export function getColorFromCategory () {
  return getRandomHexColor()
}
