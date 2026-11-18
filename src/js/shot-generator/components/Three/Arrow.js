import * as THREE from 'three'
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useThree, useFrame } from 'react-three-fiber'
import { SHOT_LAYERS } from '../../utils/ShotLayers'
import { axis } from "../../../shared/IK/utils/TransformControls"
import { createBandpfeilGeometries } from '../../utils/bandpfeil'
import { getEditViews, onEditViewsChange } from '../../utils/editViews'

const SELECTED_COLOR = 0x7c6aef
const PICK_RADIUS = 18      // px – the point doesn't have to be hit exactly
const MAX_DEPTH_STEP = 15   // m – limits depth jumps at a flat viewing angle
const MIN_HEIGHT = 0.02     // m – points never below the ground

// Points are stored locally to the arrow, in Redux coordinates (y = depth, z = height)
const toVectors = points => points.map(p => new THREE.Vector3(p.x, p.z, p.y))
const toRedux = v => ({ x: v.x, y: v.z, z: v.y })

const handleGeometry = new THREE.SphereGeometry(1, 16, 12)
const handleMaterial = new THREE.MeshBasicMaterial({ color: SELECTED_COLOR, depthTest: false })
const handleActiveMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false })
const worldPos = new THREE.Vector3()
const camPos = new THREE.Vector3()

const HINT_IDLE = 'Arrow: drag a point = left/right/up/down · hold Shift = forward/back'
const HINT_SCREEN = '✥ Left / right / up / down (hold Shift = forward/back)'
const HINT_DEPTH = '↕ Forward / back (release Shift = left/right/up/down)'

const Arrow = React.memo(({ sceneObject, isSelected, isIcon, editable, ...props }) => {
  const ref = useRef()
  const { camera, gl } = useThree()

  const fillMaterial = useMemo(() => new THREE.MeshBasicMaterial({
    side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4
  }), [])
  const outlineMaterial = useMemo(() => new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), [])
  const fillMesh = useMemo(() => {
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), fillMaterial)
    mesh.renderOrder = 2
    return mesh
  }, [])
  const outlineMesh = useMemo(() => {
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), outlineMaterial)
    mesh.renderOrder = 1
    return mesh
  }, [])
  const handles = useMemo(() => new THREE.Group(), [])

  const { x, y, z, visible, rotation, locked, blocked, points, width, headLength, facing, color, outlineColor } = sceneObject
  // Always flat in the top view, otherwise the band turns towards this view's camera
  const effectiveFacing = isIcon ? 0 : facing
  const canEdit = !isIcon && editable && isSelected && !locked

  // Working copy of the points: only it changes during a drag, Redux only on release
  const livePoints = useRef(toVectors(points))
  const drag = useRef(null)

  const lastCameraMatrix = useRef(new THREE.Matrix4())
  const rebuild = () => {
    const pts = livePoints.current
    if (!ref.current || pts.length < 2) return
    let cameraPosition = null
    if (effectiveFacing > 0) {
      ref.current.updateMatrixWorld(true)
      cameraPosition = ref.current.worldToLocal(camera.getWorldPosition(new THREE.Vector3()))
    }
    const { fill, outline } = createBandpfeilGeometries({
      points: pts, width, headLength, facing: effectiveFacing, cameraPosition
    })
    fillMesh.geometry.dispose()
    fillMesh.geometry = fill
    outlineMesh.geometry.dispose()
    outlineMesh.geometry = outline || new THREE.BufferGeometry()
    lastCameraMatrix.current.copy(camera.matrixWorld)
  }

  const rebuildHandles = () => {
    while (handles.children.length) handles.remove(handles.children[0])
    livePoints.current.forEach((p, i) => {
      const h = new THREE.Mesh(handleGeometry, handleMaterial)
      h.position.copy(p)
      h.renderOrder = 10
      h.userData.handleIndex = i
      h.onBeforeRender = (renderer, scene, cam) => {
        h.getWorldPosition(worldPos)
        h.scale.setScalar(worldPos.distanceTo(cam.getWorldPosition(camPos)) * (h.userData.hover ? 0.014 : 0.009))
        h.updateMatrixWorld()
      }
      handles.add(h)
    })
  }

  useEffect(() => {
    if (drag.current) return
    livePoints.current = toVectors(points)
    rebuild()
    rebuildHandles()
  }, [points])

  useEffect(rebuild, [width, headLength, effectiveFacing, x, y, z, rotation.y])

  useFrame(() => {
    // Rebuild camera-facing arrows when the (shot) camera moves
    if (effectiveFacing > 0 && !drag.current && !camera.matrixWorld.equals(lastCameraMatrix.current)) rebuild()
  })

  // further views (free view) can appear or disappear
  const [viewsVersion, setViewsVersion] = useState(0)
  useEffect(() => onEditViewsChange(() => setViewsVersion(v => v + 1)), [])

  useEffect(() => {
    fillMaterial.color.set(color)
    outlineMaterial.color.set(isSelected && !isIcon ? SELECTED_COLOR : outlineColor)
  }, [color, outlineColor, isSelected])

  useEffect(() => {
    if (isIcon) return
    if (sceneObject.visibleToCam) ref.current.traverse(child => child.layers.enable(SHOT_LAYERS))
    else ref.current.traverse(child => child.layers.disable(SHOT_LAYERS))
    // handles never in the board image
    handles.traverse(child => child.layers.disable(SHOT_LAYERS))
  }, [ref.current, sceneObject.visibleToCam, points.length])

  useEffect(() => {
    return () => {
      fillMesh.geometry.dispose()
      outlineMesh.geometry.dispose()
      if (props.objectRotationControl && props.objectRotationControl.isSelected(ref.current)) {
        props.objectRotationControl.deselectObject()
      }
    }
  }, [])

  // Rotation gizmo like for Image, but only around the vertical axis
  useEffect(() => {
    if (isIcon || !props.objectRotationControl) return
    if (isSelected) {
      props.objectRotationControl.setUpdateCharacter(() => {
        let euler = new THREE.Euler().setFromQuaternion(ref.current.worldQuaternion())
        props.updateObject(ref.current.userData.id, { rotation: { x: 0, y: euler.y, z: 0 } })
      })
      props.objectRotationControl.setCharacterId(ref.current.uuid)
      props.objectRotationControl.selectObject(ref.current, ref.current.uuid)
      props.objectRotationControl.IsEnabled = !locked
      props.objectRotationControl.control.setShownAxis(axis.Y_axis)
    } else if (props.objectRotationControl.isSelected(ref.current)) {
      props.objectRotationControl.deselectObject()
    }
  }, [isSelected])

  // ---------- Edit points ----------
  // Listeners sit on the canvas's parent element in the capture phase: clicks on handles
  // are intercepted before InteractionManager (selection/object drag) and the camera controls see them.
  // Applies to every view: shot image and all registered ones (free view), each with its own camera.
  useEffect(() => {
    handles.visible = canEdit
    if (!canEdit) return
    const views = [{ canvas: gl.domElement, host: gl.domElement.parentElement, camera, main: true }, ...getEditViews()]
    const cleanups = views.map(view => attachEditing(view))
    return () => cleanups.forEach(fn => fn())
  }, [canEdit, camera, sceneObject.id, width, headLength, effectiveFacing, viewsVersion])

  function attachEditing ({ canvas, host, camera, main }) {
    const raycaster = new THREE.Raycaster()

    const pill = document.createElement('div')
    pill.className = 'arrow-edit-pill'
    pill.textContent = HINT_IDLE
    host.appendChild(pill)

    let hover = -1
    let lastEvent = null

    const ndc = e => {
      const r = canvas.getBoundingClientRect()
      return new THREE.Vector2((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1)
    }
    const worldOf = i => ref.current.localToWorld(livePoints.current[i].clone())
    const pick = e => {
      const r = canvas.getBoundingClientRect()
      const mx = e.clientX - r.left, my = e.clientY - r.top
      let best = -1, bestD = PICK_RADIUS
      livePoints.current.forEach((p, i) => {
        const n = worldOf(i).project(camera)
        if (n.z > 1) return
        const sx = (n.x + 1) / 2 * r.width, sy = (1 - n.y) / 2 * r.height
        const d = Math.hypot(sx - mx, sy - my)
        if (d < bestD) { bestD = d; best = i }
      })
      return best
    }
    const setHover = i => {
      if (i === hover) return
      hover = i
      handles.children.forEach((h, k) => { h.userData.hover = k === hover })
      canvas.style.cursor = hover >= 0 ? 'grab' : ''
    }
    // 'screen': plane perpendicular to the view direction (depth stays) · 'depth': horizontal plane (height stays)
    const startMode = (mode, e) => {
      const d = drag.current
      const p = worldOf(d.i)
      const normal = mode === 'depth' ? new THREE.Vector3(0, 1, 0) : camera.getWorldDirection(new THREE.Vector3())
      d.mode = mode
      d.plane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, p)
      raycaster.setFromCamera(ndc(e), camera)
      const q = raycaster.ray.intersectPlane(d.plane, new THREE.Vector3())
      d.offset = q ? p.clone().sub(q) : new THREE.Vector3() // no jump when grabbing/switching mode
      d.start = p.clone()
      pill.textContent = mode === 'depth' ? HINT_DEPTH : HINT_SCREEN
    }
    const applyDrag = e => {
      const d = drag.current
      raycaster.setFromCamera(ndc(e), camera)
      const q = raycaster.ray.intersectPlane(d.plane, new THREE.Vector3())
      if (!q) return
      q.add(d.offset)
      if (d.mode === 'depth') {
        const step = q.clone().sub(d.start)
        if (step.length() > MAX_DEPTH_STEP) step.setLength(MAX_DEPTH_STEP)
        q.copy(d.start).add(step)
        q.y = d.start.y
      }
      q.y = Math.max(MIN_HEIGHT, q.y)
      const local = ref.current.worldToLocal(q)
      livePoints.current[d.i].copy(local)
      handles.children[d.i].position.copy(local)
      rebuild()
    }

    const onDown = e => {
      if (e.button !== 0) return
      const i = pick(e)
      if (i < 0) return
      e.stopPropagation()
      e.preventDefault()
      drag.current = { i, view: canvas } // the drag belongs to this view
      startMode(e.shiftKey ? 'depth' : 'screen', e)
      handles.children[i].material = handleActiveMaterial
      canvas.style.cursor = 'grabbing'
    }
    const onMove = e => {
      lastEvent = e
      if (!drag.current) { setHover(pick(e)); return }
      if (drag.current.view !== canvas) return
      e.stopPropagation()
      const want = e.shiftKey ? 'depth' : 'screen'
      if (want !== drag.current.mode) startMode(want, e)
      applyDrag(e)
    }
    const onUp = e => {
      if (!drag.current || drag.current.view !== canvas) return
      e.stopPropagation()
      const i = drag.current.i
      drag.current = null
      handles.children[i].material = handleMaterial
      canvas.style.cursor = hover >= 0 ? 'grab' : ''
      pill.textContent = HINT_IDLE
      // A single Redux entry per drag (one undo step)
      props.updateObject(sceneObject.id, { points: livePoints.current.map(toRedux) })
    }
    // Shift during the drag switches the mode immediately
    const onKey = e => {
      if (!drag.current || drag.current.view !== canvas || e.key !== 'Shift' || !lastEvent) return
      const want = e.type === 'keydown' ? 'depth' : 'screen'
      if (want !== drag.current.mode) startMode(want, lastEvent)
    }

    // Development only: test access for automated checks (screen position of the points)
    if (process.env.NODE_ENV === 'development') {
      window.__arrowEdit = window.__arrowEdit && window.__arrowEdit.id === sceneObject.id ? window.__arrowEdit : {}
      window.__arrowEdit[main ? 'main' : 'free'] = {
        id: sceneObject.id,
        screenOf: i => {
          const r = canvas.getBoundingClientRect(), n = worldOf(i).project(camera)
          return { x: r.left + (n.x + 1) / 2 * r.width, y: r.top + (1 - n.y) / 2 * r.height }
        },
        count: () => livePoints.current.length
      }
      window.__arrowEdit.id = sceneObject.id
      if (main) Object.assign(window.__arrowEdit, window.__arrowEdit.main)
    }

    host.addEventListener('pointerdown', onDown, true)
    host.addEventListener('pointermove', onMove, true)
    window.addEventListener('pointerup', onUp, true)
    window.addEventListener('keydown', onKey)
    window.addEventListener('keyup', onKey)
    return () => {
      host.removeEventListener('pointerdown', onDown, true)
      host.removeEventListener('pointermove', onMove, true)
      window.removeEventListener('pointerup', onUp, true)
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('keyup', onKey)
      pill.remove()
      canvas.style.cursor = ''
      drag.current = null
    }
  }

  return (
    <group
      ref={ ref }
      onController={ !isIcon && visible ? () => null : null }
      userData={{
        type: 'arrow',
        id: sceneObject.id,
        locked: locked,
        blocked: blocked
      }}
      visible={ visible }
      position={ [x, z, y] }
      rotation={ [0, rotation.y, 0] }
    >
      <primitive object={ outlineMesh }/>
      <primitive object={ fillMesh }/>
      <primitive object={ handles }/>
    </group>
  )
})

export default Arrow
