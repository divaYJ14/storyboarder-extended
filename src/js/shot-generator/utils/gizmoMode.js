// Werkzeug des Objekt-Gizmos (Fork, Werkzeugleiste im freien Blick): 'translate' (W) / 'rotate' (E) / 'scale' (R).
// Ein gemeinsamer Zustand fuer das eine Gizmo im Shot-Bild und im freien Blick. Bewusst nicht gespeichert:
// jede Sitzung startet beim Upstream-Verhalten (drehen).
const MODES = ['translate', 'rotate', 'scale']
let mode = 'rotate'
const listeners = new Set()

const getGizmoMode = () => mode
const setGizmoMode = m => {
  if (!MODES.includes(m) || m === mode) return
  mode = m
  listeners.forEach(fn => fn(mode))
}
const subscribeGizmoMode = fn => {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

// Welche Werkzeuge ein Objekttyp kann (alles andere faellt aufs Drehen zurueck)
const gizmoModesFor = type => {
  if (type === 'object') return MODES
  if (type === 'image' || type === 'light') return ['translate', 'rotate']
  return ['rotate']
}

module.exports = { MODES, getGizmoMode, setGizmoMode, subscribeGizmoMode, gizmoModesFor }
