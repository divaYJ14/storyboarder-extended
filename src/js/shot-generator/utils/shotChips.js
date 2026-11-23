// Shot chips (size/angle/framing) and focal length: shared source for the camera inspector (chips)
// and the image info HUD in the shot camera panel, so both show the same terms and values.
import { ShotSizes, ShotAngles } from './cameraUtils'
const FocalLength = require('../../shared/focal-length')

// Chip -> value in utils/cameraUtils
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

// long form of the angle for the HUD (chip "Eye" -> "Eye level")
const ANGLE_LONG = { Low: 'Low angle', Eye: 'Eye level', High: 'High angle', Overhead: 'Overhead' }

// Focal length in mm from the vertical fov – one computation for every display (shared/focal-length.js,
// same as the camera inspector "Lens": aspect ratio 2.3489 as upstream)
export const focalLengthMm = FocalLength.focalLengthMm

const labelFor = (chips, value) => {
  const hit = chips.find(([, v]) => v !== null && v === value)
  return hit ? hit[0] : null
}

// Image info of a camera from its shot state (state.cameraShots[id]) – the same source as the active chips.
// Parts that aren't set or aren't unambiguous are missing (null) instead of guessed.
export const shotInfo = (shot = {}) => {
  const size = labelFor(SIZE_CHIPS, shot.size)
  const angle = labelFor(ANGLE_CHIPS, shot.angle)
  // Inspector: without a choice "Single" is active – only mention it in the HUD if anything was chosen at all
  const framing = (size || angle || shot.framing) ? (FRAMING_LABEL[shot.framing] || 'Single') : null
  return { framing, size, angle, angleLong: angle ? ANGLE_LONG[angle] : null }
}
