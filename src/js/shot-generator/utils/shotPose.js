// Pure pose computation for the shot chips (size / angle / framing / on): returns the camera pose
// without touching the camera or Redux. Applying it (updateObject) is up to the caller – so the same
// computation can run for hover previews (hint image, preview in the panel) and set the real camera on click.
//
// Framing:
//   single  size/angle around the "On" character (cameraUtils.computeShot)
//   ots     behind the nearest other character, looking at the "On" character; the camera stays on its side of the line of action
//   two     both characters in frame, camera perpendicular to the line between them on the current side
//   pov     eye height of the "On" character, looking at the other one's head
import * as THREE from 'three'
import {
  ShotSizes, ShotAnglesInfo,
  computeShot, poseFromLookAt, getShotBox, getHeadPosition, getClosestCharacter
} from './cameraUtils'

const Y_UP = new THREE.Vector3(0, 1, 0)

// Two-character shot: sizes tighter than MCU make no sense with two people
export const TWO_SHOT_SIZES = [ShotSizes.EXTREME_LONG, ShotSizes.LONG, ShotSizes.MEDIUM, ShotSizes.MEDIUM_CLOSE_UP]

const sideOf = (axis, origin, point) => {
  // Sign of the 2D cross product (xz) of the axis and (point - origin); 0 -> 0
  const c = axis.x * (point.z - origin.z) - axis.z * (point.x - origin.x)
  return c > 1e-6 ? 1 : c < -1e-6 ? -1 : 0
}

const headPoint = character => getHeadPosition(character)

// Visible room (World › Room): the computed camera stays inside it. A wide shot with a long lens
// would otherwise put the camera far outside the walls (85 mm WS: about 35 m) and show the room
// from outside. The camera moves towards the target along its line of sight, so framing direction and
// angle stay; the subject just fills more of the frame. Without a visible room nothing changes.
const ROOM_MARGIN = 0.3
const findVisibleRoom = scene => {
  let room = null
  scene.traverse(o => { if (!room && o.isMesh && o.userData && o.userData.type === 'room') room = o })
  return room && room.visible ? room : null
}
const keepInRoom = (scene, position, target) => {
  const room = scene && findVisibleRoom(scene)
  if (!room) return position
  const box = new THREE.Box3().setFromObject(room)
  if (box.isEmpty()) return position
  box.min.x += ROOM_MARGIN; box.max.x -= ROOM_MARGIN
  box.min.z += ROOM_MARGIN; box.max.z -= ROOM_MARGIN
  box.max.y -= ROOM_MARGIN
  if (box.min.x > box.max.x || box.min.z > box.max.z || box.containsPoint(position) || !box.containsPoint(target)) return position
  // largest t in [0, 1] with target + t * (position - target) inside the box
  const d = position.clone().sub(target)
  let t = 1
  for (const k of ['x', 'y', 'z']) {
    if (d[k] > 1e-9) t = Math.min(t, (box.max[k] - target[k]) / d[k])
    else if (d[k] < -1e-9) t = Math.min(t, (box.min[k] - target[k]) / d[k])
  }
  return target.clone().addScaledVector(d, Math.max(0, t))
}

const nearestOther = (characters, subject) => {
  const others = characters.filter(c => c.userData.id !== subject.userData.id)
  if (!others.length) return null
  const pos = subject.position
  return others.sort((a, b) => a.position.distanceTo(pos) - b.position.distanceTo(pos))[0]
}

// Position from center, horizontal direction (towards the camera), distance and angle chip
const orbit = (center, horizontal, dist, angle) => {
  const a = ShotAnglesInfo[angle] || 0
  const p = center.clone().addScaledVector(horizontal, dist * Math.cos(a))
  p.y -= dist * Math.sin(a)
  if (p.y < 0) p.y = 0
  return p
}

const twoShot = ({ scene, camera, subject, other, size, angle, fov, aspect }) => {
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
  // Perpendicular to the axis; side = the one the camera is currently on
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
  const position = keepInRoom(scene, orbit(center, toCamera, dist, angle), center)
  return { pose: poseFromLookAt(position, center), subject, other }
}

const ots = ({ scene, camera, subject, foreground, angle, fov }) => {
  const pS = headPoint(subject)
  const axisProbe = new THREE.Vector3(subject.position.x - foreground.position.x, 0, subject.position.z - foreground.position.z)
  if (axisProbe.length() < 0.05) return null
  axisProbe.normalize()
  // The camera stays on its side of the axis (180-degree rule); at 0 (exactly on the axis) left as before
  const s = sideOf(axisProbe, foreground.position, camera.position) || -1
  const box = getShotBox(foreground, s < 0 ? ShotSizes.OTS_LEFT : ShotSizes.OTS_RIGHT)
  const sphere = box.getBoundingSphere(new THREE.Sphere())
  const t = Math.tan(THREE.Math.DEG2RAD * fov / 2)
  const dist = Math.max(0.7, sphere.radius / t)
  const pF = box.getCenter(new THREE.Vector3())
  const a = new THREE.Vector3(pS.x - pF.x, 0, pS.z - pF.z).normalize()
  const n = new THREE.Vector3(-a.z, 0, a.x)
  const base = pF.clone().addScaledVector(n, s * 0.35)
  const position = keepInRoom(scene, orbit(base, a.clone().negate(), dist, angle), pS)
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

// Scene -> character objects (like SceneManagerR3fLarge)
export const getSceneCharacters = scene => (scene && scene.children[0])
  ? scene.children[0].children.filter(o => o.userData.type === 'character')
  : []

// shot = { size, angle, framing, character } (as in state.cameraShots), selections = selected IDs.
// Returns: { pose, subject, other } or null (not computable, e.g. only one character for ots/two/pov).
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
      const args = { scene, camera, subject, other, foreground: other, size: shot.size, angle: shot.angle, fov, aspect }
      return framing === 'ots' ? ots(args) : framing === 'two' ? twoShot(args) : pov(args)
    }
    const { position, target } = computeShot({ camera, characters, selected: subject, shotAngle: shot.angle, shotSize: shot.size })
    return { pose: poseFromLookAt(keepInRoom(scene, position, target), target), subject, other: null }
  } catch (e) {
    console.warn('computeShotForCamera', e)
    return null
  }
}

export const poseEquals = (a, b, eps = 1e-6) =>
  !!a && !!b && ['x', 'y', 'z', 'rotation', 'tilt', 'roll'].every(k => Math.abs((a[k] || 0) - (b[k] || 0)) < eps)
