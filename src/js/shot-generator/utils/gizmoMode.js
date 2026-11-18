// Tool of the object gizmo (fork, toolbar in the free view): 'translate' (W) / 'rotate' (E) / 'scale' (R).
// One shared state for the single gizmo in the shot image and in the free view. Deliberately not saved:
// every session starts with the upstream behavior (rotate).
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

// Which tools an object type supports (everything else falls back to rotate)
const gizmoModesFor = type => {
  if (type === 'object') return MODES
  if (type === 'image' || type === 'light') return ['translate', 'rotate']
  return ['rotate']
}

module.exports = { MODES, getGizmoMode, setGizmoMode, subscribeGizmoMode, gizmoModesFor }
