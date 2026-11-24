// View options of the keyframe timeline that other views need too (free view: camera path on/off).
// Small module with listeners instead of Redux: pure display setting, no undo step, no dirty scene.
import { useEffect, useState } from 'react'
import { setEditTime } from '../../shared/camera-keyframes'

const STORAGE_KEY = 'sg-keyframes-show-path'
const listeners = new Set()

let showPath = true
try { showPath = window.localStorage.getItem(STORAGE_KEY) !== '0' } catch (e) {}

export const getShowPath = () => showPath

export const setShowPath = value => {
  showPath = !!value
  try { window.localStorage.setItem(STORAGE_KEY, showPath ? '1' : '0') } catch (e) {}
  listeners.forEach(fn => fn(showPath))
}

export const useShowPath = () => {
  const [value, setValue] = useState(showPath)
  useEffect(() => {
    listeners.add(setValue)
    return () => listeners.delete(setValue)
  }, [])
  return value
}

// Playhead of the timeline for other views (inspector key diamond). null = timeline not ready / playing.
// Also handed to the shared keyframe module, so the reducer can update the key at the playhead.
const playheadListeners = new Set()
let playhead = null
export const getPlayhead = () => playhead
export const setPlayhead = value => {
  playhead = value == null ? null : value
  setEditTime(playhead)
  playheadListeners.forEach(fn => fn(playhead))
}
export const usePlayhead = () => {
  const [value, setValue] = useState(playhead)
  useEffect(() => {
    playheadListeners.add(setValue)
    return () => playheadListeners.delete(setValue)
  }, [])
  return value
}
// another view asks the timeline to move the playhead (pose follows, no undo step)
let seeker = null
export const setSeeker = fn => { seeker = fn }
export const seek = t => { if (seeker) seeker(t) }
// Scene time of the timeline (also while playing). null = no timeline mounted.
// Read every frame by time-dependent effects (fx), so no listeners/state here.
let sceneTime = null
export const getSceneTime = () => sceneTime
export const setSceneTime = value => { sceneTime = value == null ? null : value }

// "Camera move" template panel (timeline button): open/closed and the keys it would create.
// The right column shows the panel instead of the inspector; top view and free view draw the
// preview keys as a dashed path. Display state only, no undo step.
const movePanelListeners = new Set()
let movePanel = { open: false, preview: null } // preview = { cameraId, keys }
const emitMovePanel = () => movePanelListeners.forEach(fn => fn(movePanel))
export const getMovePanel = () => movePanel
export const setMovePanelOpen = open => {
  movePanel = { open: !!open, preview: open ? movePanel.preview : null }
  emitMovePanel()
}
export const setMovePreview = preview => {
  if (!movePanel.open && preview) return
  movePanel = { ...movePanel, preview: preview || null }
  emitMovePanel()
}
export const useMovePanel = () => {
  const [value, setValue] = useState(movePanel)
  useEffect(() => {
    movePanelListeners.add(setValue)
    return () => movePanelListeners.delete(setValue)
  }, [])
  return value
}
