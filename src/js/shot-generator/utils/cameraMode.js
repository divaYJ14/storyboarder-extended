// Modus "Kamera fuehren" (S3): Sobald die Shot-Kamera direkt im Shot-Bild bewegt wird (Maus-Ziehen, Mausrad,
// WASD/Pfeile/R/F, Z/X-Roll, [ ] fuer Brennweite), zeigt das Shot-Panel Rahmen + Pille "Moving camera · Esc".
// Ende: Esc oder Klick ausserhalb des Shot-Bilds (components/CameraModeFrame). Die Pose bleibt dabei unveraendert.
// Zahlenfelder und Chips des Inspectors loesen den Modus nicht aus (sie rufen beginCameraMode nie auf).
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

// Pruefhook (nur Dev-Build), siehe .claude/pruefung/evals/kamera-fuehren.js
if (typeof window !== 'undefined' && process.env.NODE_ENV === 'development') {
  window.__cameraMode = { isActive: isCameraMode, begin: beginCameraMode, end: endCameraMode }
}
