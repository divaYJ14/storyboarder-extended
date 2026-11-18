// "Drive camera" mode: as soon as the shot camera is moved directly in the shot image (mouse drag, wheel,
// WASD/arrows/R/F, Z/X roll, [ ] for focal length), the shot panel shows a frame + pill "Moving camera · Esc".
// End: Esc or a click outside the shot image (components/CameraModeFrame). The pose stays unchanged.
// Number fields and chips of the inspector don't trigger the mode (they never call beginCameraMode).
import { useState, useEffect } from 'react'

let active = false
const listeners = new Set()
const emit = () => listeners.forEach(fn => fn(active))

export const isCameraMode = () => active
export const beginCameraMode = () => { if (!active) { active = true; emit() } }
export const endCameraMode = () => { if (active) { active = false; emit() } }
export const subscribeCameraMode = fn => { listeners.add(fn); return () => listeners.delete(fn) }

export const useCameraMode = () => {
  const [on, setOn] = useState(active)
  useEffect(() => { setOn(active); return subscribeCameraMode(setOn) }, [])
  return on
}

// Test hook (dev build only)
if (typeof window !== 'undefined' && process.env.NODE_ENV === 'development') {
  window.__cameraMode = { isActive: isCameraMode, begin: beginCameraMode, end: endCameraMode }
}
