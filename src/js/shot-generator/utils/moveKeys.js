// Keyframes of the shot camera: moveKeys = { start?: Pose, end?: Pose } on the camera scene object.
// Pose = { x, y, z, rotation, tilt, roll, fov } (Redux fields, angles in radians, fov in degrees).
// The board image always shows the current pose; start/end only serve to describe the move
// ("Push in") and to show it in the top view as start/end symbols with a dashed line.
// Pure computation without Redux/Three, so it is easy to test.

const POSE_KEYS = ['x', 'y', 'z', 'rotation', 'tilt', 'roll', 'fov']
const SIDES = ['start', 'end']
const SIDE_LABELS = { start: 'Start', end: 'End' }

const poseOfCamera = cam => {
  const pose = {}
  POSE_KEYS.forEach(k => { pose[k] = cam[k] || 0 })
  return pose
}

// Key equal to the current camera? (tolerance: 0.1 mm / 0.006 degrees – the pose comes from the same camera)
const poseMatches = (key, cam, eps = 1e-4) =>
  !!key && !!cam && POSE_KEYS.every(k => Math.abs((key[k] || 0) - (cam[k] || 0)) < eps)

// State of the diamond for the chosen side: 'none' (no key), 'here' (key = current pose), 'off' (key differs)
const keyState = (moveKeys, side, cam) => {
  const key = moveKeys && moveKeys[side]
  return !key ? 'none' : poseMatches(key, cam) ? 'here' : 'off'
}

// moveKeys with the key set/deleted; empty -> undefined (then the scene's dirty hash stays unchanged)
const withKey = (moveKeys, side, pose) => {
  const next = { ...(moveKeys || {}) }
  if (pose) next[side] = pose
  else delete next[side]
  return next.start || next.end ? next : undefined
}

// Move types = the cameraMove types of the main window (window/camera-move-view.js); 'move' doesn't exist there
// (free movement, treated as text/note in the main window).
const MOVE_LABELS = {
  'static': 'Static',
  'push-in': 'Push in',
  'pull-out': 'Pull out',
  'pan': 'Pan',
  'tilt': 'Tilt',
  'zoom-in': 'Zoom in',
  'zoom-out': 'Zoom out',
  'track-right': 'Track right',
  'track-left': 'Track left',
  'dolly-zoom': 'Dolly zoom',
  'crane-up': 'Crane up',
  'crane-down': 'Crane down',
  'move': 'Move'
}

const DEG = Math.PI / 180
const POS_EPS = 0.05          // m: below this the camera doesn't move
const ANG_EPS = 2 * DEG       // pan/tilt from 2 degrees
const ANG_LOOSE = 8 * DEG     // dollies (push/track) tolerate slight adjustment of the view direction
const FOV_EPS = 0.03          // relative fov change (ln) from about 3 %

const wrap = a => { a = (a + Math.PI) % (2 * Math.PI); if (a < 0) a += 2 * Math.PI; return a - Math.PI }

// Classifies the move start -> end. null if a key is missing.
const classifyMove = (start, end) => {
  if (!start || !end) return null
  const dx = end.x - start.x, dy = end.y - start.y, dz = end.z - start.z
  const dist = Math.hypot(dx, dy, dz)
  const dRot = Math.abs(wrap(end.rotation - start.rotation))
  const dTilt = Math.abs(end.tilt - start.tilt)
  const dFov = Math.log(Math.max(end.fov, 1e-3) / Math.max(start.fov, 1e-3))
  const moved = dist >= POS_EPS
  const zoomed = Math.abs(dFov) >= FOV_EPS
  const panned = dRot >= ANG_EPS
  const tilted = dTilt >= ANG_EPS

  if (!moved) {
    if (!zoomed && !panned && !tilted) return 'static'
    if (zoomed && !panned && !tilted) return dFov < 0 ? 'zoom-in' : 'zoom-out'
    if (panned && !tilted && !zoomed) return 'pan'
    if (tilted && !panned && !zoomed) return 'tilt'
    return 'move'
  }

  // Dolly: decompose the offset into the start pose's camera directions (forward, right, up)
  const sr = Math.sin(start.rotation), cr = Math.cos(start.rotation), st = Math.sin(start.tilt), ct = Math.cos(start.tilt)
  const fwd = dx * (-sr * ct) + dy * (-cr * ct) + dz * st
  // Crane/pedestal: mostly vertical, no pan, no zoom; tilt may follow the subject.
  // Not when the camera looks along the move (top-down camera pushing in).
  if (!zoomed && dRot <= ANG_LOOSE && Math.abs(dz) >= 2 * Math.hypot(dx, dy) && Math.abs(fwd) < 0.8 * dist) {
    return dz > 0 ? 'crane-up' : 'crane-down'
  }
  if (dRot > ANG_LOOSE || dTilt > ANG_LOOSE) return 'move'
  const side = dx * cr + dy * -sr
  const up = dx * (sr * st) + dy * (cr * st) + dz * ct
  const a = [Math.abs(fwd), Math.abs(side), Math.abs(up)]
  const top = Math.max(...a)
  const second = [...a].sort((p, q) => q - p)[1]
  // Dolly zoom (vertigo): the camera moves forward/back while the focal length runs the opposite way
  // (push in + zoom out = fov grows, pull out + zoom in = fov shrinks)
  if (zoomed) return top === a[0] && top >= 2 * second && (fwd > 0) === (dFov > 0) ? 'dolly-zoom' : 'move'
  if (top < 2 * second) return 'move' // no axis clearly dominant
  if (top === a[0]) return fwd > 0 ? 'push-in' : 'pull-out'
  if (top === a[1]) return side > 0 ? 'track-right' : 'track-left'
  return 'move'
}

// Start/end view of a camera with keyframes (camera.keyframes, see shared/camera-keyframes.js):
// start = first key, end = last key (only with 2+ keys). Old scenes (moveKeys) are migrated on load.
const moveKeysOf = cam => {
  const keys = cam && Array.isArray(cam.keyframes) ? cam.keyframes : []
  if (!keys.length) return cam && cam.moveKeys ? cam.moveKeys : undefined
  return keys.length >= 2 ? { start: keys[0], end: keys[keys.length - 1] } : { start: keys[0] }
}

const moveOfKeys = moveKeys => (moveKeys ? classifyMove(moveKeys.start, moveKeys.end) : null)

// CommonJS so the main window (no babel) can require it via exporters/pdf/move-info
module.exports = { POSE_KEYS, SIDES, SIDE_LABELS, poseOfCamera, poseMatches, keyState, withKey, MOVE_LABELS, classifyMove, moveKeysOf, moveOfKeys }
