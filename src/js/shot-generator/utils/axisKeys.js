// Keyboard axis control for the selected objects/characters (fork), in every viewport:
//   hold X / Y / Z while dragging = move only along that axis (Z = height, like the Inspector;
//   the lock value uses the redux/Inspector names: x = side, y = depth, z = height)
//   arrows = nudge on the floor (relative to the shot camera, snapped to 90°), Shift = bigger steps
//   Page Up / Page Down = height, End = drop to floor (same as Ctrl+B)
// Only active while something movable other than a camera is selected; otherwise the keys keep
// their old meaning (arrows/WASD drive the camera, Z/X roll it). Registered in the capture phase,
// so the camera handlers further down never see a key that was used here.
const { ipcRenderer } = require('electron')

const NUDGE = ['character', 'object', 'light', 'image', 'volume', 'arrow', 'fx']
const STEP = 0.1, STEP_BIG = 0.5
const AXES = { KeyX: 'x', KeyY: 'y', KeyZ: 'z' }

const held = new Set()
const listeners = new Set()
const notify = () => listeners.forEach(fn => fn(getAxisLock()))

// the single axis being held, or null (two at once = no lock)
const getAxisLock = () => held.size === 1 ? [...held][0] : null
const subscribeAxisLock = fn => { listeners.add(fn); return () => listeners.delete(fn) }

const isTextField = el => !!el && (el.isContentEditable || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' ||
  (el.tagName === 'INPUT' && !/^(checkbox|radio|range|button|submit|color|file)$/i.test(el.type || '')))

const nudgeTargets = state => {
  const { selections, sceneObjects } = state.undoable.present
  return selections.map(id => sceneObjects[id]).filter(o => o && NUDGE.includes(o.type) && !o.locked)
}
const hasNudgeTargets = state => nudgeTargets(state).length > 0

// floor direction for the arrows, relative to the shot camera (pan snapped to 90°)
const floorDelta = (state, key, step) => {
  const { sceneObjects, activeCamera } = state.undoable.present
  const cam = sceneObjects[activeCamera]
  const pan = cam ? Math.round((cam.rotation || 0) / (Math.PI / 2)) * (Math.PI / 2) : 0
  // three.js: camera looks along (-sin pan, 0, -cos pan); redux y = three z
  const fx = -Math.sin(pan), fz = -Math.cos(pan)
  const rx = Math.cos(pan), rz = -Math.sin(pan)
  const [a, b] = { ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowRight: [1, 0], ArrowLeft: [-1, 0] }[key]
  const r = v => Math.round(v * 1e6) / 1e6
  return { dx: r((a * rx + b * fx) * step), dy: r((a * rz + b * fz) * step) }
}

const installAxisKeys = store => {
  const onKeyDown = e => {
    if (e.ctrlKey || e.metaKey || e.altKey) return
    if (isTextField(document.activeElement)) return
    const axis = AXES[e.code]
    const nav = /^(Arrow(Up|Down|Left|Right)|PageUp|PageDown|End)$/.test(e.key)
    if (!axis && !nav) return
    const state = store.getState()
    if (!hasNudgeTargets(state)) return
    e.preventDefault()
    e.stopImmediatePropagation()
    if (axis) {
      if (!held.has(axis)) { held.add(axis); notify() }
      return
    }
    if (e.key === 'End') {
      if (!e.repeat) ipcRenderer.send('shot-generator:object:drops')
      return
    }
    const step = e.shiftKey ? STEP_BIG : STEP
    const targets = nudgeTargets(state)
    const change = o => {
      if (e.key === 'PageUp') return { z: Math.round(((o.z || 0) + step) * 1e6) / 1e6 }
      if (e.key === 'PageDown') return { z: Math.max(0, Math.round(((o.z || 0) - step) * 1e6) / 1e6) }
      const { dx, dy } = floorDelta(state, e.key, step)
      return { x: Math.round((o.x + dx) * 1e6) / 1e6, y: Math.round((o.y + dy) * 1e6) / 1e6 }
    }
    // one undo step per press; auto-repeat while the key is held merges into that step
    if (e.repeat) {
      targets.forEach(o => store.dispatch({ type: 'UPDATE_OBJECT', payload: { id: o.id, ...change(o) }, meta: { mergeHistory: true } }))
    } else {
      store.dispatch({ type: 'UNDO_GROUP_START' })
      targets.forEach(o => store.dispatch({ type: 'UPDATE_OBJECT', payload: { id: o.id, ...change(o) } }))
      store.dispatch({ type: 'UNDO_GROUP_END' })
    }
  }
  const onKeyUp = e => {
    const axis = AXES[e.code]
    if (axis && held.delete(axis)) { notify(); e.stopImmediatePropagation() }
  }
  const clear = () => { if (held.size) { held.clear(); notify() } }
  window.addEventListener('keydown', onKeyDown, true)
  window.addEventListener('keyup', onKeyUp, true)
  window.addEventListener('blur', clear)
  // selection gone -> no lock stays stuck
  store.subscribe(() => { if (held.size && !hasNudgeTargets(store.getState())) clear() })
}

module.exports = { installAxisKeys, getAxisLock, subscribeAxisLock, hasNudgeTargets }
