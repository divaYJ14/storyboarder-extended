// Hover-Vorschau fuer die Shot-Chips: Pose berechnen (ohne dispatch) und sie
//  - als kleines Bild rendern (Variante B, "Text + picture"), oder
//  - temporaer im Shot-camera-Panel zeigen (Variante C, "Preview in panel").
// Nichts davon geht durch Redux/Undo: Variante C setzt nur die Live-Kamera der grossen Leinwand direkt und stellt
// beim Wegfahren exakt den vorherigen Stand wieder her.
import * as THREE from 'three'
import { OutlineEffect } from '../../vendor/OutlineEffect'
import { SHOT_LAYERS } from './ShotLayers'
import { shotBridge } from './shotBridge'
import { computeShotForCamera } from './shotPose'

export const previewPoseFor = (shot, selections) => {
  const src = shotBridge.source
  if (!src) return null
  return computeShotForCamera({ scene: src.scene, camera: src.camera, shot, selections })
}

// Pose (Redux-Felder) auf eine Three-Kamera schreiben (wie CameraUpdate)
const applyPose = (cam, pose) => {
  cam.position.set(pose.x, pose.z, pose.y)
  cam.rotation.set(pose.tilt, pose.rotation, pose.roll, 'YXZ')
  cam.updateMatrixWorld(true)
}

// ---- Bild (B) ----
let effect = null
const getEffect = () => {
  if (!effect) {
    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
    effect = new OutlineEffect(renderer, { defaultThickness: 0.015 })
  }
  return effect
}

// Rendert die echte Szene aus der Pose; null, wenn es nicht klappt (Aufrufer faellt auf das statische Bild zurueck)
export const renderPoseImage = (pose, fov, aspect, width = 420) => {
  try {
    const src = shotBridge.source
    if (!src) return null
    const eff = getEffect()
    const height = Math.round(width / aspect)
    eff.setSize(width, height)
    const cam = new THREE.PerspectiveCamera(fov, aspect, src.camera.near, src.camera.far)
    cam.layers.set(SHOT_LAYERS)
    applyPose(cam, pose)
    eff.render(src.scene, cam)
    return eff.domElement.toDataURL('image/jpeg', 0.75)
  } catch (e) {
    console.warn('renderPoseImage', e)
    try { if (effect) effect.renderer.dispose() } catch (err) {}
    effect = null
    return null
  }
}

// ---- Vorschau im Panel (C) ----
let saved = null
const listeners = new Set()
let label = null
const emit = () => listeners.forEach(fn => fn(label))

export const subscribePreviewLabel = fn => { listeners.add(fn); return () => listeners.delete(fn) }
export const getPreviewLabel = () => label

export const showPoseInPanel = (pose, text) => {
  const src = shotBridge.source
  if (!src) return false
  const cam = src.camera
  if (!saved) saved = { position: cam.position.clone(), quaternion: cam.quaternion.clone(), up: cam.up.clone() }
  applyPose(cam, pose)
  label = text
  emit()
  return true
}

export const restorePanel = () => {
  const src = shotBridge.source
  if (saved && src) {
    src.camera.position.copy(saved.position)
    src.camera.quaternion.copy(saved.quaternion)
    src.camera.updateMatrixWorld(true)
  }
  saved = null
  if (label !== null) { label = null; emit() }
}
