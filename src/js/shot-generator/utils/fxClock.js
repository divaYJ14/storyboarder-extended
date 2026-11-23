// Time of effect objects (type 'fx'). State time = scene time - startTime.
// Scene time comes from the keyframe timeline (BoardInspector); without a timeline the inspector's
// preview value applies. The board export sets an override per rendered frame (renderFxAt).
// No Redux: pure display time, no undo step, no dirty scene.
import { getSceneTime, seek } from './keyframeView'

const DEFAULT_PREVIEW = 0.5
const entries = new Set()       // { id, fx, getStartTime }
const preview = new Map()       // id -> preview time (s after impact), only without timeline
let override = null

export const registerFx = entry => { entries.add(entry); return () => entries.delete(entry) }

export const hasTimeline = () => getSceneTime() != null

export const fxStateTime = (id, startTime) => {
  if (override != null) return override - (startTime || 0)
  const st = getSceneTime()
  if (st != null) return st - (startTime || 0)
  return preview.has(id) ? preview.get(id) : DEFAULT_PREVIEW
}

// Inspector preview slider: with a timeline it moves the playhead (so camera and effect stay in sync),
// otherwise only this effect's preview time.
export const setFxPreview = (id, startTime, value) => {
  preview.set(id, value)
  if (hasTimeline()) seek((startTime || 0) + value)
}

const applyAll = () => entries.forEach(e => {
  try { e.fx.setTime(fxStateTime(e.id, e.getStartTime())) } catch (err) {}
})

// Board export: scene time t for the next render (camera move frames); clearFxOverride afterwards.
export const renderFxAt = t => { override = t; applyAll() }
export const clearFxOverride = () => { override = null; applyAll() }
