// Camera keyframes (Shot Generator, stage 1 of the keyframe system).
//
// Data model, stored on the camera scene object in the board's scene (.storyboarder -> board.sg.data):
//   camera.keyframes = [{ t, x, y, z, rotation, tilt, roll, fov, interp }]  (sorted by t)
//   t       seconds from the start of the shot (snapped to frames of FPS)
//   x,y,z   Redux position (y = depth, z = height), rotation/tilt/roll in radians, fov in degrees
//   interp  how the move runs INTO this key: 'smooth' (default) | 'linear' | 'hold'
// The shot length is the board duration (main window, board.duration in ms).
//
// Older scenes stored camera.moveKeys = { start, end }; migrateMoveKeys turns them into keyframes
// (start at 0 s, end at the end of the shot) without losing a pose.
//
// Pure computation without Redux/Three/DOM, so the main window can later precompute the move
// (animatic) with the same code: poseAt(keyframes, t).

const POSE_KEYS = ['x', 'y', 'z', 'rotation', 'tilt', 'roll', 'fov']
const INTERPS = ['smooth', 'linear', 'hold']
const FPS = 24
const DEFAULT_SHOT_LENGTH = 2 // s, when the board has no duration

const snap = (t, fps = FPS) => Math.max(0, Math.round(t * fps) / fps)
const sameTime = (a, b, fps = FPS) => Math.abs(a - b) < 0.5 / fps

const poseOf = obj => {
  const pose = {}
  POSE_KEYS.forEach(k => { pose[k] = Number(obj[k]) || 0 })
  return pose
}

const sortKeys = keys => [...keys].sort((a, b) => a.t - b.t)

// Shot length in seconds from state.board (duration in ms = board duration of the main window)
const shotLengthOf = board => (board && board.duration > 0 ? board.duration / 1000 : DEFAULT_SHOT_LENGTH)

// Keyframes of a camera; [] if none
const keyframesOf = cam => (cam && Array.isArray(cam.keyframes) ? cam.keyframes : [])

// Set a key at time t (replaces a key at the same frame). Returns a new sorted array.
const upsertKey = (keys, t, pose, interp) => {
  t = snap(t)
  const list = (keys || []).filter(k => !sameTime(k.t, t))
  const old = (keys || []).find(k => sameTime(k.t, t))
  list.push({ t, ...poseOf(pose), interp: interp || (old && old.interp) || 'smooth' })
  return sortKeys(list)
}

const removeKeyAt = (keys, index) => (keys || []).filter((k, i) => i !== index)

// Move key `index` to time t. If another key sits there, it is replaced. Returns { keys, index }.
const moveKey = (keys, index, t) => {
  t = snap(t)
  const moving = { ...keys[index], t }
  const rest = keys.filter((k, i) => i !== index && !sameTime(k.t, t))
  const next = sortKeys([...rest, moving])
  return { keys: next, index: next.indexOf(moving) }
}

const setInterp = (keys, index, interp) =>
  keys.map((k, i) => (i === index ? { ...k, interp: INTERPS.includes(interp) ? interp : 'smooth' } : k))

// moveKeys { start, end } -> keyframes. duration in seconds (end of the shot).
const keyframesFromMoveKeys = (moveKeys, duration = DEFAULT_SHOT_LENGTH) => {
  const keys = []
  if (moveKeys && moveKeys.start) keys.push({ t: 0, ...poseOf(moveKeys.start), interp: 'smooth' })
  if (moveKeys && moveKeys.end) keys.push({ t: snap(Math.max(duration, 1 / FPS)), ...poseOf(moveKeys.end), interp: 'smooth' })
  return keys
}

// Converts old cameras in a sceneObjects map. Returns the same object if nothing had to change.
const migrateMoveKeys = (sceneObjects, duration = DEFAULT_SHOT_LENGTH) => {
  if (!sceneObjects) return sceneObjects
  let changed = false
  const out = {}
  Object.keys(sceneObjects).forEach(id => {
    const o = sceneObjects[id]
    if (o && o.type === 'camera' && o.moveKeys) {
      const { moveKeys, ...rest } = o
      const keys = Array.isArray(o.keyframes) && o.keyframes.length ? o.keyframes : keyframesFromMoveKeys(moveKeys, duration)
      out[id] = keys.length ? { ...rest, keyframes: keys } : rest
      changed = true
    } else {
      out[id] = o
    }
  })
  return changed ? out : sceneObjects
}

// ---- Rotation: Euler 'YXZ' (tilt = x, rotation = y, roll = z) <-> quaternion, slerp ----
const quatOf = ({ tilt, rotation, roll }) => {
  const c1 = Math.cos(tilt / 2), c2 = Math.cos(rotation / 2), c3 = Math.cos(roll / 2)
  const s1 = Math.sin(tilt / 2), s2 = Math.sin(rotation / 2), s3 = Math.sin(roll / 2)
  return [
    s1 * c2 * c3 + c1 * s2 * s3,
    c1 * s2 * c3 - s1 * c2 * s3,
    c1 * c2 * s3 - s1 * s2 * c3,
    c1 * c2 * c3 + s1 * s2 * s3
  ]
}

const eulerOf = ([x, y, z, w]) => {
  const m13 = 2 * (x * z + w * y), m23 = 2 * (y * z - w * x), m33 = 1 - 2 * (x * x + y * y)
  const m21 = 2 * (x * y + w * z), m22 = 1 - 2 * (x * x + z * z)
  const m11 = 1 - 2 * (y * y + z * z), m31 = 2 * (x * z - w * y)
  const tilt = Math.asin(-Math.max(-1, Math.min(1, m23)))
  if (Math.abs(m23) < 0.9999999) return { tilt, rotation: Math.atan2(m13, m33), roll: Math.atan2(m21, m22) }
  return { tilt, rotation: Math.atan2(-m31, m11), roll: 0 }
}

const slerp = (a, b, s) => {
  let [bx, by, bz, bw] = b
  let cos = a[0] * bx + a[1] * by + a[2] * bz + a[3] * bw
  if (cos < 0) { cos = -cos; bx = -bx; by = -by; bz = -bz; bw = -bw }
  if (cos > 0.9995) {
    const q = [a[0] + (bx - a[0]) * s, a[1] + (by - a[1]) * s, a[2] + (bz - a[2]) * s, a[3] + (bw - a[3]) * s]
    const l = Math.hypot(...q) || 1
    return q.map(v => v / l)
  }
  const th = Math.acos(cos), sin = Math.sin(th)
  const wa = Math.sin((1 - s) * th) / sin, wb = Math.sin(s * th) / sin
  return [a[0] * wa + bx * wb, a[1] * wa + by * wb, a[2] * wa + bz * wb, a[3] * wa + bw * wb]
}

const wrap = a => { a = (a + Math.PI) % (2 * Math.PI); if (a < 0) a += 2 * Math.PI; return a - Math.PI }

// Hermite basis
const h00 = u => 2 * u * u * u - 3 * u * u + 1
const h10 = u => u * u * u - 2 * u * u + u
const h01 = u => -2 * u * u * u + 3 * u * u
const h11 = u => u * u * u - u * u

const isSmooth = k => !k.interp || k.interp === 'smooth'

// Pose of the camera at time t (seconds). Before the first / after the last key: that key's pose.
// Position: Catmull-Rom (Hermite with tangents from the neighbours, time-aware; 0 at the first/last key
// and next to linear/hold segments -> eases in/out). Rotation: quaternion slerp. Focal length: linear in fov.
// Smooth segments use an eased parameter for rotation/fov (ease only where the move starts or stops).
const poseAt = (keys, t) => {
  if (!keys || !keys.length) return null
  if (keys.length === 1 || t <= keys[0].t) return poseOf(keys[0])
  const last = keys[keys.length - 1]
  if (t >= last.t) return poseOf(last)

  let i = 0
  while (i < keys.length - 2 && t >= keys[i + 1].t) i++
  const k0 = keys[i], k1 = keys[i + 1]
  const dt = Math.max(1e-6, k1.t - k0.t)
  const u = Math.max(0, Math.min(1, (t - k0.t) / dt))

  if (k1.interp === 'hold') return poseOf(k0)

  if (k1.interp === 'linear') {
    const q = slerp(quatOf(k0), quatOf(k1), u)
    const e = eulerOf(q)
    return {
      x: k0.x + (k1.x - k0.x) * u,
      y: k0.y + (k1.y - k0.y) * u,
      z: k0.z + (k1.z - k0.z) * u,
      rotation: k0.rotation + wrap(e.rotation - k0.rotation),
      tilt: e.tilt,
      roll: e.roll,
      fov: k0.fov + (k1.fov - k0.fov) * u
    }
  }

  // Smooth: tangent at a key is non-zero only if both segments around it are smooth
  const tangent = j => {
    const prev = keys[j - 1], next = keys[j + 1]
    if (!prev || !next || !isSmooth(keys[j]) || !isSmooth(next)) return null
    const span = Math.max(1e-6, next.t - prev.t)
    return { span, x: (next.x - prev.x) / span, y: (next.y - prev.y) / span, z: (next.z - prev.z) / span }
  }
  const m0 = tangent(i), m1 = tangent(i + 1)
  const pos = c => h00(u) * k0[c] + h10(u) * dt * (m0 ? m0[c] : 0) + h01(u) * k1[c] + h11(u) * dt * (m1 ? m1[c] : 0)

  // Eased parameter for rotation/fov: slope 1 where the move continues, 0 where it starts/stops
  const d0 = m0 ? 1 : 0, d1 = m1 ? 1 : 0
  const s = Math.max(0, Math.min(1, h10(u) * d0 + h01(u) + h11(u) * d1))
  const e = eulerOf(slerp(quatOf(k0), quatOf(k1), s))
  return {
    x: pos('x'), y: pos('y'), z: pos('z'),
    rotation: k0.rotation + wrap(e.rotation - k0.rotation),
    tilt: e.tilt,
    roll: e.roll,
    fov: k0.fov + (k1.fov - k0.fov) * s
  }
}

// Sample points of the camera path (Redux coordinates) for drawing; step in seconds
const samplePath = (keys, step = 1 / FPS) => {
  if (!keys || keys.length < 2) return []
  const out = []
  const a = keys[0].t, b = keys[keys.length - 1].t
  for (let t = a; t < b; t += step) out.push(poseAt(keys, t))
  out.push(poseOf(keys[keys.length - 1]))
  return out
}

// Timecode MM:SS:FF
const pad = n => String(n).padStart(2, '0')
const timecode = (t, fps = FPS) => {
  const frames = Math.round(Math.max(0, t) * fps)
  const f = frames % fps
  const s = Math.floor(frames / fps)
  return `${pad(Math.floor(s / 60))}:${pad(s % 60)}:${pad(f)}`
}

// Same pose (tolerance as in moveKeys.poseMatches)
// Playhead of the keyframe timeline while it is open and not playing (null otherwise).
// The reducer reads it: a pose change of the camera (with undo) while the playhead sits on a key
// writes the new values into that key as well (same action = one undo step). Plain module state
// instead of Redux: it is a view position, saving or undo must not see it.
let editTime = null
const setEditTime = t => { editTime = (t == null || !isFinite(t)) ? null : t }
const getEditTime = () => editTime
// index of the key at time t (or -1)
const keyIndexAt = (keys, t) => (t == null || !keys) ? -1 : keys.findIndex(k => sameTime(k.t, t))

// Sub-tracks of the keyframe timeline. A key always stores ALL values (data model unchanged);
// a channel shows a key only where its own values differ from the previous key (first key: always).
const CHANNELS = [
  { id: 'position', label: 'Position', keys: ['x', 'y', 'z'] },
  { id: 'rotation', label: 'Rotation', keys: ['rotation', 'tilt', 'roll'] },
  { id: 'fov', label: 'Focal length', keys: ['fov'] }
]
const channelKeyIndices = (keys, channel, eps = 1e-4) => {
  const out = []
  keys.forEach((k, i) => {
    if (i === 0 || channel.keys.some(f => Math.abs((k[f] || 0) - (keys[i - 1][f] || 0)) >= eps)) out.push(i)
  })
  return out
}

const poseEquals = (a, b, eps = 1e-4) => !!a && !!b && POSE_KEYS.every(k => Math.abs((a[k] || 0) - (b[k] || 0)) < eps)

// Retime: all key times x factor (snapped to frames; keys landing on the same frame: the later one wins)
const scaleKeyTimes = (keys, factor) => {
  const out = []
  keys.forEach(k => {
    const t = snap(k.t * factor)
    if (out.length && sameTime(out[out.length - 1].t, t)) out[out.length - 1] = { ...k, t }
    else out.push({ ...k, t })
  })
  return out
}

module.exports = {
  scaleKeyTimes,
  setEditTime,
  getEditTime,
  keyIndexAt,
  CHANNELS,
  channelKeyIndices,
  POSE_KEYS,
  INTERPS,
  FPS,
  DEFAULT_SHOT_LENGTH,
  snap,
  sameTime,
  poseOf,
  keyframesOf,
  shotLengthOf,
  upsertKey,
  removeKeyAt,
  moveKey,
  setInterp,
  keyframesFromMoveKeys,
  migrateMoveKeys,
  poseAt,
  samplePath,
  timecode,
  poseEquals,
  quatOf,
  eulerOf
}
