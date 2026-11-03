// shotMeta: Beschreibung der Kamerawahl, die beim Speichern/Einfuegen eines Shots (saveShot/insertShot) mit ins Board geht.
// Vertrag mit dem Hauptfenster: { camera, mm, height, size, angle, framing, on, text } – Felder ohne Wert fehlen.
import { getSceneObjects, getActiveCamera } from '../../shared/reducers/shot-generator'
import { shotInfo, focalLengthMm } from './shotChips'
import { HINTS } from './shotHints'

export const buildShotMeta = state => {
  const cam = getSceneObjects(state)[getActiveCamera(state)]
  if (!cam || cam.type !== 'camera') return null
  const shot = state.cameraShots[cam.id]
  const { framing, size, angle } = shotInfo(shot)
  const meta = { camera: cam.name || cam.displayName || 'Camera', mm: focalLengthMm(cam.fov) }
  if (typeof cam.z === 'number') meta.height = Math.round(cam.z * 100) / 100
  if (size) meta.size = size
  if (angle) meta.angle = angle
  if (framing) meta.framing = framing
  const on = shot && shot.character && getSceneObjects(state)[shot.character]
  if (on) meta.on = on.name || on.displayName
  const text = [framing, size, angle].filter(Boolean).map(k => (HINTS[k] || { name: k }).name).join(' · ')
  if (text) meta.text = text
  return meta
}
