import * as THREE from 'three'
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useThree, useFrame } from 'react-three-fiber'
import { SHOT_LAYERS } from '../../utils/ShotLayers'
import { axis } from "../../../shared/IK/utils/TransformControls"
import { createBandpfeilGeometries } from '../../utils/bandpfeil'
import { getEditViews, onEditViewsChange } from '../../utils/editViews'

const SELECTED_COLOR = 0x7c6aef
const PICK_RADIUS = 18      // px – Punkt muss nicht exakt getroffen werden
const MAX_DEPTH_STEP = 15   // m – begrenzt Tiefenspruenge bei flachem Blickwinkel
const MIN_HEIGHT = 0.02     // m – Punkte nie unter den Boden

// Punkte sind lokal zum Pfeil gespeichert, in Redux-Koordinaten (y = Tiefe, z = Hoehe)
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
  // In der Draufsicht immer flach, sonst dreht sich das Band zur Kamera dieser Ansicht
  const effectiveFacing = isIcon ? 0 : facing
  const canEdit = !isIcon && editable && isSelected && !locked

  // Arbeitskopie der Punkte: waehrend des Ziehens wird nur sie geaendert, Redux erst beim Loslassen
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
    // Kamera-zugewandte Pfeile neu bauen, wenn sich die (Shot-)Kamera bewegt
    if (effectiveFacing > 0 && !drag.current && !camera.matrixWorld.equals(lastCameraMatrix.current)) rebuild()
  })

  // weitere Ansichten (freier Blick) koennen dazukommen oder verschwinden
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
    // Griffe nie im Board-Bild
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

  // Drehgizmo wie bei Image, aber nur um die Hochachse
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

  // ---------- Punkte bearbeiten ----------
  // Listener sitzen auf dem Eltern-Element der Canvas in der Capture-Phase: Klicks auf Griffe
  // werden abgefangen, bevor InteractionManager (Auswahl/Objekt ziehen) und Kamerasteuerung sie sehen.
  // Gilt fuer jede Ansicht: Shot-Bild und alle registrierten (freier Blick), jeweils mit deren Kamera.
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
    // 'screen': Ebene senkrecht zur Blickrichtung (Tiefe bleibt) · 'depth': waagerechte Ebene (Hoehe bleibt)
    const startMode = (mode, e) => {
      const d = drag.current
      const p = worldOf(d.i)
      const normal = mode === 'depth' ? new THREE.Vector3(0, 1, 0) : camera.getWorldDirection(new THREE.Vector3())
      d.mode = mode
      d.plane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, p)
      raycaster.setFromCamera(ndc(e), camera)
      const q = raycaster.ray.intersectPlane(d.plane, new THREE.Vector3())
      d.offset = q ? p.clone().sub(q) : new THREE.Vector3() // kein Springen beim Greifen/Moduswechsel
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
      drag.current = { i, view: canvas } // Zug gehoert zu dieser Ansicht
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
      // Ein einziger Redux-Eintrag pro Zug (ein Undo-Schritt)
      props.updateObject(sceneObject.id, { points: livePoints.current.map(toRedux) })
    }
    // Shift waehrend des Ziehens wechselt den Modus sofort
    const onKey = e => {
      if (!drag.current || drag.current.view !== canvas || e.key !== 'Shift' || !lastEvent) return
      const want = e.type === 'keydown' ? 'depth' : 'screen'
      if (want !== drag.current.mode) startMode(want, lastEvent)
    }

    // Nur Entwicklung: Testzugang fuer .claude/pruefung (Bildschirmposition der Punkte)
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
