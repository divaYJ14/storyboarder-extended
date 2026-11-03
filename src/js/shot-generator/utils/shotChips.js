// Shot-Chips (Size/Angle/Framing) und Brennweite: gemeinsame Quelle fuer den Kamera-Inspector (Chips)
// und das Bildinfo-HUD im Shot-camera-Panel, damit beide dieselben Begriffe und Werte zeigen.
import * as THREE from 'three'
import { ShotSizes, ShotAngles } from './cameraUtils'

// Chip -> Wert in utils/cameraUtils
export const SIZE_CHIPS = [
  ['WS', ShotSizes.EXTREME_LONG],
  ['FS', ShotSizes.LONG],
  ['MS', ShotSizes.MEDIUM],
  ['MCU', ShotSizes.MEDIUM_CLOSE_UP],
  ['CU', ShotSizes.CLOSE_UP],
  ['ECU', ShotSizes.EXTREME_CLOSE_UP]
]
export const ANGLE_CHIPS = [
  ['Low', ShotAngles.LOW],
  ['Eye', ShotAngles.EYE],
  ['High', ShotAngles.HIGH],
  ['Overhead', ShotAngles.BIRDS_EYE]
]
export const FRAMING_CHIPS = [
  ['Single', 'single'],
  ['OTS', 'ots'],
  ['Two shot', 'two'],
  ['POV', 'pov']
]

const FRAMING_LABEL = { single: 'Single', ots: 'OTS', two: 'Two shot', pov: 'POV' }

// Langform des Winkels fuers HUD (Chip "Eye" -> "Eye level")
const ANGLE_LONG = { Low: 'Low angle', Eye: 'Eye level', High: 'High angle', Overhead: 'Overhead' }

// Brennweite in mm aus dem vertikalen fov – genau wie im Kamera-Inspector ("Lens"),
// im Kamera-Symbol der Draufsicht und im Panelkopf (Seitenverhaeltnis 2.3489 wie Upstream)
const fakeCamera = new THREE.PerspectiveCamera(50, 2.348927875243665)
export const focalLengthMm = fov => {
  fakeCamera.fov = fov
  return Math.round(fakeCamera.getFocalLength())
}

const labelFor = (chips, value) => {
  const hit = chips.find(([, v]) => v !== null && v === value)
  return hit ? hit[0] : null
}

// Bildinfo einer Kamera aus ihrem Shot-Zustand (state.cameraShots[id]) – dieselbe Quelle wie die aktiven Chips.
// Teile, die nicht gesetzt oder nicht eindeutig sind, fehlen (null) statt geraten zu werden.
export const shotInfo = (shot = {}) => {
  const size = labelFor(SIZE_CHIPS, shot.size)
  const angle = labelFor(ANGLE_CHIPS, shot.angle)
  // Inspector: ohne Wahl ist "Single" aktiv – im HUD nur nennen, wenn ueberhaupt etwas gewaehlt wurde
  const framing = (size || angle || shot.framing) ? (FRAMING_LABEL[shot.framing] || 'Single') : null
  return { framing, size, angle, angleLong: angle ? ANGLE_LONG[angle] : null }
}
