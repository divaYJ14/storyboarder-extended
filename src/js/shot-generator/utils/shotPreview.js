// Hover preview for the shot chips: compute the pose (without dispatch) and
//  - render it as a small image (variant B, "Text + picture"), or
//  - show it temporarily in the shot camera panel (variant C, "Preview in panel").
// None of this goes through Redux/undo: variant C only sets the large canvas's live camera directly and
// restores exactly the previous state when the pointer leaves.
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

// Write a pose (Redux fields) to a Three camera (like CameraUpdate)
const applyPose = (cam, pose) => {
  cam.position.set(pose.x, pose.z, pose.y)
  cam.rotation.set(pose.tilt, pose.rotation, pose.roll, 'YXZ')
  // wide shot against a wall: the pose brings its own shorter lens (shotPose.fitBehind)
  if (pose.fov !== undefined && cam.isPerspectiveCamera) { cam.fov = pose.fov; cam.updateProjectionMatrix() }
  cam.updateMatrixWorld(true)
}

// ---- Image (B) ----
let effect = null
const getEffect = () => {
  if (!effect) {
    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
    effect = new OutlineEffect(renderer, { defaultThickness: 0.015 })
  }
  return effect
}

// Renders the real scene from the pose; null if it fails (the caller falls back to the static image)
export const renderPoseImage = (pose, fov, aspect, width = 420) => {
  try {
    const src = shotBridge.source
    if (!src) return null
    const eff = getEffect()
    const height = Math.round(width / aspect)
    eff.setSize(width, height)
    const cam = new THREE.PerspectiveCamera(pose.fov !== undefined ? pose.fov : fov, aspect, src.camera.near, src.camera.far)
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

// ---- Preview in the panel (C) ----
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
  if (!saved) saved = { position: cam.position.clone(), quaternion: cam.quaternion.clone(), up: cam.up.clone(), fov: cam.fov }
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
    if (saved.fov !== undefined && src.camera.fov !== saved.fov) { src.camera.fov = saved.fov; src.camera.updateProjectionMatrix() }
    src.camera.updateMatrixWorld(true)
  }
  saved = null
  if (label !== null) { label = null; emit() }
}
