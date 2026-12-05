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

// Something behind the camera (World › Room walls/ceiling when the room is visible, visible scene
// objects): a ray from the target through the planned camera position checks for a real collision.
//  - no hit (no room, open space, or the way behind the camera is free): the camera moves back as far
//    as the shot needs, the focal length stays.
//  - hit: the camera stops just before the obstacle and a shorter focal length (LENS_STEPS) is chosen
//    so the subject fits again - a real wide shot in a closed room instead of a camera outside the walls.
//    Even the shortest step doesn't fit: shortest step, camera clamped before the obstacle.
// An invisible room and hidden objects don't count. Characters don't block (they would be in the shot).
const OBSTACLE_MARGIN = 0.3
const NEAR_IGNORE = 0.35 // hits this close to the target are the subject's own props (chair, table)
export const LENS_STEPS = [50, 35, 28, 24, 18]
const FocalLength = require('../../shared/focal-length')

const collectObstacles = scene => {
  const meshes = []
  if (!scene) return meshes
  scene.traverse(o => {
    if (o.isMesh && o.userData && o.userData.type === 'room') {
      // the room primitive itself carries visible = World › Room
      if (o.visible) meshes.push(o)
    }
  })
  const root = scene.children[0]
  if (root) root.children.forEach(o => {
    if (!o.visible || !o.userData || o.userData.type !== 'object') return
    o.traverseVisible(m => { if (m.isMesh && m.material && !(Array.isArray(m.material) ? m.material.every(x => x.visible === false) : m.material.visible === false)) meshes.push(m) })
  })
  return meshes
}

const raycaster = new THREE.Raycaster()
// Distance from target to the first obstacle on the way to position (beyond NEAR_IGNORE), or null
const obstacleDistance = (meshes, target, position) => {
  if (!meshes.length) return null
  const d = position.clone().sub(target)
  const length = d.length()
  if (length < 1e-6) return null
  raycaster.set(target, d.divideScalar(length))
  raycaster.near = NEAR_IGNORE
  raycaster.far = length + OBSTACLE_MARGIN
  // room faces only face inwards; both sides count as a wall
  const sides = []
  meshes.forEach(m => (Array.isArray(m.material) ? m.material : [m.material]).forEach(mat => { sides.push([mat, mat.side]); mat.side = THREE.DoubleSide }))
  let hits
  try { hits = raycaster.intersectObjects(meshes, false) } finally { sides.forEach(([mat, side]) => { mat.side = side }) }
  return hits.length ? hits[0].distance : null
}

// compute(fov) -> { position, target } | null. Returns { position, target, fov } with fov = null when
// the camera's own focal length stays.
const fitBehind = (scene, fov, compute) => {
  const first = compute(fov)
  if (!first) return null
  const meshes = collectObstacles(scene)
  const fits = r => {
    const hit = obstacleDistance(meshes, r.target, r.position)
    return { hit, ok: hit === null || r.position.distanceTo(r.target) <= hit - OBSTACLE_MARGIN }
  }
  let check = fits(first)
  if (check.ok) return { ...first, fov: null }
  let last = { r: first, hit: check.hit, fov: null }
  const mmNow = FocalLength.focalLengthExact(fov)
  for (const mm of LENS_STEPS) {
    if (mm >= mmNow - 0.5) continue
    const f = FocalLength.fovForFocalLength(mm)
    const r = compute(f)
    if (!r) continue
    check = fits(r)
    if (check.ok) return { ...r, fov: f }
    last = { r, hit: check.hit, fov: f }
  }
  // shortest lens still too long: clamp before the obstacle
  const { r, hit } = last
  const d = r.position.clone().sub(r.target)
  const len = d.length()
  const keep = Math.max(NEAR_IGNORE, hit - OBSTACLE_MARGIN)
  const position = len > keep ? r.target.clone().addScaledVector(d, keep / len) : r.position
  return { position, target: r.target, fov: last.fov }
}

const poseWithFov = (fit, subject, other) => {
  if (!fit) return null
  const pose = poseFromLookAt(fit.position, fit.target)
  if (fit.fov !== null) pose.fov = fit.fov
  return { pose, subject, other }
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
  const center = box.getCenter(new THREE.Vector3())
  const fit = fitBehind(scene, fov, f => {
    const t = Math.tan(THREE.Math.DEG2RAD * f / 2)
    const dist = Math.max((height * 1.12) / 2 / t, (width * 1.12) / 2 / (t * aspect)) + 0.35
    return { position: orbit(center, toCamera, dist, angle), target: center }
  })
  return poseWithFov(fit, subject, other)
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
  const pF = box.getCenter(new THREE.Vector3())
  const a = new THREE.Vector3(pS.x - pF.x, 0, pS.z - pF.z).normalize()
  const n = new THREE.Vector3(-a.z, 0, a.x)
  const base = pF.clone().addScaledVector(n, s * 0.35)
  const fit = fitBehind(scene, fov, f => {
    const dist = Math.max(0.7, sphere.radius / Math.tan(THREE.Math.DEG2RAD * f / 2))
    return { position: orbit(base, a.clone().negate(), dist, angle), target: pS }
  })
  return poseWithFov(fit, subject, foreground)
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
    const fit = fitBehind(scene, fov, f => {
      let cam = camera
      if (Math.abs(f - camera.fov) > 1e-6) { cam = camera.clone(); cam.fov = f; cam.updateProjectionMatrix() }
      const { position, target } = computeShot({ camera: cam, characters, selected: subject, shotAngle: shot.angle, shotSize: shot.size })
      return { position, target }
    })
    return poseWithFov(fit, subject, null)
  } catch (e) {
    console.warn('computeShotForCamera', e)
    return null
  }
}

export const poseEquals = (a, b, eps = 1e-6) =>
  !!a && !!b && ['x', 'y', 'z', 'rotation', 'tilt', 'roll'].every(k => Math.abs((a[k] || 0) - (b[k] || 0)) < eps)
