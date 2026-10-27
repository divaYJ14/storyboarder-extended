// Freier Blick: zweiter Viewport mit eigener Arbeitskamera ("God's Eye").
// Kein Szenenobjekt – rendert die Szene des grossen Viewports mit einer eigenen Kamera,
// die Shot-Kameras bleiben dabei unberuehrt. Shot-Kameras werden als Kegel eingezeichnet.
import * as THREE from 'three'
import React, { useEffect, useRef, useCallback } from 'react'
import { connect, Provider } from 'react-redux'
import { Canvas, useThree, useFrame } from 'react-three-fiber'
import { useTranslation } from 'react-i18next'

import useShadingEffect from '../../hooks/use-shading-effect'
import {
  getSceneObjects,
  getActiveCamera,
  getSelections,
  getWorld,
  updateObject
} from '../../../shared/reducers/shot-generator'

const ACTIVE_COLOR = 0x7c6aef
const CAMERA_COLOR = 0xe07a7a
const FRUSTUM_LENGTH = 1.2 // m

// Blickpunkt ueberlebt Neu-Rendern und Ein-/Ausblenden des Panels
const view = { target: null, yaw: 0, pitch: -0.45, distance: 6 }

// Redux-Kamera {x, y=Tiefe, z=Hoehe} -> Three-Position [x, z, y]
const cameraObject3D = (c) => {
  const o = new THREE.Object3D()
  o.position.set(c.x, c.z, c.y)
  o.rotation.y = c.rotation
  o.rotateX(c.tilt)
  o.rotateZ(c.roll)
  o.updateMatrixWorld()
  return o
}

const buildFrustum = (c, aspectRatio, active) => {
  const h = Math.tan(THREE.Math.degToRad(c.fov) / 2) * FRUSTUM_LENGTH
  const w = h * aspectRatio
  const corners = [[-w, h], [w, h], [w, -h], [-w, -h]].map(([x, y]) => new THREE.Vector3(x, y, -FRUSTUM_LENGTH))
  const pts = []
  corners.forEach((p, i) => { pts.push(new THREE.Vector3(), p, p, corners[(i + 1) % 4]) })
  // kleines Dreieck oben = "oben" im Bild
  pts.push(new THREE.Vector3(-w * 0.3, h * 1.05, -FRUSTUM_LENGTH), new THREE.Vector3(0, h * 1.35, -FRUSTUM_LENGTH),
    new THREE.Vector3(0, h * 1.35, -FRUSTUM_LENGTH), new THREE.Vector3(w * 0.3, h * 1.05, -FRUSTUM_LENGTH))
  const geo = new THREE.BufferGeometry().setFromPoints(pts)
  const lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: active ? ACTIVE_COLOR : CAMERA_COLOR, depthTest: false }))
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, 0.22), new THREE.MeshBasicMaterial({ color: active ? ACTIVE_COLOR : CAMERA_COLOR, depthTest: false }))
  body.position.z = 0.11
  const g = cameraObject3D(c)
  g.add(lines, body)
  g.renderOrder = 10
  return g
}

const placeCamera = (camera) => {
  const t = view.target
  const cp = Math.cos(view.pitch)
  camera.position.set(
    t.x + Math.sin(view.yaw) * cp * view.distance,
    t.y - Math.sin(view.pitch) * view.distance,
    t.z + Math.cos(view.yaw) * cp * view.distance
  )
  camera.lookAt(t)
}

const FreeViewScene = connect(
  state => ({
    sceneObjects: getSceneObjects(state),
    activeCamera: getActiveCamera(state),
    selections: getSelections(state),
    world: getWorld(state),
    aspectRatio: state.aspectRatio
  })
)(React.memo(({ sourceData, sceneObjects, activeCamera, selections, world, aspectRatio, apiRef }) => {
  const { gl, size } = useThree()
  const camera = useRef(new THREE.PerspectiveCamera(50, 1, 0.05, 1000))
  const helpers = useRef(new THREE.Scene())
  const renderer = useShadingEffect(gl, world.shadingMode, world.backgroundColor)

  // Start: hinter und ueber der aktiven Shot-Kamera, Blick in Richtung des Shots
  if (!view.target) {
    const c = sceneObjects[activeCamera]
    const o = c ? cameraObject3D(c) : new THREE.Object3D()
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(o.quaternion)
    view.target = o.position.clone().add(dir.multiplyScalar(3))
    view.target.y = Math.max(0.8, view.target.y * 0.6)
    view.yaw = Math.atan2(-dir.x, -dir.z)
    view.distance = 7
  }

  useEffect(() => {
    camera.current.aspect = size.width / Math.max(1, size.height)
    camera.current.updateProjectionMatrix()
  }, [size.width, size.height])

  // Kegel aller Shot-Kameras neu aufbauen, wenn sich Kameras aendern
  useEffect(() => {
    const scene = helpers.current
    scene.children.slice().forEach(ch => {
      scene.remove(ch)
      ch.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose() })
    })
    Object.values(sceneObjects).filter(o => o.type === 'camera').forEach(c => {
      scene.add(buildFrustum(c, aspectRatio, c.id === activeCamera))
    })
  }, [sceneObjects, activeCamera, aspectRatio])

  // Steuerung von aussen (Maus, Tasten, Knoepfe im Panel)
  useEffect(() => {
    apiRef.current = {
      focusSelection: () => {
        const o = sceneObjects[selections[0]]
        if (!o) return false
        const height = o.type === 'character' ? (o.height || 1.8) * 0.6 : (o.z || 0)
        view.target = new THREE.Vector3(o.x, o.type === 'camera' ? o.z : height, o.y)
        view.distance = Math.min(view.distance, 4)
        return true
      },
      toShotCamera: () => {
        const c = sceneObjects[activeCamera]
        if (!c) return
        const o = cameraObject3D(c)
        const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(o.quaternion)
        view.distance = 3
        view.target = o.position.clone().add(dir.clone().multiplyScalar(view.distance))
        view.yaw = Math.atan2(-dir.x, -dir.z)
        view.pitch = Math.asin(THREE.Math.clamp(dir.y, -1, 1))
      },
      // Pose der Arbeitskamera als Redux-Werte fuer die aktive Shot-Kamera (Brennweite bleibt)
      shotFromView: () => {
        const cam = camera.current
        const dir = new THREE.Vector3()
        cam.getWorldDirection(dir)
        return {
          id: activeCamera,
          values: {
            x: cam.position.x, y: cam.position.z, z: cam.position.y,
            rotation: Math.atan2(-dir.x, -dir.z),
            tilt: Math.asin(THREE.Math.clamp(dir.y, -1, 1)),
            roll: 0
          }
        }
      }
    }
  }, [sceneObjects, selections, activeCamera])

  useFrame(() => {
    const src = sourceData.current
    if (!src || !src.scene) return
    const cam = camera.current
    if (src.camera) cam.layers.mask = src.camera.layers.mask
    placeCamera(cam)
    renderer.current.render(src.scene, cam)
    const autoClear = gl.autoClear
    gl.autoClear = false
    gl.clearDepth()
    gl.render(helpers.current, cam)
    gl.autoClear = autoClear
  }, 1)

  return null
}))

const FreeView = ({ store, sourceData, updateObject }) => {
  const { t } = useTranslation()
  const containerRef = useRef()
  const apiRef = useRef({})
  const hover = useRef(false)

  // Maus: links ziehen = drehen, rechts/Mitte/Shift = verschieben, Rad = naeher/weiter
  const onPointerDown = useCallback(e => {
    if (e.target.closest('.free-view__bar')) return
    e.preventDefault()
    const el = containerRef.current
    el.setPointerCapture(e.pointerId)
    const pan = e.button !== 0 || e.shiftKey
    let lx = e.clientX, ly = e.clientY
    const move = ev => {
      const dx = ev.clientX - lx, dy = ev.clientY - ly
      lx = ev.clientX; ly = ev.clientY
      if (pan) {
        const s = view.distance * 0.0015
        const right = new THREE.Vector3(Math.cos(view.yaw), 0, -Math.sin(view.yaw))
        const up = new THREE.Vector3(0, 1, 0)
        view.target.addScaledVector(right, -dx * s).addScaledVector(up, dy * s)
      } else {
        view.yaw -= dx * 0.006
        view.pitch = THREE.Math.clamp(view.pitch - dy * 0.006, -1.5, 1.5)
      }
    }
    const up = () => {
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
    }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
  }, [])

  useEffect(() => {
    const el = containerRef.current
    const onWheel = e => {
      e.preventDefault()
      view.distance = THREE.Math.clamp(view.distance * Math.pow(1.0015, e.deltaY), 0.3, 200)
    }
    const onKey = e => {
      if (!hover.current || e.target.tagName === 'INPUT') return
      if (e.key === 'f' || e.key === 'F') apiRef.current.focusSelection()
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    window.addEventListener('keydown', onKey)
    return () => {
      el.removeEventListener('wheel', onWheel)
      window.removeEventListener('keydown', onKey)
    }
  }, [])

  const onCameraHere = useCallback(e => {
    e.preventDefault()
    const r = apiRef.current.shotFromView()
    if (r && r.id) updateObject(r.id, r.values)
  }, [])

  const onToShot = useCallback(e => {
    e.preventDefault()
    apiRef.current.toShotCamera()
  }, [])

  return (
    <div
      id="free-view"
      ref={containerRef}
      onPointerDown={onPointerDown}
      onContextMenu={e => e.preventDefault()}
      onMouseEnter={() => { hover.current = true }}
      onMouseLeave={() => { hover.current = false }}>
      <Canvas
        key="free-view-canvas"
        id="free-view-canvas"
        gl2={true}
        updateDefaultCamera={false}
        noEvents={true}>
        <Provider store={store}>
          <FreeViewScene sourceData={sourceData} apiRef={apiRef}/>
        </Provider>
      </Canvas>
      <div className="free-view__label">{t("shot-generator.free-view.title", "Free view")}</div>
      <div className="free-view__bar">
        <span className="free-view__hint">{t("shot-generator.free-view.hint", "Drag: orbit · Right drag / Shift: pan · Wheel: zoom · F: focus selection")}</span>
        <a href="#" onClick={onToShot}>{t("shot-generator.free-view.to-shot", "Go to shot camera")}</a>
        <a href="#" className="primary" onClick={onCameraHere}>{t("shot-generator.free-view.camera-here", "Move shot camera here")}</a>
      </div>
    </div>
  )
}

export default connect(null, { updateObject })(FreeView)
