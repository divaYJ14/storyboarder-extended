// Keyframes der Shot-Kamera (S3): moveKeys = { start?: Pose, end?: Pose } am Kamera-Szenenobjekt.
// Pose = { x, y, z, rotation, tilt, roll, fov } (Redux-Felder, Winkel in Radiant, fov in Grad).
// Das Board-Bild zeigt immer die aktuelle Pose; Start/End dienen nur dazu, die Bewegung zu beschreiben
// ("Push in") und im Top view als Start-/End-Symbol mit gestrichelter Linie zu zeigen.
// Reine Rechnung ohne Redux/Three, damit sie sich einfach pruefen laesst (evals/kamera-fuehren.js).

export const POSE_KEYS = ['x', 'y', 'z', 'rotation', 'tilt', 'roll', 'fov']
export const SIDES = ['start', 'end']
export const SIDE_LABELS = { start: 'Start', end: 'End' }

export const poseOfCamera = cam => {
  const pose = {}
  POSE_KEYS.forEach(k => { pose[k] = cam[k] || 0 })
  return pose
}

// Key und aktuelle Kamera gleich? (Toleranz: 0,1 mm / 0,006 Grad – Pose kommt aus derselben Kamera)
export const poseMatches = (key, cam, eps = 1e-4) =>
  !!key && !!cam && POSE_KEYS.every(k => Math.abs((key[k] || 0) - (cam[k] || 0)) < eps)

// Zustand der Raute fuer die gewaehlte Seite: 'none' (kein Key), 'here' (Key = aktuelle Pose), 'off' (Key weicht ab)
export const keyState = (moveKeys, side, cam) => {
  const key = moveKeys && moveKeys[side]
  return !key ? 'none' : poseMatches(key, cam) ? 'here' : 'off'
}

// moveKeys mit gesetztem/geloeschtem Key; leer -> undefined (dann bleibt der Dirty-Hash der Szene unveraendert)
export const withKey = (moveKeys, side, pose) => {
  const next = { ...(moveKeys || {}) }
  if (pose) next[side] = pose
  else delete next[side]
  return next.start || next.end ? next : undefined
}

// Bewegungstypen = die cameraMove-Typen des Hauptfensters (window/camera-move-view.js); 'move' gibt es dort nicht
// (freie Bewegung, wird im Hauptfenster als Text/Notiz behandelt).
export const MOVE_LABELS = {
  'static': 'Static',
  'push-in': 'Push in',
  'pull-out': 'Pull out',
  'pan': 'Pan',
  'tilt': 'Tilt',
  'zoom-in': 'Zoom in',
  'zoom-out': 'Zoom out',
  'track-right': 'Track right',
  'track-left': 'Track left',
  'move': 'Move'
}

const DEG = Math.PI / 180
const POS_EPS = 0.05          // m: darunter bewegt sich die Kamera nicht
const ANG_EPS = 2 * DEG       // Pan/Tilt ab 2 Grad
const ANG_LOOSE = 8 * DEG     // Fahrten (Push/Track) vertragen leichtes Nachfuehren der Blickrichtung
const FOV_EPS = 0.03          // relative fov-Aenderung (ln) ab ca. 3 %

const wrap = a => { a = (a + Math.PI) % (2 * Math.PI); if (a < 0) a += 2 * Math.PI; return a - Math.PI }

// Ordnet die Bewegung Start -> End ein. null, wenn ein Key fehlt.
export const classifyMove = (start, end) => {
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

  // Fahrt: Verschiebung in Kamerarichtungen der Start-Pose zerlegen (vor, rechts, hoch)
  if (zoomed || dRot > ANG_LOOSE || dTilt > ANG_LOOSE) return 'move'
  const sr = Math.sin(start.rotation), cr = Math.cos(start.rotation), st = Math.sin(start.tilt), ct = Math.cos(start.tilt)
  const fwd = dx * (-sr * ct) + dy * (-cr * ct) + dz * st
  const side = dx * cr + dy * -sr
  const up = dx * (sr * st) + dy * (cr * st) + dz * ct
  const a = [Math.abs(fwd), Math.abs(side), Math.abs(up)]
  const top = Math.max(...a)
  const second = [...a].sort((p, q) => q - p)[1]
  if (top < 2 * second) return 'move' // keine Achse klar vorn
  if (top === a[0]) return fwd > 0 ? 'push-in' : 'pull-out'
  if (top === a[1]) return side > 0 ? 'track-right' : 'track-left'
  return 'move'
}

export const moveOfKeys = moveKeys => (moveKeys ? classifyMove(moveKeys.start, moveKeys.end) : null)
