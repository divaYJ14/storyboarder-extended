import { useRef, useEffect, useCallback, useMemo } from 'react'
import { useDispatch } from 'react-redux'
import { ipcRenderer } from 'electron'

import { 
  getSerializedState,
  getWorld,

  selectObject,
  markSaved,
} from '../../shared/reducers/shot-generator'
import { ShadingType } from '../../vendor/shading-effects/ShadingType'

import { SHOT_LAYERS } from '../utils/ShotLayers'
import useShadingEffect from '../hooks/use-shading-effect'
import { buildShotMeta } from '../utils/shotMeta'
import { keyframesOf, shotLengthOf, poseAt, poseOf, animatedObjects } from '../../shared/keyframes'
import { renderAnimAt, clearAnimOverride } from '../utils/animClock'
import { layoutCameraMoveSheet, presetPixels } from '../../shared/camera-move-sheet'
import log from '../../shared/storyboarder-electron-log'
import { renderFxAt, clearFxOverride } from '../utils/fxClock'

// pixel count of the preview quality preset (prefs cameraMovePreviewQuality, default 800x450)
const previewPixels = () => {
  try {
    return presetPixels(require('@electron/remote').require('./prefs').getPrefs('camera-move').cameraMovePreviewQuality)
  } catch (err) {
    log.warn('Camera move preview: could not read the quality preference, using 800x450', err)
    return presetPixels()
  }
}

const renderAll = (
  shotRenderer, cameraPlotRenderer,
  largeCanvasData, smallCanvasData,
  shotSize, cameraPlotSize,
  aspectRatio
) => {
  shotRenderer.current.setSize(shotSize.width, shotSize.height)
  renderShot(
    shotRenderer.current,
    largeCanvasData.current.scene,
    largeCanvasData.current.camera,
    { size: shotSize, aspectRatio }
  )
  let shotImageDataUrl = shotRenderer.current.domElement.toDataURL()

  cameraPlotRenderer.current.setSize(cameraPlotSize.width, cameraPlotSize.height)
  renderCameraPlot(
    cameraPlotRenderer.current,
    smallCanvasData.current.scene,
    smallCanvasData.current.camera,
    { size: cameraPlotSize }
  )
  let cameraPlotImageDataUrl = cameraPlotRenderer.current.domElement.toDataURL()

  return {
    shotImageDataUrl,
    cameraPlotImageDataUrl
  }
}

const setCameraAspectFromRendererSize = (renderer, camera) => {
  let size = renderer.getSize(new THREE.Vector2())
  camera.aspect = size.width / size.height
}

const renderShot = (renderer, scene, originalCamera) => {
  let camera = originalCamera.clone()

  camera.layers.set(SHOT_LAYERS)

  setCameraAspectFromRendererSize(renderer, camera)
  camera.updateProjectionMatrix()

  renderer.render(scene, camera)
}

const renderCameraPlot = (renderer, scene, originalCamera) => {
  let camera = originalCamera.clone()

  camera.left = camera.bottom
  camera.right = camera.top
  // Camera plot in the board: labels in world size as before, not in screen pixels
  delete camera.userData.labelPx

  setCameraAspectFromRendererSize(renderer, camera)
  camera.updateProjectionMatrix()

  // Camera plot stays light as before (board/PDF): turn off the top view's dark ground and grid only for this image
  const background = scene.background
  const grid = scene.getObjectByName('top-view-grid')
  const gridVisible = grid ? grid.visible : false
  scene.background = new THREE.Color('#FFFFFF')
  if (grid) grid.visible = false
  try {
    renderer.render(scene, camera)
  } finally {
    scene.background = background
    if (grid) grid.visible = gridVisible
  }
}

// Camera move (stage 1b, "precompute the images"): if the active camera has more than one keyframe,
// render the move from the shot camera frame by frame (same shading as the board image) into one
// JPEG sprite sheet (several files for long moves). The main window plays it in the animatic instead of the still image.
// Returns { dataUrls, dataUrl, fps, frames, cols, width, height, perPart, parts, duration } or null.
const renderCameraMove = (renderer, scene, originalCamera, state, aspectRatio) => {
  const present = state.undoable.present
  const cam = present.sceneObjects[present.activeCamera]
  const keys = keyframesOf(cam)
  // a move = keyed camera and/or keyed characters/objects (then from the still camera)
  const animated = animatedObjects(present.sceneObjects).some(o => o.type !== 'camera')
  if (!cam || (keys.length < 2 && !animated)) return null
  const still = poseOf(cam)

  const duration = shotLengthOf(state.board) // s
  const layout = layoutCameraMoveSheet(duration, aspectRatio, previewPixels())
  const { fps, frames, cols, width, height, perPart, parts } = layout

  // one canvas, refilled per file (part): frames of part k go to file k (see shared/camera-move-sheet.js)
  const sheet = document.createElement('canvas')
  const ctx = sheet.getContext('2d')
  const dataUrls = []
  const startPart = k => {
    const n = Math.min(perPart, frames - k * perPart)
    sheet.width = cols * width
    sheet.height = Math.ceil(n / cols) * height
    ctx.fillStyle = 'black'
    ctx.fillRect(0, 0, sheet.width, sheet.height)
  }

  const camera = originalCamera.clone()
  camera.layers.set(SHOT_LAYERS)
  renderer.setSize(width, height)
  try {
  for (let i = 0; i < frames; i++) {
    const local = i % perPart
    if (local === 0) startPart(i / perPart)
    const pose = keys.length ? poseAt(keys, i / fps) : still
    // effects (bullet impact) and keyed characters/objects at this frame's scene time
    renderFxAt(i / fps)
    renderAnimAt(present.sceneObjects, i / fps)
    camera.position.set(pose.x, pose.z, pose.y)
    camera.rotation.set(pose.tilt, pose.rotation, pose.roll, 'YXZ')
    camera.fov = pose.fov
    camera.aspect = width / height
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld(true)
    renderer.render(scene, camera)
    // draw in the same task as the render (the WebGL drawing buffer is not preserved)
    ctx.drawImage(renderer.domElement, (local % cols) * width, Math.floor(local / cols) * height, width, height)
    if (local === perPart - 1 || i === frames - 1) dataUrls.push(sheet.toDataURL('image/jpeg', 0.78))
  }
  } finally { clearFxOverride(); clearAnimOverride() }
  sheet.width = sheet.height = 1

  return {
    // dataUrls[k] = file of part k; dataUrl = part 0 (older receivers)
    dataUrls,
    dataUrl: dataUrls[0],
    fps, frames, cols, width, height, perPart, parts,
    duration: Math.round(duration * 1000)
  }
}

// Camera move for an export (higher size or frame rate than the stored sheet): renders the move of the
// active camera frame by frame at width x height and writes one JPEG per frame into dir
// (<prefix>-0000.jpg ...). The stored sheet of the board stays as it is.
// Returns { fps, frames, width, height, files } or null (no move).
const renderCameraMoveFrames = (renderer, scene, originalCamera, state, { width, height, fps, dir, prefix, quality = 0.92 }) => {
  const fs = require('fs')
  const path = require('path')
  const present = state.undoable.present
  const cam = present.sceneObjects[present.activeCamera]
  const keys = keyframesOf(cam)
  // a move = keyed camera and/or keyed characters/objects (then from the still camera)
  const animated = animatedObjects(present.sceneObjects).some(o => o.type !== 'camera')
  if (!cam || (keys.length < 2 && !animated)) return null
  const still = poseOf(cam)

  const duration = shotLengthOf(state.board) // s
  const frames = Math.max(1, Math.round(duration * fps))
  const camera = originalCamera.clone()
  camera.layers.set(SHOT_LAYERS)
  renderer.setSize(width, height)
  const files = []
  try {
  for (let i = 0; i < frames; i++) {
    const pose = keys.length ? poseAt(keys, i / fps) : still
    // effects (bullet impact) and keyed characters/objects at this frame's scene time
    renderFxAt(i / fps)
    renderAnimAt(present.sceneObjects, i / fps)
    camera.position.set(pose.x, pose.z, pose.y)
    camera.rotation.set(pose.tilt, pose.rotation, pose.roll, 'YXZ')
    camera.fov = pose.fov
    camera.aspect = width / height
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld(true)
    renderer.render(scene, camera)
    // read in the same task as the render (the WebGL drawing buffer is not preserved)
    const data = renderer.domElement.toDataURL('image/jpeg', quality).replace(/^data:image\/\w+;base64,/, '')
    const file = path.join(dir, `${prefix}-${String(i).padStart(4, '0')}.jpg`)
    fs.writeFileSync(file, data, 'base64')
    files.push(file)
  }
  } finally { clearFxOverride(); clearAnimOverride() }
  return { fps, frames, width, height, files }
}

const saveCurrentShot = (shotRenderer, cameraPlotRenderer, largeCanvasData, smallCanvasData, shotSize, cameraPlotSize, aspectRatio) => (dispatch, getState) => {
  let state = getState()

  // de-select objects so they don't show in the saved image
  dispatch(selectObject(null))

  // HACK slight delay to allow for re-render after the above changes
  setTimeout(() => {
    const { shotImageDataUrl, cameraPlotImageDataUrl } = renderAll(
      shotRenderer, cameraPlotRenderer,
      largeCanvasData, smallCanvasData,
      shotSize, cameraPlotSize,
      aspectRatio
    )

    let data = getSerializedState(state)
    // Description of the camera choice for the board (not part of the scene state, doesn't affect the dirty check)
    let shotMeta = buildShotMeta(state)
    if (shotMeta) data = { ...data, shotMeta }
    let currentBoard = state.board
    let uid = currentBoard.uid

    let cameraMove = null
    try {
      cameraMove = renderCameraMove(
        shotRenderer.current, largeCanvasData.current.scene, largeCanvasData.current.camera, state, aspectRatio
      )
    } catch (err) {
      console.error('Could not render the camera move', err)
      log.error(`Could not render the camera move (board ${state.board && state.board.uid})`, err)
    }

    ipcRenderer.send('saveShot', {
      uid,
      data,
      images: {
        camera: shotImageDataUrl,
        plot: cameraPlotImageDataUrl,
        cameraMove
      }
    })

    dispatch(markSaved())
  }, 0)
}

const insertNewShot = (shotRenderer, cameraPlotRenderer, largeCanvasData, smallCanvasData, shotSize, cameraPlotSize, aspectRatio) => (dispatch, getState) => {
  let state = getState()

  // de-select objects so they don't show in the saved image
  dispatch(selectObject(null))

  // HACK slight delay to allow for re-render after the above changes
  setTimeout(() => {
    // mark as saved, to avoid a prompt that the scene is dirty when the scene reloads
    dispatch(markSaved())

    const { shotImageDataUrl, cameraPlotImageDataUrl } = renderAll(
      shotRenderer, cameraPlotRenderer,
      largeCanvasData, smallCanvasData,
      shotSize, cameraPlotSize,
      aspectRatio
    )

    let data = getSerializedState(state)
    let shotMeta = buildShotMeta(state)
    if (shotMeta) data = { ...data, shotMeta }
    let currentBoard = state.board

    // camera move precomputed like "Save to Board" (the new board takes over the shot length)
    let cameraMove = null
    try {
      cameraMove = renderCameraMove(
        shotRenderer.current, largeCanvasData.current.scene, largeCanvasData.current.camera, state, aspectRatio
      )
    } catch (err) {
      console.error('Could not render the camera move', err)
      log.error(`Could not render the camera move (board ${state.board && state.board.uid})`, err)
    }

    ipcRenderer.send('insertShot', {
      data,
      currentBoard,
      images: {
        camera: shotImageDataUrl,
        plot: cameraPlotImageDataUrl,
        cameraMove
      }
    })
  }, 0)
}

// Only the camera move sheet again (it was outdated: board duration or key times changed elsewhere)
const refreshCameraMove = (shotRenderer, largeCanvasData, aspectRatio) => (dispatch, getState) => {
  const state = getState()
  if (!largeCanvasData.current.scene || !state.board || !state.board.uid) return
  let cameraMove = null
  try {
    cameraMove = renderCameraMove(
      shotRenderer.current, largeCanvasData.current.scene, largeCanvasData.current.camera, state, aspectRatio
    )
  } catch (err) {
    console.error('Could not render the camera move', err)
    log.error(`Could not render the camera move (board ${state.board && state.board.uid})`, err)
  }
  if (cameraMove) ipcRenderer.send('saveCameraMove', { uid: state.board.uid, cameraMove })
}

const useSaveToStoryboarder = (largeCanvasData, smallCanvasData, aspectRatio, shadingMode, backgroundColor) => {
  const dispatch = useDispatch()

  const imageRenderer = useRef()
  if (!imageRenderer.current) imageRenderer.current = new THREE.WebGLRenderer({ antialias: true })
  useEffect(() => {
    return () => {
      if (imageRenderer.current) imageRenderer.current = null
    }
  }, [])

  const shotSize = useMemo(() => new THREE.Vector2(Math.ceil(aspectRatio * 900), 900), [aspectRatio])
  const cameraPlotSize = useMemo(() => new THREE.Vector2(900, 900), [])

  const shotRenderer = useShadingEffect(imageRenderer.current, shadingMode, backgroundColor)
  const cameraPlotRenderer = useShadingEffect(imageRenderer.current, ShadingType.Outline, backgroundColor)

  const saveCurrentShotCb = useCallback(
    () => dispatch(
      saveCurrentShot(shotRenderer, cameraPlotRenderer, largeCanvasData, smallCanvasData, shotSize, cameraPlotSize, aspectRatio)
    ),
    []
  )

  const insertNewShotCb = useCallback(
    () => dispatch(
      insertNewShot(shotRenderer, cameraPlotRenderer, largeCanvasData, smallCanvasData, shotSize, cameraPlotSize, aspectRatio)
    ),
    []
  )

  const refreshCameraMoveCb = useCallback(
    () => dispatch(refreshCameraMove(shotRenderer, largeCanvasData, aspectRatio)),
    []
  )

  // export: render the move of the loaded board at the export size (see renderCameraMoveFrames)
  const renderMoveFramesCb = useCallback(
    opts => dispatch((_, getState) => {
      if (!largeCanvasData.current.scene) return null
      return renderCameraMoveFrames(
        shotRenderer.current, largeCanvasData.current.scene, largeCanvasData.current.camera, getState(), opts
      )
    }),
    []
  )

  return {
    saveCurrentShot: saveCurrentShotCb,
    insertNewShot: insertNewShotCb,
    refreshCameraMove: refreshCameraMoveCb,
    renderMoveFrames: renderMoveFramesCb
  }
}

export default useSaveToStoryboarder
