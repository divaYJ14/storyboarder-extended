// Top view: faint camera symbol at the first keyframe (and the last one, if the camera isn't there) plus
// the dashed camera path through all keyframes (camera.keyframes, 2+ keys). Not clickable. Also appears in the camera plot.
import React, { useEffect, useRef } from 'react'
import * as THREE from 'three'
import IconSprites from '../../IconsComponent/IconSprites'
import { samplePath } from '../../../../shared/camera-keyframes'

const OPACITY = 0.35

const makeGhost = (pose, fontMesh) => {
  const group = new THREE.Group()
  group.position.set(pose.x, pose.z, pose.y)
  const icons = new IconSprites('camera', fontMesh)
  const left = new IconSprites('object', fontMesh)
  const right = new IconSprites('object', fontMesh)
  left.scale.set(0.06, 2.5, 1); right.scale.set(0.06, 2.5, 1)
  left.icon.center = new THREE.Vector2(0.5, -0.2); right.icon.center = new THREE.Vector2(0.5, -0.2)
  const hFOV = 2 * Math.atan(Math.tan(pose.fov * Math.PI / 180 / 2))
  icons.icon.material.rotation = pose.rotation
  left.icon.material.rotation = hFOV / 2 + pose.rotation
  right.icon.material.rotation = -hFOV / 2 + pose.rotation
  ;[icons, left, right].forEach(i => { i.icon.material.transparent = true; i.icon.material.opacity = OPACITY })
  icons.add(left); icons.add(right)
  group.add(icons)
  return group
}

const CameraMoveGhost = ({ sceneObject, fontMesh }) => {
  const ref = useRef()
  const { keyframes, x, y, z } = sceneObject
  const start = keyframes[0], end = keyframes[keyframes.length - 1]
  // end symbol only when the camera is not at the end pose (rounded: no rebuild per playback frame)
  const atEnd = Math.hypot(end.x - x, end.y - y, end.z - z) <= 0.05
  useEffect(() => {
    const root = ref.current
    if (!root || !fontMesh) return
    const parts = []
    const add = o => { root.add(o); parts.push(o) }
    add(makeGhost(start, fontMesh))
    // End symbol only if the real camera isn't already there
    if (!atEnd) add(makeGhost(end, fontMesh))
    const geometry = new THREE.BufferGeometry().setFromPoints(
      samplePath(keyframes, 1 / 24).map(p => new THREE.Vector3(p.x, p.z, p.y))
    )
    const material = new THREE.LineDashedMaterial({ color: 0x777777, dashSize: 0.15, gapSize: 0.1, depthTest: false })
    const line = new THREE.Line(geometry, material)
    line.computeLineDistances()
    line.renderOrder = 10
    add(line)
    root.traverse(o => { o.raycast = () => {} })
    return () => {
      parts.forEach(p => root.remove(p))
      geometry.dispose(); material.dispose()
    }
  }, [fontMesh, keyframes, atEnd])
  return <group ref={ref}/>
}

// "Camera move" panel preview: the keys it would create as a dashed accent path plus a ghost at the far end
export const MovePreviewPath = ({ keys, fontMesh }) => {
  const ref = useRef()
  useEffect(() => {
    const root = ref.current
    if (!root || !fontMesh || !keys || keys.length < 2) return
    const parts = []
    const add = o => { root.add(o); parts.push(o) }
    add(makeGhost(keys[0], fontMesh))
    add(makeGhost(keys[keys.length - 1], fontMesh))
    const geometry = new THREE.BufferGeometry().setFromPoints(
      samplePath(keys, 1 / 24).map(p => new THREE.Vector3(p.x, p.z, p.y))
    )
    const material = new THREE.LineDashedMaterial({ color: 0x7c6aef, dashSize: 0.15, gapSize: 0.1, depthTest: false })
    const line = new THREE.Line(geometry, material)
    line.computeLineDistances()
    line.renderOrder = 11
    add(line)
    root.traverse(o => { o.raycast = () => {} })
    return () => {
      parts.forEach(p => root.remove(p))
      geometry.dispose(); material.dispose()
    }
  }, [fontMesh, keys])
  return <group ref={ref}/>
}

export default CameraMoveGhost
