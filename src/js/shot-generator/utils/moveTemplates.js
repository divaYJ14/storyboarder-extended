// Camera move templates of the timeline ("Camera move" button): build camera keyframes from a
// template (Push in, Arc ...), a few values and the current camera pose.
// Pure computation without Redux/Three, so it is easy to test (node: require this file).
// Coordinates like Redux: x/y = floor, z = height; angles in radians, fov in degrees (vertical).

const { snap, sameTime, POSE_KEYS } = require('../../shared/keyframes')

const DEG = Math.PI / 180
const ARC_STEP = 22.5 * DEG     // in-between keys of an arc (Catmull-Rom between them stays close to the circle)
const MIN_SUBJECT = 0.3         // m: dolly zoom / push in stop this far in front of the subject
const MIN_HEIGHT = 0.05         // m: crane/pedestal never go below the floor

// dir: the choice of the first value. sign +1 = the first option.
// Templates without a direction choice carry a fixed sign (Push in +1, Pull out -1).
const TEMPLATES = [
  { id: 'push-in', group: 'Dolly', label: 'Push in', sign: 1, amount: 'distance' },
  { id: 'pull-out', group: 'Dolly', label: 'Pull out', sign: -1, amount: 'distance' },
  { id: 'track', group: 'Dolly', label: 'Track', dirs: ['Right', 'Left'], amount: 'distance' },
  { id: 'pan', group: 'Head', label: 'Pan', dirs: ['Left', 'Right'], amount: 'angle' },
  { id: 'tilt', group: 'Head', label: 'Tilt', dirs: ['Up', 'Down'], amount: 'angle' },
  { id: 'arc', group: 'Rig', label: 'Arc', dirs: ['Left', 'Right'], amount: 'angle', pivot: true },
  { id: 'crane', group: 'Rig', label: 'Crane', dirs: ['Up', 'Down'], amount: 'height', pivot: true },
  { id: 'pedestal', group: 'Rig', label: 'Pedestal', dirs: ['Up', 'Down'], amount: 'height' },
  { id: 'zoom', group: 'Lens', label: 'Zoom', dirs: ['In', 'Out'], amount: 'factor' },
  { id: 'dolly-zoom', group: 'Lens', label: 'Dolly zoom', dirs: ['In', 'Out'], amount: 'distance', pivot: true }
]
const GROUPS = ['Dolly', 'Head', 'Rig', 'Lens']
const templateOf = id => TEMPLATES.find(t => t.id === id) || null

// slider ranges of the amount values
const AMOUNTS = {
  distance: { label: 'Distance', min: 0.1, max: 10, step: 0.1, unit: 'm' },
  angle: { label: 'Angle', min: 5, max: 180, step: 5, unit: '°' },
  height: { label: 'Height', min: 0.1, max: 5, step: 0.1, unit: 'm' },
  factor: { label: 'Factor', min: 1.1, max: 4, step: 0.1, unit: '×' }
}

// camera directions (see storyboarder-codebasis: forward F, right R0)
const forwardOf = p => [-Math.sin(p.rotation) * Math.cos(p.tilt), -Math.cos(p.rotation) * Math.cos(p.tilt), Math.sin(p.tilt)]
const rightOf = p => [Math.cos(p.rotation), -Math.sin(p.rotation), 0]

const poseCopy = p => { const o = {}; POSE_KEYS.forEach(k => { o[k] = Number(p[k]) || 0 }); return o }
const round1 = v => Math.round(v * 10) / 10
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))

// Point the move turns around / aims at (world, z = height).
// 1. selected character/object, 2. nearest character in front of the camera, 3. point 3 m in front.
const aimPointOf = o => [o.x || 0, o.y || 0, (o.z || 0) + (o.type === 'character' ? (o.height || 1.7) * 0.6 : (o.height || 0.5) / 2)]

const pivotCandidates = (sceneObjects, cam) => {
  const list = Object.values(sceneObjects || {})
    .filter(o => o && (o.type === 'character' || o.type === 'object') && o.visible !== false)
  const F = forwardOf(cam)
  return list.map(o => {
    const p = aimPointOf(o)
    const d = [p[0] - cam.x, p[1] - cam.y, p[2] - cam.z]
    const depth = d[0] * F[0] + d[1] * F[1] + d[2] * F[2]
    return { id: o.id, name: o.displayName || o.name || o.id, type: o.type, point: p, depth, dist: Math.hypot(d[0], d[1]) }
  })
}

const findPivot = (sceneObjects, selections, cam) => {
  const all = pivotCandidates(sceneObjects, cam)
  const sel = (selections || []).map(id => all.find(c => c.id === id)).find(Boolean)
  if (sel) return sel
  const front = all.filter(c => c.type === 'character' && c.depth > 0.3).sort((a, b) => a.depth - b.depth)[0]
  if (front) return front
  return depthPoint(cam, 3)
}

// "Point at subject depth": on the view axis, at the depth of the nearest character in front (else 3 m)
const depthPoint = (cam, depth) => {
  const F = forwardOf(cam)
  return { id: null, name: 'Point in front', type: 'point', point: [cam.x + F[0] * depth, cam.y + F[1] * depth, cam.z + F[2] * depth], depth, dist: depth * Math.hypot(F[0], F[1]) }
}

// default values of a template for this camera/pivot
const defaultsFor = (id, cam, pivot) => {
  const D = pivot ? Math.max(pivot.depth || pivot.dist || 3, 0.5) : 3
  const t = templateOf(id)
  if (!t) return {}
  const amount = {
    'push-in': clamp(round1(D * 0.4), 0.2, 5),
    'pull-out': clamp(round1(D * 0.4), 0.2, 5),
    'track': 1,
    'pan': 45,
    'tilt': 20,
    'arc': 45,
    'crane': 1,
    'pedestal': 0.5,
    'zoom': 2,
    'dolly-zoom': clamp(round1(D * 0.5), 0.2, Math.max(0.2, D - MIN_SUBJECT))
  }[id]
  return { dir: 0, amount }
}

// Pose generator: s in [0,1] -> pose, plus how many segments (in-between keys) the move needs.
// sign: +1 = first direction option (or the template's fixed sign).
const generator = (id, amount, sign, p0, pivot) => {
  const F = forwardOf(p0), R = rightOf(p0)
  const P = pivot ? pivot.point : null
  const at = (s, patch) => ({ ...p0, ...patch(s) })
  switch (id) {
    case 'push-in':
    case 'pull-out': {
      let d = amount * sign
      // never drive through the subject: stop MIN_SUBJECT in front of it
      if (d > 0 && pivot && pivot.depth > 0) d = Math.min(d, Math.max(0, pivot.depth - MIN_SUBJECT))
      return { n: 1, f: s => at(s, () => ({ x: p0.x + F[0] * d * s, y: p0.y + F[1] * d * s, z: Math.max(MIN_HEIGHT, p0.z + F[2] * d * s) })) }
    }
    case 'track': {
      const d = amount * sign
      return { n: 1, f: s => at(s, () => ({ x: p0.x + R[0] * d * s, y: p0.y + R[1] * d * s })) }
    }
    case 'pan': {
      const a = amount * DEG * sign // left = rotation grows
      return { n: Math.ceil(amount / 90), f: s => at(s, () => ({ rotation: p0.rotation + a * s })) }
    }
    case 'tilt': {
      const end = clamp(p0.tilt + amount * DEG * sign, -89 * DEG, 89 * DEG)
      return { n: 1, f: s => at(s, () => ({ tilt: p0.tilt + (end - p0.tilt) * s })) }
    }
    case 'arc': {
      // orbit around the pivot's vertical axis; offset o = rho (sin phi, cos phi), phi grows = camera moves right
      const a = amount * DEG * (sign > 0 ? -1 : 1) // Left (sign +1) = phi shrinks
      const ox = p0.x - P[0], oy = p0.y - P[1]
      const rho = Math.hypot(ox, oy), phi = Math.atan2(ox, oy)
      return {
        n: Math.max(1, Math.ceil(amount * DEG / ARC_STEP - 1e-6)),
        f: s => at(s, () => ({ x: P[0] + rho * Math.sin(phi + a * s), y: P[1] + rho * Math.cos(phi + a * s), rotation: p0.rotation + a * s }))
      }
    }
    case 'crane':
    case 'pedestal': {
      const zEnd = Math.max(MIN_HEIGHT, p0.z + amount * sign)
      if (id === 'pedestal' || !P) return { n: 1, f: s => at(s, () => ({ z: p0.z + (zEnd - p0.z) * s })) }
      // crane keeps aiming at the pivot: the tilt changes by how much the aim angle changes
      const h = Math.max(0.01, Math.hypot(P[0] - p0.x, P[1] - p0.y))
      const aim = z => Math.atan2(P[2] - z, h)
      return { n: 2, f: s => { const z = p0.z + (zEnd - p0.z) * s; return at(s, () => ({ z, tilt: clamp(p0.tilt + aim(z) - aim(p0.z), -89 * DEG, 89 * DEG) })) } }
    }
    case 'zoom': {
      // In (sign +1): the image gets 'amount' times bigger -> tan(fov/2) shrinks by that factor
      const t0 = Math.tan(p0.fov * DEG / 2)
      return { n: 1, f: s => at(s, () => ({ fov: clamp(2 * Math.atan(t0 / Math.pow(amount, sign * s)) / DEG, 1, 150) })) }
    }
    case 'dolly-zoom': {
      // In (sign +1) = push in + zoom out. tan(fov/2) * distance stays constant, so the subject keeps its size.
      const D0 = Math.max(MIN_SUBJECT * 2, pivot && pivot.depth > 0 ? pivot.depth : 3)
      const D1 = Math.max(MIN_SUBJECT, D0 - amount * sign)
      const k = Math.tan(p0.fov * DEG / 2) * D0
      return {
        n: 6,
        f: s => {
          const D = D0 + (D1 - D0) * s, d = D0 - D
          return at(s, () => ({
            x: p0.x + F[0] * d, y: p0.y + F[1] * d, z: Math.max(MIN_HEIGHT, p0.z + F[2] * d),
            fov: clamp(2 * Math.atan(k / D) / DEG, 1, 150)
          }))
        }
      }
    }
  }
  return null
}

// Build the keys of a move.
// opts: { id, dir (index of the direction option), amount, pose (current camera), pivot,
//         currentIs: 'start'|'end', t0, t1, ease: 'smooth'|'linear' }
const buildMove = opts => {
  const t = templateOf(opts.id)
  if (!t) return []
  const sign = t.sign || (opts.dir ? -1 : 1)
  const fromEnd = opts.currentIs === 'end'
  // current view is the end: run the opposite move from here and play it backwards
  const g = generator(opts.id, Number(opts.amount) || 0, fromEnd ? -sign : sign, poseCopy(opts.pose), opts.pivot)
  if (!g) return []
  const t0 = snap(opts.t0), t1 = snap(opts.t1)
  const keys = []
  for (let i = 0; i <= g.n; i++) {
    const time = snap(t0 + (t1 - t0) * i / g.n)
    if (keys.length && sameTime(keys[keys.length - 1].t, time)) continue
    const pose = poseCopy(g.f(fromEnd ? 1 - i / g.n : i / g.n))
    keys.push({ t: time, ...pose, interp: i === 0 ? 'smooth' : (opts.ease === 'linear' ? 'linear' : 'smooth') })
  }
  return keys
}

// Merge new keys into the camera's keys. 'whole': replace all. 'playhead': keep keys before t0.
const mergeMove = (oldKeys, newKeys, mode, t0) => {
  if (mode !== 'playhead') return newKeys
  const keep = (oldKeys || []).filter(k => k.t < t0 && !sameTime(k.t, t0))
  return [...keep, ...newKeys]
}

// keys that would be replaced (for the warning)
const replacedKeys = (oldKeys, mode, t0) =>
  mode !== 'playhead' ? (oldKeys || []) : (oldKeys || []).filter(k => k.t >= t0 || sameTime(k.t, t0))

module.exports = { TEMPLATES, GROUPS, AMOUNTS, templateOf, pivotCandidates, findPivot, depthPoint, defaultsFor, buildMove, mergeMove, replacedKeys, forwardOf }
