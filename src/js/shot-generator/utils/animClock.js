// Keyframe animation of characters and objects for the board export (camera move frames).
// While editing, the timeline writes interpolated values into Redux (APPLY_ANIM_POSES, no undo step);
// the export renders several frames synchronously, so it sets the Three.js objects directly here and
// restores them afterwards (same pattern as fxClock). Characters also register their rest pose, so a bone
// that only one of two keys stores blends from the rest pose instead of jumping.
import { valuesAt } from '../../shared/keyframes'

const entries = new Set()   // { id, apply(values), restore() }
const restPoses = new Map() // character id -> { boneName: {x,y,z} }

export const registerAnim = entry => { entries.add(entry); return () => entries.delete(entry) }

export const setRestPose = (id, rest) => { if (rest) restPoses.set(id, rest); else restPoses.delete(id) }
export const restOf = id => restPoses.get(id) || null

// Values of all keyed objects at time t (Redux sceneObjects map)
export const animValuesAt = (sceneObjects, t) => valuesAt(sceneObjects, t, { restOf })

// Board export: sets every keyed object to time t for the next render; clearAnimOverride afterwards.
export const renderAnimAt = (sceneObjects, t) => {
  const values = animValuesAt(sceneObjects, t)
  entries.forEach(e => {
    if (!values[e.id]) return
    try { e.apply(values[e.id]) } catch (err) {}
  })
}
export const clearAnimOverride = () => entries.forEach(e => { try { e.restore() } catch (err) {} })
