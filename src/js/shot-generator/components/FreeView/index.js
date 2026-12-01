// Free view: second viewport with its own working camera ("God's Eye").
// Not a scene object – renders the large viewport's scene with its own camera,
// the shot cameras stay untouched. Shot cameras are drawn as cones.
import * as THREE from 'three'
import React, { useEffect, useRef, useCallback } from 'react'
import { connect, Provider, batch } from 'react-redux'
import { Canvas, useThree, useFrame } from 'react-three-fiber'
import { useTranslation } from 'react-i18next'

import useShadingEffect from '../../hooks/use-shading-effect'
import { registerEditView } from '../../utils/editViews'
import SGIkHelper from '../../../shared/IK/SGIkHelper'
import BonesHelper from '../../../xr/src/three/BonesHelper'
import {
  getSceneObjects,
  getActiveCamera,
  getSelections,
  getSelectedBone,
  getWorld,
  updateObject,
  selectObject,
  selectObjectToggle,
  selectBone,
  undoGroupStart,
  undoGroupEnd,
  setActiveCamera
} from '../../../shared/reducers/shot-generator'
import { SHOT_LAYERS } from '../../utils/ShotLayers'
import { focalLengthMm } from '../../utils/shotChips'
import { getGizmoMode, setGizmoMode, subscribeGizmoMode, gizmoModesFor } from '../../utils/gizmoMode'
import { withGround } from '../../utils/groundMode'
import { getAxisLock, subscribeAxisLock, hasNudgeTargets } from '../../utils/axisKeys'
import { useCompassPref } from '../../utils/compassPref'
import LineIcon from '../LineIcon'
import { isPlacing } from '../../utils/placement'
import { useShowPath, useMovePanel } from '../../utils/keyframeView'
import { keyframesOf, samplePath, timecode } from '../../../shared/camera-keyframes'

// Camera path of the keyframes (shot camera): line through the interpolated poses plus a diamond with
// timecode at every key. Drawn on top (no depth test), not clickable.
const KEY_COLOR = 0xe0a43a
const textSprite = text => {
  const c = document.createElement('canvas')
  c.width = 128; c.height = 40
  const g = c.getContext('2d')
  g.font = 'bold 26px Consolas, monospace'
  g.textAlign = 'center'; g.textBaseline = 'middle'
  g.lineWidth = 5; g.strokeStyle = 'rgba(0,0,0,.75)'; g.strokeText(text, 64, 20)
  g.fillStyle = '#f0f0f0'; g.fillText(text, 64, 20)
  const tex = new THREE.CanvasTexture(c)
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true, sizeAttenuation: false }))
  sprite.scale.set(0.11, 0.034, 1)
  sprite.center.set(0.5, -0.6)
  sprite.renderOrder = 21
  return sprite
}
const buildCameraPath = keys => {
  const group = new THREE.Group()
  group.name = 'keyframe-path'
  if (keys.length >= 2) {
    const pts = samplePath(keys, 1 / 48).map(p => new THREE.Vector3(p.x, p.z, p.y))
    const line = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(pts),
      new THREE.LineBasicMaterial({ color: 0x5fb3b3, depthTest: false, transparent: true, opacity: 0.95 })
    )
    line.renderOrder = 20
    group.add(line)
  }
  const diamondGeo = new THREE.OctahedronBufferGeometry(0.07)
  keys.forEach((k, i) => {
    const d = new THREE.Mesh(i ? diamondGeo : diamondGeo.clone(), new THREE.MeshBasicMaterial({ color: KEY_COLOR, depthTest: false }))
    d.position.set(k.x, k.z, k.y)
    d.renderOrder = 21
    group.add(d)
    const label = textSprite(timecode(k.t).slice(3))
    label.position.copy(d.position)
    group.add(label)
  })
  group.traverse(o => { o.raycast = () => {} })
  return group
}

// "Camera move" panel preview: dashed accent path of the keys it would create
const buildPreviewPath = keys => {
  const pts = samplePath(keys, 1 / 48).map(p => new THREE.Vector3(p.x, p.z, p.y))
  const line = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(pts),
    new THREE.LineDashedMaterial({ color: 0x7c6aef, dashSize: 0.12, gapSize: 0.08, depthTest: false, transparent: true })
  )
  line.computeLineDistances()
  line.renderOrder = 22
  line.name = 'move-preview'
  line.raycast = () => {}
  return line
}

const ACTIVE_COLOR = 0x7c6aef
const CAMERA_COLOR = 0xe07a7a
const FRUSTUM_LENGTH = 1.2 // m
const CLICK_TOLERANCE = 4  // px – below this it's a click, not a drag
const MOVABLE = ['character', 'object', 'light', 'image', 'volume', 'arrow', 'fx', 'camera']

// The view point survives re-renders and showing/hiding the panel
const view = { target: null, yaw: 0, pitch: -0.45, distance: 6 }

// Redux camera {x, y=depth, z=height} -> Three position [x, z, y]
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
  // small triangle at the top = "up" in the image
  pts.push(new THREE.Vector3(-w * 0.3, h * 1.05, -FRUSTUM_LENGTH), new THREE.Vector3(0, h * 1.35, -FRUSTUM_LENGTH),
    new THREE.Vector3(0, h * 1.35, -FRUSTUM_LENGTH), new THREE.Vector3(w * 0.3, h * 1.05, -FRUSTUM_LENGTH))
  const geo = new THREE.BufferGeometry().setFromPoints(pts)
  const lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: active ? ACTIVE_COLOR : CAMERA_COLOR, depthTest: false }))
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, 0.22), new THREE.MeshBasicMaterial({ color: active ? ACTIVE_COLOR : CAMERA_COLOR, depthTest: false }))
  body.position.z = 0.11
  body.userData.id = c.id // clickable
  const g = cameraObject3D(c)
  g.add(lines, body)
  g.renderOrder = 10
  return g
}

// Gizmos (IK points, rotation ring) are attached to exactly one view (canvas + camera).
// They follow the mouse: over the free view they move there, over the shot image they move back.
const rebindControl = (control, dom, cam) => {
  if (!control) return
  if (cam && control.changeCamera) control.changeCamera(cam)
  if (!dom || control.domElement === dom) return
  const active = !!control.parent // in the scene graph = listeners are active
  control.dispose()
  control.domElement = dom
  if (active) control.addToScene()
}
const bindGizmos = (scene, dom, cam) => {
  const ik = SGIkHelper.getInstance()
  if (ik.ragDoll) {
    if (ik.ragDoll.controlTargetSelection.domElement !== dom) {
      ik.changeDomElement(dom)
      // make already visible gizmos respond again
      ik.targetControls.forEach(tc => { if (tc.isControlPointSelected) { tc.control.addToScene(); tc.addEventsToControlTarget() } })
    }
    ik.setCamera(cam)
  }
  const orc = scene && scene.userData.objectRotationControl
  if (orc && orc.control) { orc.setCamera(cam); rebindControl(orc.control, dom, cam) }
  // Joint gizmos of the characters
  ;((scene && scene.__interaction) || []).forEach(o => {
    const brc = o.__boneRotationControl
    if (brc && brc.control) { brc.setCamera(cam); rebindControl(brc.control, dom, cam) }
  })
}
const gizmoBusy = scene => {
  const ik = SGIkHelper.getInstance()
  const controls = (ik.targetControls || []).map(tc => tc.control)
  const orc = scene && scene.userData.objectRotationControl
  if (orc && orc.control) controls.push(orc.control)
  ;((scene && scene.__interaction) || []).forEach(o => { if (o.__boneRotationControl && o.__boneRotationControl.control) controls.push(o.__boneRotationControl.control) })
  return controls.some(c => c && c.parent && (c.dragging || c.axis))
}

// "All cameras": tiles in the board's aspect ratio, column count chosen so the tiles are as large as possible
const LABEL_SPACE = 22
const TOP_SPACE = 34 // room for the switch at the top left
const tileLayout = (n, W, fullH, aspect) => {
  const H = fullH - TOP_SPACE - 32 // bottom: hint line
  if (!n || !W || H <= 0) return []
  let best = null
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols)
    const cellW = W / cols, cellH = H / rows
    const w = Math.max(10, Math.min(cellW - 8, (cellH - LABEL_SPACE - 8) * aspect))
    if (!best || w > best.w) best = { cols, rows, cellW, cellH, w }
  }
  const { cols, cellW, cellH, w } = best
  const h = w / aspect
  return Array.from({ length: n }, (_, i) => {
    const col = i % cols, row = Math.floor(i / cols)
    return { x: col * cellW + (cellW - w) / 2, y: TOP_SPACE + row * cellH + (cellH - h - LABEL_SPACE) / 2 + LABEL_SPACE, w, h }
  })
}
// Focal length as in the camera inspector (utils/shotChips); aspect stays a parameter for compatibility
export const lensMm = (fov, aspect) => focalLengthMm(fov)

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
)(React.memo(({ sourceData, sceneObjects, activeCamera, selections, world, aspectRatio, apiRef, mode }) => {
  const { gl, size } = useThree()
  const camera = useRef(new THREE.PerspectiveCamera(50, 1, 0.05, 1000))
  const helpers = useRef(new THREE.Scene())
  const renderer = useShadingEffect(gl, world.shadingMode, world.backgroundColor)
  const showPath = useShowPath()
  const movePanel = useMovePanel()
  const pathCache = useRef({ keys: null, group: null })

  // Start: behind and above the active shot camera, looking in the direction of the shot
  if (!view.target) {
    const c = sceneObjects[activeCamera]
    const o = c ? cameraObject3D(c) : new THREE.Object3D()
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(o.quaternion)
    view.target = o.position.clone().add(dir.multiplyScalar(3))
    view.target.y = Math.max(0.8, view.target.y * 0.6)
    view.yaw = Math.atan2(-dir.x, -dir.z)
    view.distance = 7
  }

  // Register as an editing view: arrow points etc. can be dragged here too
  useEffect(() => mode === 'free' ? registerEditView({
    canvas: gl.domElement,
    host: gl.domElement.closest('.free-view'),
    camera: camera.current
  }) : undefined, [mode])
  const tileCams = useRef([])

  useEffect(() => {
    camera.current.aspect = size.width / Math.max(1, size.height)
    camera.current.updateProjectionMatrix()
  }, [size.width, size.height])

  // Rebuild the cones of all shot cameras when cameras change
  useEffect(() => {
    const scene = helpers.current
    const dispose = ch => ch.traverse(o => {
      if (o.geometry) o.geometry.dispose()
      if (o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose() }
    })
    scene.children.slice().forEach(ch => {
      scene.remove(ch)
      if (ch !== pathCache.current.group) dispose(ch)
    })
    Object.values(sceneObjects).filter(o => o.type === 'camera').forEach(c => {
      scene.add(buildFrustum(c, aspectRatio, c.id === activeCamera))
    })
    // keyframe path of the shot camera (switch "Path" in the keyframe timeline)
    // (cached per keyframes array: during playback only the pose changes, not the path)
    const keys = keyframesOf(sceneObjects[activeCamera])
    const cache = pathCache.current
    if (cache.group && cache.keys !== keys) { dispose(cache.group); cache.group = null }
    if (keys.length && !cache.group) { cache.group = buildCameraPath(keys); cache.keys = keys }
    const preview = movePanel.preview
    if (preview && preview.keys.length >= 2) scene.add(buildPreviewPath(preview.keys))
    else if (showPath && cache.group) scene.add(cache.group)
  }, [sceneObjects, activeCamera, aspectRatio, showPath, movePanel])

  // External control (mouse, keys, buttons in the panel)
  useEffect(() => {
    apiRef.current = {
      view, // test access: view state of the free view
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
      camera: () => camera.current,
      // Object under the mouse pointer: camera cones first, then scene objects (scene.__interaction)
      pick: (ndc) => {
        const src = sourceData.current
        const ray = new THREE.Raycaster()
        ray.setFromCamera(ndc, camera.current)
        ray.layers.mask = camera.current.layers.mask
        const camHit = ray.intersectObjects(helpers.current.children, true).find(h => h.object.userData.id)
        if (camHit) return { id: camHit.object.userData.id, point: camHit.point }
        const list = (src && src.scene && src.scene.__interaction) || []
        for (const h of ray.intersectObjects(list, true)) {
          for (let o = h.object; o; o = o.parent) {
            const so = o.userData && sceneObjects[o.userData.id]
            if (so && MOVABLE.includes(so.type)) return { id: so.id, point: h.point }
          }
        }
        return null
      },
      // IK point or its gizmo under the mouse pointer (like InteractionManager.getIntersectionTarget)
      pickIk: (ndc) => {
        const ik = SGIkHelper.getInstance()
        if (!ik.ragDoll || !ik.parent) return null
        const ray = new THREE.Raycaster()
        ray.setFromCamera(ndc, camera.current)
        for (const h of ray.intersectObject(ik, true)) {
          if (h.object.type === 'gizmo') {
            const owner = h.object.parent && h.object.parent.parent && h.object.parent.parent.parent
            if (owner && owner.object) return owner.object.uuid
          } else if (h.object.userData.type === 'controlPoint' || h.object.userData.type === 'poleTarget') {
            return h.object.uuid
          }
        }
        return null
      },
      // Joint point of the selected character (BonesHelper) under the mouse pointer
      pickBone: (ndc) => {
        // only touch BonesHelper once a character is selected – getInstance() without a loaded
        // rig would initialize it in a broken state
        const sel = selections[0] && sceneObjects[selections[0]]
        if (!sel || sel.type !== 'character') return null
        const bh = BonesHelper.getInstance()
        if (!bh || !bh.parent) return null
        const ray = new THREE.Raycaster()
        ray.setFromCamera(ndc, camera.current)
        const hits = ray.intersectObject(bh)
        return hits.length && hits[0].bone ? hits[0].bone.uuid : null
      },
      bindHere: () => bindGizmos(sourceData.current && sourceData.current.scene, gl.domElement, camera.current),
      ray: (ndc) => {
        const ray = new THREE.Raycaster()
        ray.setFromCamera(ndc, camera.current)
        return ray.ray
      },
      // Pose of the working camera as Redux values for the active shot camera (focal length stays)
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
    if (mode === 'cameras') {
      // all shot cameras side by side, each with its board image (board layer only)
      const cams = Object.values(sceneObjects).filter(o => o.type === 'camera')
      const tiles = tileLayout(cams.length, size.width, size.height, aspectRatio)
      gl.setScissorTest(false)
      gl.setViewport(0, 0, size.width, size.height)
      gl.clear()
      tiles.forEach((tile, i) => {
        const c = cams[i]
        const pc = tileCams.current[i] = tileCams.current[i] || new THREE.PerspectiveCamera()
        const o = cameraObject3D(c)
        pc.position.copy(o.position)
        pc.quaternion.copy(o.quaternion)
        pc.fov = c.fov
        pc.aspect = aspectRatio
        if (src.camera) { pc.near = src.camera.near; pc.far = src.camera.far }
        pc.layers.set(SHOT_LAYERS)
        pc.updateProjectionMatrix()
        pc.updateMatrixWorld(true)
        const y = size.height - tile.y - tile.h
        gl.setViewport(tile.x, y, tile.w, tile.h)
        gl.setScissor(tile.x, y, tile.w, tile.h)
        gl.setScissorTest(true)
        withGround(src.scene, () => renderer.current.render(src.scene, pc))
      })
      gl.setScissorTest(false)
      gl.setViewport(0, 0, size.width, size.height)
      return
    }
    const cam = camera.current
    if (src.camera) cam.layers.mask = src.camera.layers.mask
    placeCamera(cam)
    // World › Fog is visible here too (same setting as the shot image); withGround tints it dark with the dark ground
    withGround(src.scene, () => renderer.current.render(src.scene, cam)) // dark ground only in this pass
    const autoClear = gl.autoClear
    gl.autoClear = false
    gl.clearDepth()
    gl.render(helpers.current, cam)
    gl.autoClear = autoClear
  }, 1)

  return null
}))

// ownerWindow: window that contains the view (separate window via DetachedWindow), onDetach/onAttach: button for it
// Toolbar at the top left: move / rotate / scale the selected object (keys W / E / R)
const GIZMO_TOOLS = [
  { mode: 'translate', key: 'w', icon: '\u2725', label: 'Move' },
  { mode: 'rotate', key: 'e', icon: '\u27F3', label: 'Rotate' },
  { mode: 'scale', key: 'r', icon: '\u2921', label: 'Scale' }
]

// Separate component: only it depends on the selection. If the whole free view re-rendered on every selection,
// dragging an IK point in the separate window would break off.
const FreeViewTools = connect(state => {
  const selections = getSelections(state), sceneObjects = getSceneObjects(state)
  return {
    selectedType: selections.length === 1 && sceneObjects[selections[0]] ? sceneObjects[selections[0]].type : null,
    movable: hasNudgeTargets(state)
  }
})(({ selectedType, movable, below }) => {
  const { t } = useTranslation()
  const [gizmoMode, setGizmoModeState] = React.useState(getGizmoMode)
  useEffect(() => subscribeGizmoMode(setGizmoModeState), [])
  const [lock, setLock] = React.useState(getAxisLock)
  useEffect(() => subscribeAxisLock(setLock), [])
  const toolModes = selectedType ? gizmoModesFor(selectedType) : []
  // Tool window (layout B): icon + word + key per tool, below it axis lock (hold X/Y/Z) and drop to floor (End)
  return <div className={ 'free-view__tools' + (below ? ' free-view__tools--below' : '') }>
    { GIZMO_TOOLS.map(tool => {
      const usable = !selectedType || toolModes.includes(tool.mode)
      return <a key={ tool.mode } href="#"
        className={ 'free-view__tool' + (gizmoMode === tool.mode ? ' on' : '') + (usable ? '' : ' unusable') }
        data-mode={ tool.mode }
        title={ `${t(`shot-generator.free-view.tool-${tool.mode}`, tool.label)} (${tool.key.toUpperCase()})` + (usable ? '' : ` – ${t("shot-generator.free-view.tool-unusable", "not available for this object")}`) }
        onClick={ e => { e.preventDefault(); setGizmoMode(tool.mode) } }>
        <LineIcon name={ tool.mode }/>
        <span className="free-view__tool-name">{ t(`shot-generator.free-view.tool-${tool.mode}`, tool.label) }</span>
        <kbd>{ tool.key.toUpperCase() }</kbd>
      </a>
    }) }
    <i className="free-view__tools-sep"/>
    <div className={ 'free-view__tool free-view__tool--axis' + (movable ? '' : ' unusable') }
      title={ t("shot-generator.free-view.axis-title", "Hold X, Y or Z while dragging: move only along that axis (Z = height)") }>
      <span className="free-view__tool-name">{ t("shot-generator.free-view.lock-axis", "Lock axis") }</span>
      <b>{ ['x', 'y', 'z'].map(a => <span key={ a } className={ 'free-view__axis-key free-view__axis--' + a + (lock === a ? ' on' : '') }>{ a.toUpperCase() }</span>) }</b>
    </div>
    <a href="#" className={ 'free-view__tool' + (movable ? '' : ' unusable') }
      title={ t("shot-generator.free-view.drop-title", "Put the selected objects on the floor (End)") }
      onClick={ e => { e.preventDefault(); if (movable) require('electron').ipcRenderer.send('shot-generator:object:drops') } }>
      <LineIcon name="floor"/>
      <span className="free-view__tool-name">{ t("shot-generator.free-view.drop", "Drop to floor") }</span>
      <kbd>End</kbd>
    </a>
  </div>
})

// Compass (option in the preferences, off by default): the scene axes as seen from the free view camera.
// Names like the Inspector: X = side (red), Y = depth (green), Z = height (blue). Updates every frame without React.
const COMPASS_AXES = [
  { name: 'X', color: '#e1584b', v: new THREE.Vector3(1, 0, 0) },
  { name: 'Y', color: '#6ab04c', v: new THREE.Vector3(0, 0, 1) },
  { name: 'Z', color: '#4f93dc', v: new THREE.Vector3(0, 1, 0) }
]
const Compass = ({ apiRef }) => {
  const refs = useRef({})
  useEffect(() => {
    let raf
    const q = new THREE.Quaternion(), p = new THREE.Vector3()
    const tick = () => {
      raf = requestAnimationFrame(tick)
      const cam = apiRef.current && apiRef.current.camera && apiRef.current.camera()
      if (!cam) return
      q.copy(cam.quaternion).inverse() // three 0.115: inverse(), not invert()
      COMPASS_AXES.forEach(a => {
        p.copy(a.v).applyQuaternion(q)
        const x = p.x * 27, y = -p.y * 27
        const r = refs.current[a.name]
        if (!r) return
        r.line.setAttribute('x2', x.toFixed(1)); r.line.setAttribute('y2', y.toFixed(1))
        r.head.setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)})`)
        r.tail.setAttribute('cx', (-x).toFixed(1)); r.tail.setAttribute('cy', (-y).toFixed(1))
        // axes pointing away from the viewer are drawn behind
        r.head.style.opacity = p.z > 0.3 ? 0.55 : 1
      })
    }
    tick()
    return () => cancelAnimationFrame(raf)
  }, [])
  return (
    <svg className="free-view__compass" viewBox="-42 -42 84 84" aria-hidden="true">
      <circle r="40" fill="rgba(28,28,28,.88)"/>
      { COMPASS_AXES.map(a => {
        const set = k => el => { refs.current[a.name] = refs.current[a.name] || {}; refs.current[a.name][k] = el }
        return <g key={ a.name }>
          <circle ref={ set('tail') } r="5" fill="none" stroke={ a.color } strokeWidth="1.5"/>
          <line ref={ set('line') } x1="0" y1="0" x2="0" y2="0" stroke={ a.color } strokeWidth="2.4"/>
          <g ref={ set('head') }>
            <circle r="7" fill={ a.color }/>
            <text y="4" textAnchor="middle" fill="#fff" fontSize="11" fontWeight="700">{ a.name }</text>
          </g>
        </g>
      }) }
    </svg>
  )
}

// Hint line while something movable is selected: only the keys that work right now (axisKeys)
const AxisHint = connect(state => ({ active: hasNudgeTargets(state) }))(({ active, children }) => {
  const [lock, setLock] = React.useState(getAxisLock)
  useEffect(() => subscribeAxisLock(setLock), [])
  const { t } = useTranslation()
  if (!active) return children
  const ax = a => <b className={ 'free-view__axis free-view__axis--' + a + (lock === a ? ' on' : '') }>{ a.toUpperCase() }</b>
  return (
    <span className="free-view__hint">
      { lock
        ? <>{ ax(lock) } { { x: t("shot-generator.free-view.axis-x", "side"), y: t("shot-generator.free-view.axis-y", "depth"), z: t("shot-generator.free-view.axis-z", "height") }[lock] } {t("shot-generator.free-view.hint-axis-locked", "only")} · <b>{t("shot-generator.free-view.hint-drag", "Drag")}</b> {t("shot-generator.free-view.hint-axis-move", "moves along this axis")}</>
        : <><b>{t("shot-generator.free-view.hint-hold", "Hold")}</b> { ax('x') } { ax('y') } { ax('z') } {t("shot-generator.free-view.hint-axis", "axis (Z = height)")} · <b>← → ↑ ↓</b> {t("shot-generator.free-view.hint-nudge", "nudge")} · <b>Shift</b> ×5 · <b>PgUp PgDn</b> {t("shot-generator.free-view.hint-height", "height")} · <b>End</b> {t("shot-generator.free-view.hint-floor", "floor")} · <b>W E R</b></> }
    </span>
  )
})

const FreeView = ({ store, sourceData, updateObject, sceneObjects, activeCamera, aspectRatio, ownerWindow = window, onDetach, onAttach, mode: controlledMode }) => {
  const dispatch = store.dispatch
  // View: 'free' = free view, 'cameras' = all shot cameras side by side
  // If `mode` is set as a prop (panel system), it replaces the own state and the mode switch is dropped
  const [ownMode, setModeState] = React.useState(() => { try { return localStorage.getItem('sg.freeView.mode') || 'free' } catch (e) { return 'free' } })
  const setMode = m => { setModeState(m); try { localStorage.setItem('sg.freeView.mode', m) } catch (e) {} }
  const controlled = !!controlledMode
  const mode = controlled ? controlledMode : ownMode
  const modeRef = useRef(mode)
  modeRef.current = mode
  const [box, setBox] = React.useState({ w: 0, h: 0 })
  const cameraList = Object.values(sceneObjects || {}).filter(o => o.type === 'camera')
  const tiles = mode === 'cameras' ? tileLayout(cameraList.length, box.w, box.h, aspectRatio) : []
  const { t } = useTranslation()
  const containerRef = useRef()
  const apiRef = useRef({})
  const showCompass = useCompassPref()
  if (process.env.NODE_ENV === 'development') { window.__freeView = apiRef; window.__ik = SGIkHelper.getInstance(); Object.defineProperty(window, '__bones', { configurable: true, get: () => BonesHelper.getInstance() }); Object.defineProperty(window, '__sgScene', { configurable: true, get: () => sourceData.current && sourceData.current.scene }); Object.defineProperty(window, '__orc', { configurable: true, get: () => sourceData.current && sourceData.current.scene && sourceData.current.scene.userData.objectRotationControl }) } // test access
  const hover = useRef(false)
  const activeCam = sceneObjects && sceneObjects[activeCamera]
  const camName = activeCam ? (activeCam.name || `Camera ${cameraList.indexOf(activeCam) + 1}`) : 'Camera'
  useEffect(() => {
    const ro = new ownerWindow.ResizeObserver(([e]) => setBox({ w: e.contentRect.width, h: e.contentRect.height }))
    ro.observe(containerRef.current)
    return () => ro.disconnect()
  }, [])

  const ndc = (e) => {
    const r = containerRef.current.getBoundingClientRect()
    return { x: (e.clientX - r.left) / r.width * 2 - 1, y: -(e.clientY - r.top) / r.height * 2 + 1 }
  }

  // Drag object: left = on the ground (plane through the hit point), Shift = height
  const startObjectDrag = (e, hit) => {
    const el = containerRef.current
    const state = store.getState()
    const objects = getSceneObjects(state)
    const selections = getSelections(state)
    const target = objects[hit.id]

    if (e.ctrlKey || e.metaKey) { dispatch(selectObjectToggle(hit.id)); return }
    let ids
    if (selections.includes(hit.id)) {
      ids = selections
    } else {
      ids = target.group ? [target.group, ...objects[target.group].children] : [hit.id]
      dispatch(selectObject(ids.length > 1 ? ids : hit.id))
      if (getSelectedBone(state)) dispatch(selectBone(null)) // otherwise an unnecessary undo step
    }
    ids = ids.filter(id => objects[id] && !objects[id].locked && MOVABLE.includes(objects[id].type))
    if (!ids.length) return

    // Shift at the start = height; holding X / Y / Z (axisKeys) locks the drag to that axis, live
    const shiftStart = e.shiftKey
    const cam = apiRef.current.camera()
    const vNormal = cam.getWorldDirection(new THREE.Vector3()).setY(0)
    if (vNormal.lengthSq() < 1e-6) vNormal.set(0, 0, 1) // looking straight down
    const planes = {
      floor: new THREE.Plane().setFromNormalAndCoplanarPoint(new THREE.Vector3(0, 1, 0), hit.point),
      vertical: new THREE.Plane().setFromNormalAndCoplanarPoint(vNormal.normalize(), hit.point)
    }
    // UPDATE_OBJECTS swallows zero values (value.x ? …) – hence individual updateObject calls
    const starts = Object.fromEntries(ids.map(id => [id, { x: objects[id].x, y: objects[id].y, z: objects[id].z }]))
    const sx = e.clientX, sy = e.clientY
    let dragging = false, frame = null, last = null

    const apply = () => {
      frame = null
      const lock = getAxisLock()
      const vertical = lock === 'z' || (!lock && shiftStart)
      const p = apiRef.current.ray(last).intersectPlane(vertical ? planes.vertical : planes.floor, new THREE.Vector3())
      if (!p) return
      const d = p.sub(hit.point)
      batch(() => ids.forEach(id => {
        const s = starts[id]
        dispatch(updateObject(id, vertical
          ? { x: s.x, y: s.y, z: Math.max(0, s.z + d.y) }
          : lock === 'x' ? { x: s.x + d.x, y: s.y, z: s.z }
          : lock === 'y' ? { x: s.x, y: s.y + d.z, z: s.z }
          : { x: s.x + d.x, y: s.y + d.z, z: s.z }))
      }))
    }
    const move = ev => {
      if (!dragging) {
        if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < CLICK_TOLERANCE) return
        dragging = true
        dispatch(undoGroupStart())
        el.classList.add('is-dragging-object')
      }
      last = ndc(ev)
      if (!frame) frame = requestAnimationFrame(apply)
    }
    const up = () => {
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
      if (dragging) {
        if (frame) { cancelAnimationFrame(frame); apply() }
        dispatch(undoGroupEnd())
        el.classList.remove('is-dragging-object')
      }
    }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
  }

  // Mouse: left on object = select/move, left on empty space = rotate,
  // right/middle/Shift on empty space = pan view, wheel = closer/farther
  const onPointerDown = useCallback(e => {
    if (e.target.closest('.free-view__bar') || e.target.closest('.free-view__modes') || e.target.closest('.free-view__tools')) return
    if (modeRef.current === 'cameras') return // tiles have their own clicks
    e.preventDefault()
    const el = containerRef.current
    // Character IK: click on IK point/gizmo -> like in the shot image (the gizmo drags itself, IK computes along)
    const scene = sourceData.current && sourceData.current.scene
    const ikUuid = e.button === 0 ? apiRef.current.pickIk(ndc(e)) : null
    if (ikUuid || gizmoBusy(scene)) {
      const ik = SGIkHelper.getInstance()
      if (ikUuid) ik.selectControlPoint(ikUuid, e.nativeEvent)
      const release = ev => { window.removeEventListener('pointerup', release, true); ik.deselectControlPoint(ev) }
      window.addEventListener('pointerup', release, true)
      return
    }
    // Click a joint (selected character): select the joint, then the gizmo rotates
    const boneUuid = e.button === 0 ? apiRef.current.pickBone(ndc(e)) : null
    if (boneUuid) {
      dispatch(selectBone(boneUuid))
      setTimeout(() => apiRef.current.bindHere(), 50)
      return
    }
    el.setPointerCapture(e.pointerId)
    const hit = e.button === 0 ? apiRef.current.pick(ndc(e)) : null
    if (hit) return startObjectDrag(e, hit)
    // Save values right away: React 16 clears the (pooled) event after the handler
    const plainClick = e.button === 0 && !e.shiftKey
    let pan = e.button !== 0 || e.shiftKey
    const shift = e.shiftKey
    const sx = e.clientX, sy = e.clientY
    let lx = e.clientX, ly = e.clientY
    let lastButtons = e.buttons
    const move = ev => {
      // Second button pressed/released (arrives as pointermove with pointer events): control follows the button
      // that is still held. While both are held, the previous mode stays.
      if (ev.buttons !== lastButtons) {
        lastButtons = ev.buttons
        const left = !!(ev.buttons & 1), other = !!(ev.buttons & 6)
        if (left && !other) pan = shift
        else if (other && !left) pan = true
      }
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
    const up = ev => {
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
      // Click on empty space clears the selection
      if (plainClick && Math.hypot(ev.clientX - sx, ev.clientY - sy) < CLICK_TOLERANCE) {
        const state = store.getState()
        if (getSelections(state).length) dispatch(selectObject(null))
        if (getSelectedBone(state)) dispatch(selectBone(null))
      }
    }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
  }, [])

  // The mouse pointer shows whether something can be grabbed
  const lastHover = useRef(0)
  const onHoverMove = useCallback(e => {
    hover.current = true // even if the mouse was already inside when the view opened
    if (e.buttons || e.timeStamp - lastHover.current < 50 || modeRef.current !== 'free') return
    lastHover.current = e.timeStamp
    if (apiRef.current.bindHere) apiRef.current.bindHere() // gizmos here (cheap if already bound)
    const over = !e.target.closest('.free-view__bar') && !e.target.closest('.free-view__tools') && apiRef.current.pick && apiRef.current.pick(ndc(e))
    containerRef.current.classList.toggle('is-over-object', !!over)
  }, [])

  useEffect(() => {
    const el = containerRef.current
    const onWheel = e => {
      e.preventDefault()
      view.distance = THREE.Math.clamp(view.distance * Math.pow(1.0015, e.deltaY), 0.3, 200)
    }
    // Over the free view, W/E/R (tool) and F (focus) belong to this view: intercept them in the capture phase,
    // otherwise the shot camera moves too (upstream CameraControls: W forward, R up, F down)
    const ours = new Set()
    const onKey = e => {
      if (!hover.current || modeRef.current !== 'free' || e.ctrlKey || e.metaKey || e.altKey) return
      if (isPlacing()) return // placement preview: R turns the ghost
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.isContentEditable) return
      const k = e.key.toLowerCase()
      const tool = GIZMO_TOOLS.find(t => t.key === k)
      if (!tool && k !== 'f') return
      e.stopPropagation()
      e.preventDefault()
      ours.add(e.code)
      if (e.repeat) return
      if (tool) setGizmoMode(tool.mode)
      else apiRef.current.focusSelection()
    }
    const onKeyUp = e => {
      if (!ours.has(e.code)) return
      ours.delete(e.code)
      e.stopPropagation()
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    ownerWindow.addEventListener('keydown', onKey, true)
    ownerWindow.addEventListener('keyup', onKeyUp, true)
    // Mouse enters the shot image: gizmos back there (the canvas may only exist later -> listen on the document)
    const backToMain = e => {
      const src = sourceData.current
      if (e.buttons || !src || !src.gl || e.target !== src.gl.domElement) return
      bindGizmos(src.scene, src.gl.domElement, src.camera)
    }
    document.addEventListener('pointerover', backToMain)
    return () => {
      el.removeEventListener('wheel', onWheel)
      ownerWindow.removeEventListener('keydown', onKey, true)
      ownerWindow.removeEventListener('keyup', onKeyUp, true)
      document.removeEventListener('pointerover', backToMain)
      const src = sourceData.current
      if (src && src.gl) bindGizmos(src.scene, src.gl.domElement, src.camera) // panel closed: everything back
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
      className="free-view"
      data-mode={mode}
      ref={containerRef}
      onPointerDown={onPointerDown}
      onPointerMove={onHoverMove}
      onContextMenu={e => e.preventDefault()}
      onMouseEnter={() => { hover.current = true }}
      onMouseLeave={() => { hover.current = false }}>
      <Canvas
        key="free-view-canvas"
        className="free-view-canvas"
        gl2={true}
        updateDefaultCamera={false}
        resize={{ scroll: false, polyfill: ownerWindow.ResizeObserver }}
        noEvents={true}>
        <Provider store={store}>
          <FreeViewScene sourceData={sourceData} apiRef={apiRef} mode={mode}/>
        </Provider>
      </Canvas>
      { (!controlled || onAttach) && <div className="free-view__modes">
        { !controlled && <a href="#" className={ mode === 'free' ? 'active' : '' } onClick={ e => { e.preventDefault(); setMode('free') } }>
          {t("shot-generator.free-view.title", "Free view")}
        </a> }
        { !controlled && <a href="#" className={ mode === 'cameras' ? 'active' : '' } onClick={ e => { e.preventDefault(); setMode('cameras') } }>
          {t("shot-generator.free-view.all-cameras", "All cameras")} ({ cameraList.length })
        </a> }
        { !controlled && onDetach && <a href="#" className="free-view__detach" title={t("shot-generator.free-view.detach-title", "Open this view in its own window (e.g. on a second monitor)")}
          onClick={ e => { e.preventDefault(); onDetach() } }>{t("shot-generator.free-view.detach", "Own window")}</a> }
        { onAttach && <a href="#" className="free-view__detach" title={t("shot-generator.free-view.attach-title", "Put this view back next to the shot camera")}
          onClick={ e => { e.preventDefault(); onAttach() } }>{t("shot-generator.free-view.attach", "Back to Shot Generator")}</a> }
      </div> }
      { mode === 'cameras' && tiles.map((tile, i) => {
        const c = cameraList[i]
        return (
          <div key={ c.id } className={ 'free-view__tile' + (c.id === activeCamera ? ' active' : '') }
               style={{ left: tile.x, top: tile.y - LABEL_SPACE, width: tile.w, height: tile.h + LABEL_SPACE }}
               onClick={ () => dispatch(setActiveCamera(c.id)) }>
            <span>{ c.name || `Camera ${i + 1}` } · { lensMm(c.fov, aspectRatio) } mm{ c.id === activeCamera ? ' · active' : '' }</span>
          </div>
        )
      }) }
      { mode === 'cameras' && <div className="free-view__bar">
        <span className="free-view__hint">{t("shot-generator.free-view.cameras-hint", "Click a camera to make it the active shot camera")}</span>
      </div> }
      { mode === 'free' && <FreeViewTools below={ !controlled || onAttach } /> }
      { mode === 'free' && showCompass && <Compass apiRef={ apiRef }/> }
      { mode === 'free' && <div className="free-view__bar">
        <AxisHint><span className="free-view__hint">
          <b>{t("shot-generator.free-view.hint-drag", "Drag")}</b> {t("shot-generator.free-view.hint-orbit", "orbit")} · <b>{t("shot-generator.free-view.hint-right-drag", "Right drag")}</b> {t("shot-generator.free-view.hint-pan", "pan")} · <b>{t("shot-generator.free-view.hint-wheel", "Wheel")}</b> {t("shot-generator.free-view.hint-zoom", "zoom")} · <b>F</b> {t("shot-generator.free-view.hint-focus", "focus")} · <b>W E R</b> {t("shot-generator.free-view.hint-tools", "move / rotate / scale")}
        </span></AxisHint>
        <a href="#" className="free-view__look" onClick={onToShot}>{t("shot-generator.free-view.look-through", "Look through")} { camName }</a>
        <a href="#" className="primary" onClick={onCameraHere}>{t("shot-generator.free-view.move-camera", "Move")} { camName } {t("shot-generator.free-view.here", "here")}</a>
      </div> }
    </div>
  )
}

export default connect(
  state => ({ sceneObjects: getSceneObjects(state), activeCamera: getActiveCamera(state), aspectRatio: state.aspectRatio }),
  { updateObject }
)(FreeView)
