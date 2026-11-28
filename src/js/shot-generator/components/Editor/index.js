import React, { useEffect, useRef, useMemo, useCallback, useState } from 'react'
import { Provider, connect} from 'react-redux'
import path from 'path'
import electron from 'electron'
const { ipcRenderer } = electron
const remote = require('@electron/remote')
import KeyHandler from './../KeyHandler'
import CameraPanelInspector from './../CameraPanelInspector'
import CamerasInspector from './../CamerasInspector'
import SceneManagerR3fLarge from '../../SceneManagerR3fLarge'
import SceneManagerR3fSmall from '../../SceneManagerR3fSmall'
import Toolbar from './../Toolbar'
import FatalErrorBoundary from './../FatalErrorBoundary'

import useSaveToStoryboarder from '../../hooks/use-save-to-storyboarder'
import { setMoveRenderer } from '../../utils/moveExport'
import { useExportToGltf, loadCameraModel } from '../../../hooks/use-export-to-gltf'

import useComponentSize from './../../../hooks/use-component-size'

import { Canvas } from 'react-three-fiber'

import BonesHelper from '../../../xr/src/three/BonesHelper'
import {
  getWorld,
  selectObject,
  setMainViewCamera,
  getIsSceneDirty,
  getSceneObjects,
  getSelections,
  markSaved
} from './../../../shared/reducers/shot-generator'
import { keyframesOf, scaleKeyTimes, profileOf } from '../../../shared/keyframes'

import notifications from './../../../window/notifications'
import Icon from '../Icon'
import MenuManager from '../MenuManager'
import ElementsPanel from '../ElementsPanel'
import InspectedWorld from '../InspectedWorld'
import InspectedElement from '../InspectedElement'
import MultiSelectionInspector from '../MultiSelectionInspector'
import BoardInspector from '../BoardInspector'
import MoveTemplates from '../MoveTemplates'
import { useMovePanel } from '../../utils/keyframeView'
import GuidesInspector from '../GuidesInspector'
import GuidesView from '../GuidesView'
import PanelSystem from '../PanelSystem'
import ShotHud, { HUD_HEIGHT } from '../ShotHud'
import ShotStrip from '../ShotStrip'
import ShotPreviewFrame from '../ShotPreviewFrame'
import CameraModeFrame from '../CameraModeFrame'
import RecoveryNotice from '../RecoveryNotice'
import FrameOverlay from '../FrameOverlay'
import { flush as flushRecovery } from '../../utils/recovery'
import { usePanelPrefs, showsView } from '../../utils/panelLayout'
import { useAsset } from '../../hooks/use-assets-manager'

import { useTranslation } from 'react-i18next';
import Stats from 'stats.js'

import FilepathsContext from '../../contexts/filepaths'
const {
  createUserPresetPathResolver,
  createAssetPathResolver
} = require('../../services/filepaths')

import useUIScale from '../../hooks/use-ui-scale'

const getUserPresetPath = createUserPresetPathResolver(remote.app.getPath('userData'))

const Editor = React.memo(({
  sceneObjects, selections,
  mainViewCamera, aspectRatio, board, world, storyboarderFilePath,
  setMainViewCamera, withState, store, onBeforeUnload,
}) => {
  if (!board.uid) {
    return null
  }
  const { t } = useTranslation()
  const movePanel = useMovePanel()
  const notificationsRef = useRef(null)

  const mainViewContainerRef = useRef(null)
  const [stats, setStats] = useState()
  const largeCanvasSize = useComponentSize(mainViewContainerRef)
  const [largeCanvasInfo, setLargeCanvasInfo] = useState({width: 0, height: 0})
  const { setScale, scaleBy, resizeScale } = useUIScale()

  // Right panel resize state
  const [rightPanelWidth, setRightPanelWidth] = useState(320)
  const rightPanelResizing = useRef(false)

  // Panel system: Shot Explorer runs as a view in a panel (event sg:toggle-shot-explorer, see PanelSystem)
  const panelPrefs = usePanelPrefs()
  const shotExplorerOpen = showsView(panelPrefs, 'explorer')
  const viewportAreaRef = useRef(null)
  const topdownOverlayRef = useRef(null)

  // Left panel (scene list) resize, width kept per viewer in localStorage
  const [leftPanelWidth, setLeftPanelWidth] = useState(() => {
    try { const w = parseInt(localStorage.getItem('sg-left-panel-width'), 10); if (w >= 180 && w <= 480) return w } catch (e) {}
    return 240
  })
  const onLeftPanelResizeStart = useCallback((e) => {
    e.preventDefault()
    const startX = e.clientX
    const startWidth = leftPanelWidth
    let last = startWidth
    document.body.classList.add('is-col-resizing')
    const onMouseMove = (e) => {
      last = Math.min(480, Math.max(180, startWidth + e.clientX - startX))
      setLeftPanelWidth(last)
    }
    const onMouseUp = () => {
      document.body.classList.remove('is-col-resizing')
      try { localStorage.setItem('sg-left-panel-width', String(last)) } catch (e) {}
      document.removeEventListener('mousemove', onMouseMove)
      document.removeEventListener('mouseup', onMouseUp)
    }
    document.addEventListener('mousemove', onMouseMove)
    document.addEventListener('mouseup', onMouseUp)
  }, [leftPanelWidth])

  const onRightPanelResizeStart = useCallback((e) => {
    e.preventDefault()
    rightPanelResizing.current = true
    const startX = e.clientX
    const startWidth = rightPanelWidth

    const onMouseMove = (e) => {
      if (!rightPanelResizing.current) return
      const delta = startX - e.clientX
      const newWidth = Math.min(600, Math.max(200, startWidth + delta))
      setRightPanelWidth(newWidth)
    }
    const onMouseUp = () => {
      rightPanelResizing.current = false
      document.removeEventListener('mousemove', onMouseMove)
      document.removeEventListener('mouseup', onMouseUp)
    }
    document.addEventListener('mousemove', onMouseMove)
    document.addEventListener('mouseup', onMouseUp)
  }, [rightPanelWidth])

  const toggleStats = (event, value) => {
    if (!stats) {
      let newStats
      newStats = new Stats()
      newStats.showPanel(0)
      document.body.appendChild( newStats.dom )
      newStats.dom.style.top = "7px"
      newStats.dom.style.left = "460px"
      setStats(newStats)
    } else {
      document.body.removeChild( stats.dom )
      setStats(undefined)
      }
  }

  useEffect(() => {
    loadCameraModel()
  }, [])

  useEffect(() => {
    remote.getCurrentWindow().on('resize', resizeScale)
    ipcRenderer.on('shot-generator:menu:view:fps-meter', toggleStats)
    ipcRenderer.on('shot-generator:menu:view:scale-ui-by', scaleBy)
    ipcRenderer.on('shot-generator:menu:view:scale-ui-reset', setScale)
    return () => {
      remote.getCurrentWindow().off('resize', resizeScale)
      ipcRenderer.off('shot-generator:menu:view:fps-meter', toggleStats)
      ipcRenderer.off('shot-generator:menu:view:scale-ui-by', scaleBy)
      ipcRenderer.off('shot-generator:menu:view:scale-ui-reset', setScale)
    }
  }, [])


  /** Resources loading end */
  useEffect(() => {
    if (notificationsRef.current) {
      notifications.init(notificationsRef.current, true)
    }
  }, [notificationsRef.current])

  useEffect(() => {
    window.addEventListener('beforeunload', onBeforeUnload)
    return function cleanup () {
      window.removeEventListener('beforeunload', onBeforeUnload)
    }
  }, [onBeforeUnload])

  const guidesDimensions = useMemo(() => {
    return {
      width: Math.ceil((largeCanvasSize.width || window.innerWidth)),
      height: Math.ceil((largeCanvasSize.width  || window.innerWidth) / aspectRatio)
    }
  }, [largeCanvasSize.width, largeCanvasSize.height, aspectRatio])

  const onSwapCameraViewsClick = useCallback((event) => {
    event.preventDefault()
    setMainViewCamera(mainViewCamera === 'ortho' ? 'live' : 'ortho')
    selectObject(null)
  }, [mainViewCamera])
  
  const {asset} = useAsset(path.join(window.__dirname, 'data', 'shot-generator', 'dummies', 'bone.glb'))
  const boneGltf = asset
  useMemo(() => {
    if(!boneGltf) return
    const mesh = boneGltf.scene.children.find(child => child.isMesh)
    if(mesh)
        BonesHelper.getInstance(mesh)
  }, [boneGltf])

  useMemo(() => {
    if(!largeCanvasSize.width || !largeCanvasSize.height || !aspectRatio) return
    let width = Math.ceil(largeCanvasSize.width)
    // assign a target height, based on scene aspect ratio
    let height = Math.ceil(width / aspectRatio)

    // leave room below the image for the image info HUD
    const availableHeight = Math.max(1, largeCanvasSize.height - HUD_HEIGHT)
    if (height > availableHeight) {
      height = Math.ceil(availableHeight)
      width = Math.ceil(height * aspectRatio)
    }
    setLargeCanvasInfo({width, height})
  }, [largeCanvasSize.width, largeCanvasSize.height, aspectRatio])

  const [mainCanvasData, setMainCanvasData] = useState({})
  const largeCanvasData = useRef({})
  const setLargeCanvasData = (camera, scene, gl) => {
    largeCanvasData.current.camera = camera
    largeCanvasData.current.scene = scene
    largeCanvasData.current.gl = gl
    setMainCanvasData(largeCanvasData.current)
  }

  const smallCanvasData = useRef({})
  const setSmallCanvasData = (camera, scene, gl) => {
    smallCanvasData.current.camera = camera
    smallCanvasData.current.scene = scene
    smallCanvasData.current.gl = gl
  }

  const { insertNewShot, saveCurrentShot, refreshCameraMove, renderMoveFrames } = useSaveToStoryboarder(
    largeCanvasData, smallCanvasData, aspectRatio, world.shadingMode, world.backgroundColor
  )
  // export at a higher size: windows/shot-generator/window.js renders the moves through this
  useEffect(() => {
    setMoveRenderer(renderMoveFrames)
    return () => setMoveRenderer(null)
  }, [renderMoveFrames])
  // Main window retimed the keys of this board (or only changed its end): same keys here, new move sheet
  useEffect(() => {
    const onChanged = (event, { uid, factor }) => {
      const state = store.getState()
      if (!state.board || state.board.uid !== uid) return
      if (factor != null && isFinite(factor) && factor > 0 && Math.abs(factor - 1) > 1e-6) {
        const wasDirty = getIsSceneDirty(state)
        Object.values(getSceneObjects(state)).forEach(o => {
          if (profileOf(o) && keyframesOf(o).length) {
            // merged into the last undo step: Ctrl+Z here must not bring back the old timing
            store.dispatch({ type: 'UPDATE_OBJECT', payload: { id: o.id, keyframes: scaleKeyTimes(o.keyframes, factor) }, meta: { mergeHistory: true } })
          }
        })
        if (!wasDirty) store.dispatch(markSaved()) // the main window already has these keys
      }
      setTimeout(refreshCameraMove, 0)
    }
    ipcRenderer.on('shot-generator:camera-move-changed', onChanged)
    return () => ipcRenderer.removeListener('shot-generator:camera-move-changed', onChanged)
  }, [refreshCameraMove])
  // Board opened with an outdated move sheet: render a new one once the scene has loaded
  useEffect(() => {
    if (!board.cameraMoveStale) return
    const uid = board.uid
    let cancelled = false
    let timer
    const tryRefresh = () => {
      if (cancelled) return
      const state = store.getState()
      if (!state.board || state.board.uid !== uid) return
      const loading = Object.values(state.attachments || {}).some(a => a.status === 'Loading' || a.status === 'NotAsked')
      if (loading || !largeCanvasData.current.scene) { timer = setTimeout(tryRefresh, 500); return }
      // models are loaded; give the scene a moment to build them
      timer = setTimeout(() => { if (!cancelled) refreshCameraMove() }, 1000)
    }
    timer = setTimeout(tryRefresh, 1000)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [board.uid, board.cameraMoveStale])
  useEffect(() => {
    ipcRenderer.on('requestSaveShot', saveCurrentShot)
    return () => ipcRenderer.removeListener('requestSaveShot', saveCurrentShot)
  }, [saveCurrentShot])
  useEffect(() => {
    ipcRenderer.on('requestInsertShot', insertNewShot)
    return () => ipcRenderer.removeListener('requestInsertShot', insertNewShot)
  }, [insertNewShot])

  useExportToGltf( mainCanvasData.scene, withState)

  const filepathsState = useMemo(
    () => ({
      getAssetPath: createAssetPathResolver(window.__dirname, storyboarderFilePath),
      getUserPresetPath
    }),
    [window.__dirname, storyboarderFilePath]
  )

  return (
    <FilepathsContext.Provider value={filepathsState}>
      <FatalErrorBoundary key={board.uid}>
        <div id="root">
          <Toolbar
            withState={withState}
            ipcRenderer={ipcRenderer}
            notifications={notifications}
          />
          <div id="sg-main">

            {/* ─── LEFT PANEL: Scene Tree ─── */}
            <div id="panel-left" style={{ width: leftPanelWidth }}>
              <div
                className="panel-resize-handle panel-resize-handle--right"
                title="Drag to resize"
                onMouseDown={onLeftPanelResizeStart}
              />
              <div id="elements">
                <ElementsPanel/>
              </div>
            </div>

            {/* ─── CENTER: Viewport(s) ─── */}
            <div className="column fill">
              <div id="viewport-area" ref={ viewportAreaRef }>
                {/* Top-down mini view (overlay) */}
                <div id="topdown-overlay" ref={ topdownOverlayRef }>
                  <Canvas
                    key="top-down-canvas"
                    id="top-down-canvas"
                    tabIndex={0}
                    gl2={true}
                    orthographic={ true }
                    updateDefaultCamera={ false }
                    noEvents={ true }>
                    <Provider store={ store }>
                      <SceneManagerR3fSmall
                        renderData={ mainViewCamera === "live" ? null : largeCanvasData.current }
                        mainRenderData={ mainViewCamera === "live" ? largeCanvasData.current : smallCanvasData.current }
                        setSmallCanvasData={ setSmallCanvasData }
                        mainViewCamera={mainViewCamera}
                        />
                    </Provider>
                  </Canvas>
                  <div className="topdown__controls">
                    <div className="row"/>
                    <div className="row">
                      <a href="#" onClick={onSwapCameraViewsClick}>
                        <Icon src="icon-camera-view-expand"/>
                      </a>
                    </div>
                  </div>
                </div>

                <PanelSystem store={ store } sourceData={ largeCanvasData } overlayRef={ topdownOverlayRef }>
                {/* Main camera view */}
                <div id="camera-view" ref={ mainViewContainerRef }>
                  <div id="camera-view-view" style={{ width: largeCanvasInfo.width, height: largeCanvasInfo.height }}>
                      <Canvas
                      tabIndex={ 1 }
                      key="camera-canvas"
                      id="camera-canvas"
                      gl2={true}
                      updateDefaultCamera={ true }
                      noEvents={ true }>
                        <Provider store={ store }>
                          <FilepathsContext.Provider value={filepathsState}>
                            <SceneManagerR3fLarge
                              renderData={ mainViewCamera === "live" ? null : smallCanvasData.current }
                              setLargeCanvasData= { setLargeCanvasData }
                              mainViewCamera={mainViewCamera}
                              stats={stats}
                              />
                          </FilepathsContext.Provider>
                        </Provider>
                      </Canvas>
                      <GuidesView
                        dimensions={guidesDimensions}
                      />
                      <ShotPreviewFrame/>
                      <FrameOverlay width={ largeCanvasInfo.width } height={ largeCanvasInfo.height }/>
                  </div>
                  <ShotHud width={ largeCanvasInfo.width }/>
                  <CameraModeFrame/>
                </div>
                </PanelSystem>
              </div>

              {/* ─── SHOT STRIP: boards of the project ─── */}
              <ShotStrip/>

              {/* ─── BOTTOM BAR: Scrubber ─── */}
              <div id="bottom-bar">
                <BoardInspector/>
              </div>
            </div>

            {/* ─── RIGHT PANEL: Properties ─── */}
            <div id="panel-right" style={{ width: rightPanelWidth }}>
              <div
                className="panel-resize-handle"
                onMouseDown={onRightPanelResizeStart}
              />
              { movePanel.open
                ? <div className="panel-right-content is-fixed"><MoveTemplates/></div>
                : <div className={ 'panel-right-content' + (selections.length === 1 && sceneObjects[selections[0]] && sceneObjects[selections[0]].type === 'camera' ? '' : ' is-fixed') }>
                <div className="panel-right-inspector">
                  {(() => {
                    const selected = selections[0]
                    const sceneObject = selected ? sceneObjects[selected] : null
                    const kind = sceneObject ? sceneObject.type : null
                    const isGroup = sceneObject && sceneObject.type === 'group'
                    const selectedCount = isGroup ? (sceneObject.children || []).length + 1 : selections.length
                    if (selectedCount > 1) return <MultiSelectionInspector/>
                    if (kind === 'camera') return null // handled by CameraPanelInspector
                    if (kind && sceneObject) return <InspectedElement/>
                    return <InspectedWorld/>
                  })()}
                </div>
                {/* Camera settings (focal length etc.) only when a camera is selected – confusing otherwise */}
                { selections.length === 1 && sceneObjects[selections[0]] && sceneObjects[selections[0]].type === 'camera' && <React.Fragment>
                  <div className="panel-right-divider"/>
                  <div className="panel-right-section">
                    <CameraPanelInspector/>
                  </div>
                </React.Fragment> }
                <div className="panel-right-section">
                  <a href="#" className={ 'shot-explorer-open' + (shotExplorerOpen ? ' active' : '') }
                     onClick={ e => { e.preventDefault(); window.dispatchEvent(new Event('sg:toggle-shot-explorer')) } }>
                    { t("shot-generator.shot-explorer.open", "Shot Explorer – shot suggestions") }
                  </a>
                  <CamerasInspector/>
                  { selections.length > 0 && !(selections.length === 1 && sceneObjects[selections[0]] && sceneObjects[selections[0]].type === 'camera') && <GuidesInspector/> /* without a selection, Guides is in the World inspector */ }
                </div>
              </div> }
            </div>

          </div>
        </div>
        <KeyHandler/>
        <MenuManager t={ t }/>

        <div
          className="notifications"
          ref={notificationsRef}
        />
        <RecoveryNotice/>
      </FatalErrorBoundary>
    </FilepathsContext.Provider>
  )
})

const withState = (fn) => (dispatch, getState) => fn(dispatch, getState())
export default connect(
  (state) => ({
    mainViewCamera: state.mainViewCamera,
    aspectRatio: state.aspectRatio,
    board: state.board,
    world: getWorld(state),
    storyboarderFilePath: state.meta.storyboarderFilePath,
    sceneObjects: getSceneObjects(state),
    selections: getSelections(state)
  }),
  {
    withState,
    setMainViewCamera,
    selectObject,
    onBeforeUnload: event => (dispatch, getState) => {
      // window closes (also after "Yes"): save the unsaved state for recovery
      flushRecovery(getState())
      if (getIsSceneDirty(getState())) {
        // pass electron-specific flag
        // to trigger `will-prevent-unload` on BrowserWindow
        event.returnValue = false
      }
    }
  }
)(Editor)
