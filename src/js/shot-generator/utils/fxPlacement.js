// Placing effects by click (toolbar "Bullet impact"): the toolbar arms the mode with a callback,
// the next left click in the shot view or the free view raycasts the scene and hands over
// { x, y, z, normal } in Redux coordinates (y = depth, z = height). Esc cancels.
import * as THREE from 'three'
import { useEffect, useState } from 'react'
import { getEditViews } from './editViews'
import log from '../../shared/storyboarder-electron-log'

let pending = null
const listeners = new Set()
const notify = () => listeners.forEach(fn => fn(!!pending))

export const startFxPlacement = onPlace => { pending = onPlace; notify() }
export const cancelFxPlacement = () => { if (!pending) return; pending = null; notify() }
export const isFxPlacing = () => !!pending
export const useFxPlacing = () => {
  const [value, setValue] = useState(!!pending)
  useEffect(() => { listeners.add(setValue); return () => listeners.delete(setValue) }, [])
  return value
}

// surfaces a hit may land on
const SURFACES = ['object', 'character', 'attachable', 'image', 'ground', 'room', 'environment']

const surfaceOf = object => {
  let o = object, type = null
  while (o) {
    if (!o.visible) return null
    const t = o.userData && o.userData.type
    if (t === 'fx' || t === 'arrow' || t === 'light' || t === 'camera') return null
    if (!type && SURFACES.includes(t)) type = t
    o = o.parent
  }
  return type
}

const toRedux = (p, n) => ({ x: p.x, y: p.z, z: p.y, normal: { x: n.x, y: n.z, z: n.y } })

// ray from view (canvas + camera) at clientX/Y -> hit or fallback
export const placementHit = (scene, camera, canvas, clientX, clientY) => {
  const rect = canvas.getBoundingClientRect()
  const ndc = new THREE.Vector2(
    ((clientX - rect.left) / rect.width) * 2 - 1,
    -((clientY - rect.top) / rect.height) * 2 + 1
  )
  camera.updateMatrixWorld(true)
  const raycaster = new THREE.Raycaster()
  raycaster.setFromCamera(ndc, camera)
  const dir = raycaster.ray.direction
  const hits = raycaster.intersectObjects(scene.children, true)
  for (const h of hits) {
    if (!h.object.isMesh || !h.face) continue
    if (!surfaceOf(h.object)) continue
    const n = h.face.normal.clone().transformDirection(h.object.matrixWorld)
    if (n.dot(dir) > 0) n.negate()
    return { ...toRedux(h.point, n), surface: surfaceOf(h.object) }
  }
  // nothing hit: floor, otherwise 3 m in front of the camera facing it
  const floor = raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3())
  if (floor) return { ...toRedux(floor, new THREE.Vector3(0, 1, 0)), surface: 'floor' }
  const p = raycaster.ray.at(3, new THREE.Vector3())
  return { ...toRedux(p, dir.clone().negate()), surface: null }
}

// Hook in the large scene manager: while armed, listens on the shot view and all edit views (free view)
export const useFxPlacement = main => {
  const armed = useFxPlacing()
  const scene = main && main.scene
  useEffect(() => {
    if (!armed || !main) return
    const views = [
      { canvas: main.gl.domElement, host: main.gl.domElement.parentElement, camera: main.camera },
      ...getEditViews()
    ].filter(v => v.host && v.canvas && v.camera)

    const onDown = view => e => {
      if (e.button !== 0 || !pending) return
      e.preventDefault()
      e.stopPropagation()
      const cb = pending
      cancelFxPlacement()
      try {
        cb(placementHit(main.scene, view.camera, view.canvas, e.clientX, e.clientY))
      } catch (err) {
        log.error('Impact placement failed', err)
      }
    }
    const onKey = e => { if (e.key === 'Escape') cancelFxPlacement() }
    const bound = views.map(v => {
      const fn = onDown(v)
      v.host.addEventListener('pointerdown', fn, true)
      v.canvas.style.cursor = 'crosshair'
      return () => { v.host.removeEventListener('pointerdown', fn, true); v.canvas.style.cursor = '' }
    })
    window.addEventListener('keydown', onKey)
    return () => { bound.forEach(fn => fn()); window.removeEventListener('keydown', onKey) }
  }, [armed, scene])
}
