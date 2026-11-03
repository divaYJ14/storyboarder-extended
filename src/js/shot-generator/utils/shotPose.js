// Reine Pose-Rechnung fuer die Shot-Chips (Size / Angle / Framing / On): liefert die Kamerapose zurueck,
// ohne Kamera oder Redux anzufassen. Die Anwendung (updateObject) macht der Aufrufer – so kann dieselbe
// Rechnung fuer Hover-Vorschauen laufen (Hint-Bild, Vorschau im Panel) und beim Klick die echte Kamera setzen.
//
// Framing:
//   single  Groesse/Winkel um die "On"-Figur (cameraUtils.computeShot)
//   ots     hinter der naechsten anderen Figur, Blick auf die "On"-Figur; Kamera bleibt auf ihrer Seite der Handlungsachse
//   two     beide Figuren im Bild, Kamera senkrecht zur Verbindungslinie auf der aktuellen Seite
//   pov     Augenhoehe der "On"-Figur, Blick auf den Kopf der anderen
import * as THREE from 'three'
import {
  ShotSizes, ShotAnglesInfo,
  computeShot, poseFromLookAt, getShotBox, getHeadPosition, getClosestCharacter
} from './cameraUtils'

const Y_UP = new THREE.Vector3(0, 1, 0)

// Zwei-Figuren-Bild: engere Groessen als MCU ergeben bei zwei Personen keinen Sinn
export const TWO_SHOT_SIZES = [ShotSizes.EXTREME_LONG, ShotSizes.LONG, ShotSizes.MEDIUM, ShotSizes.MEDIUM_CLOSE_UP]

const sideOf = (axis, origin, point) => {
  // Vorzeichen des 2D-Kreuzprodukts (xz) von Achse und (Punkt - Ursprung); 0 -> 0
  const c = axis.x * (point.z - origin.z) - axis.z * (point.x - origin.x)
  return c > 1e-6 ? 1 : c < -1e-6 ? -1 : 0
}

const headPoint = character => getHeadPosition(character)

const nearestOther = (characters, subject) => {
  const others = characters.filter(c => c.userData.id !== subject.userData.id)
  if (!others.length) return null
  const pos = subject.position
  return others.sort((a, b) => a.position.distanceTo(pos) - b.position.distanceTo(pos))[0]
}

// Position aus Zentrum, horizontaler Richtung (zur Kamera hin), Abstand und Winkelchip
const orbit = (center, horizontal, dist, angle) => {
  const a = ShotAnglesInfo[angle] || 0
  const p = center.clone().addScaledVector(horizontal, dist * Math.cos(a))
  p.y -= dist * Math.sin(a)
  if (p.y < 0) p.y = 0
  return p
}

const twoShot = ({ camera, subject, other, size, angle, fov, aspect }) => {
  if (!TWO_SHOT_SIZES.includes(size)) size = ShotSizes.MEDIUM
  const boxA = getShotBox(subject, size)
  const boxB = getShotBox(other, size)
  const box = boxA.clone().union(boxB)
  const ca = boxA.getCenter(new THREE.Vector3()), cb = boxB.getCenter(new THREE.Vector3())
  const axis = new THREE.Vector3(cb.x - ca.x, 0, cb.z - ca.z)
  const length = axis.length()
  if (length < 0.05) return null
  axis.divideScalar(length)
  const mid = ca.clone().add(cb).multiplyScalar(0.5)
  // Senkrechte zur Achse; Seite = die, auf der die Kamera gerade steht
  const n = new THREE.Vector3(-axis.z, 0, axis.x)
  const s = sideOf(axis, mid, camera.position) || 1
  const toCamera = n.multiplyScalar(s)

  const sa = boxA.getSize(new THREE.Vector3()), sb = boxB.getSize(new THREE.Vector3())
  const half = Math.max(0.3, 0.5 * Math.max(sa.x, sa.z, sb.x, sb.z))
  const width = length + 2 * half
  const height = box.max.y - box.min.y
  const t = Math.tan(THREE.Math.DEG2RAD * fov / 2)
  const dist = Math.max((height * 1.12) / 2 / t, (width * 1.12) / 2 / (t * aspect)) + 0.35

  const center = box.getCenter(new THREE.Vector3())
  const position = orbit(center, toCamera, dist, angle)
  return { pose: poseFromLookAt(position, center), subject, other }
}

const ots = ({ camera, subject, foreground, angle, fov }) => {
  const pS = headPoint(subject)
  const axisProbe = new THREE.Vector3(subject.position.x - foreground.position.x, 0, subject.position.z - foreground.position.z)
  if (axisProbe.length() < 0.05) return null
  axisProbe.normalize()
  // Kamera bleibt auf ihrer Seite der Achse (180-Grad-Regel); bei 0 (genau auf der Achse) wie bisher links
  const s = sideOf(axisProbe, foreground.position, camera.position) || -1
  const box = getShotBox(foreground, s < 0 ? ShotSizes.OTS_LEFT : ShotSizes.OTS_RIGHT)
  const sphere = box.getBoundingSphere(new THREE.Sphere())
  const t = Math.tan(THREE.Math.DEG2RAD * fov / 2)
  const dist = Math.max(0.7, sphere.radius / t)
  const pF = box.getCenter(new THREE.Vector3())
  const a = new THREE.Vector3(pS.x - pF.x, 0, pS.z - pF.z).normalize()
  const n = new THREE.Vector3(-a.z, 0, a.x)
  const base = pF.clone().addScaledVector(n, s * 0.35)
  const position = orbit(base, a.clone().negate(), dist, angle)
  return { pose: poseFromLookAt(position, pS), subject, other: foreground }
}

const pov = ({ subject, other }) => {
  const eye = headPoint(subject)
  const target = headPoint(other)
  const forward = new THREE.Vector3(target.x - eye.x, 0, target.z - eye.z)
  if (forward.length() < 0.05) return null
  forward.normalize()
  const position = eye.clone().addScaledVector(forward, 0.12)
  return { pose: poseFromLookAt(position, target), subject, other }
}

// Szene -> Figuren-Objekte (wie SceneManagerR3fLarge)
export const getSceneCharacters = scene => (scene && scene.children[0])
  ? scene.children[0].children.filter(o => o.userData.type === 'character')
  : []

// shot = { size, angle, framing, character } (wie in state.cameraShots), selections = Auswahl-IDs.
// Rueckgabe: { pose, subject, other } oder null (nicht berechenbar, z. B. nur eine Figur bei ots/two/pov).
export const computeShotForCamera = ({ scene, camera, shot, selections = [] }) => {
  try {
    const characters = getSceneCharacters(scene)
    if (!characters.length) return null
    let subject = shot.character && characters.find(c => c.userData.id === shot.character)
    if (!subject) subject = characters.find(c => selections.indexOf(c.userData.id) >= 0)
    if (!subject) subject = getClosestCharacter(characters, camera)
    const fov = camera.fov
    const aspect = camera.aspect || 1.78
    const framing = shot.framing || 'single'
    const other = nearestOther(characters, subject)

    if (framing === 'ots' || framing === 'two' || framing === 'pov') {
      if (!other) return null
      const args = { camera, subject, other, foreground: other, size: shot.size, angle: shot.angle, fov, aspect }
      return framing === 'ots' ? ots(args) : framing === 'two' ? twoShot(args) : pov(args)
    }
    const { position, target } = computeShot({ camera, characters, selected: subject, shotAngle: shot.angle, shotSize: shot.size })
    return { pose: poseFromLookAt(position, target), subject, other: null }
  } catch (e) {
    console.warn('computeShotForCamera', e)
    return null
  }
}

export const poseEquals = (a, b, eps = 1e-6) =>
  !!a && !!b && ['x', 'y', 'z', 'rotation', 'tilt', 'roll'].every(k => Math.abs(a[k] - b[k]) < eps)
