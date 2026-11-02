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
  getSelections
} from './../../../shared/reducers/shot-generator'

import notifications from './../../../window/notifications'
import Icon from '../Icon'
import MenuManager from '../MenuManager'
import ElementsPanel from '../ElementsPanel'
import InspectedWorld from '../InspectedWorld'
import InspectedElement from '../InspectedElement'
import MultiSelectionInspector from '../MultiSelectionInspector'
import BoardInspector from '../BoardInspector'
import GuidesInspector from '../GuidesInspector'
import GuidesView from '../GuidesView'
import FreeView from '../FreeView'
import DetachedWindow from '../FreeView/DetachedWindow'
import ShotExplorerPanel from '../ShotExplorerPanel'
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
  const notificationsRef = useRef(null)

  const mainViewContainerRef = useRef(null)
  const [stats, setStats] = useState()
  const largeCanvasSize = useComponentSize(mainViewContainerRef)
  const [largeCanvasInfo, setLargeCanvasInfo] = useState({width: 0, height: 0})
  const { setScale, scaleBy, resizeScale } = useUIScale()

  // Right panel resize state
  const [rightPanelWidth, setRightPanelWidth] = useState(320)
  const rightPanelResizing = useRef(false)

  // Freier Blick: zweiter Viewport rechts neben der Shot-Kamera (Anteil an der Viewport-Breite)
  const readPref = (key, fallback) => { try { const v = localStorage.getItem(key); return v === null ? fallback : JSON.parse(v) } catch (e) { return fallback } }
  const [freeViewOpen, setFreeViewOpen] = useState(() => readPref('sg.freeView.open', true))
  const [freeViewShare, setFreeViewShare] = useState(() => readPref('sg.freeView.share', 0.45))
  // Seitenansicht in eigenem Fenster (zweiter Monitor); bewusst nicht gespeichert
  const [freeViewDetached, setFreeViewDetached] = useState(false)
  const viewportAreaRef = useRef(null)
  // Shot Explorer als Panel unter den Viewports (Toolbar, Kamera-Bereich, Strg+J)
  const [shotExplorerOpen, setShotExplorerOpen] = useState(false)
  useEffect(() => {
    const toggle = () => setShotExplorerOpen(open => !open)
    window.addEventListener('sg:toggle-shot-explorer', toggle)
    return () => window.removeEventListener('sg:toggle-shot-explorer', toggle)
  }, [])
  useEffect(() => {
    const el = document.getElementById('toolbar-shot-explorer')
    if (el) el.classList.toggle('active', shotExplorerOpen)
  }, [shotExplorerOpen])
  useEffect(() => { try { localStorage.setItem('sg.freeView.open', JSON.stringify(freeViewOpen)) } catch (e) {} }, [freeViewOpen])
  useEffect(() => { try { localStorage.setItem('sg.freeView.share', JSON.stringify(freeViewShare)) } catch (e) {} }, [freeViewShare])

  const onFreeViewResizeStart = useCallback((e) => {
    e.preventDefault()
    const rect = viewportAreaRef.current.getBoundingClientRect()
    const onMouseMove = (e) => {
      const share = (rect.right - e.clientX) / rect.width
      setFreeViewShare(Math.min(0.75, Math.max(0.2, share)))
    }
    const onMouseUp = () => {
      document.removeEventListener('mousemove', onMouseMove)
      document.removeEventListener('mouseup', onMouseUp)
    }
    document.addEventListener('mousemove', onMouseMove)
    document.addEventListener('mouseup', onMouseUp)
  }, [])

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
    
    if (height > largeCanvasSize.height) {
      height = Math.ceil(largeCanvasSize.height)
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

  const { insertNewShot, saveCurrentShot } = useSaveToStoryboarder(
    largeCanvasData, smallCanvasData, aspectRatio, world.shadingMode, world.backgroundColor
  )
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
            <div id="panel-left">
              <div id="elements">
                <ElementsPanel/>
              </div>
            </div>

            {/* ─── CENTER: Viewport(s) ─── */}
            <div className="column fill">
              <div id="viewport-area" ref={ viewportAreaRef }>
                {/* Top-down mini view (overlay) */}
                <div id="topdown-overlay">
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
                  </div>
                  { freeViewDetached
                    ? <a href="#" className="free-view-toggle active"
                         title={ t("shot-generator.free-view.attach-title", "Put this view back next to the shot camera") }
                         onClick={ e => { e.preventDefault(); setFreeViewDetached(false) } }>
                        { t("shot-generator.free-view.detached", "⧉ Side view in own window · bring back") }
                      </a>
                    : <a href="#" className={ 'free-view-toggle' + (freeViewOpen ? ' active' : '') }
                         title={ t("shot-generator.free-view.toggle", "Free view: look around without moving the shot camera") }
                         onClick={ e => { e.preventDefault(); setFreeViewOpen(!freeViewOpen) } }>
                        { freeViewOpen ? t("shot-generator.free-view.hide", "Hide side view ✕") : t("shot-generator.free-view.show", "◧ Free view / all cameras") }
                      </a> }
                </div>

                { freeViewOpen && !freeViewDetached && <div className="free-view-resize-handle" onMouseDown={ onFreeViewResizeStart }/> }
                { freeViewOpen && !freeViewDetached && <div className="free-view-wrap" style={{ flexBasis: (freeViewShare * 100) + '%' }}>
                  <FreeView store={ store } sourceData={ largeCanvasData } onDetach={ () => setFreeViewDetached(true) }/>
                </div> }
                { freeViewDetached && <DetachedWindow name="sg-side-view" title="Shot Generator – Side view" storageKey="sg.freeView.window"
                    onClose={ () => setFreeViewDetached(false) }>
                  { win => <FreeView store={ store } sourceData={ largeCanvasData } ownerWindow={ win } onAttach={ () => setFreeViewDetached(false) }/> }
                </DetachedWindow> }
              </div>

              { shotExplorerOpen && <ShotExplorerPanel sourceData={ largeCanvasData } onClose={ () => setShotExplorerOpen(false) }/> }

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
              <div className="panel-right-content">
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
                {/* Kamera-Einstellungen (Brennweite usw.) nur, wenn eine Kamera gewaehlt ist – sonst verwirrend */}
                { selections.length === 1 && sceneObjects[selections[0]] && sceneObjects[selections[0]].type === 'camera' && <React.Fragment>
                  <div className="panel-right-divider"/>
                  <div className="panel-right-section">
                    <CameraPanelInspector/>
                  </div>
                </React.Fragment> }
                <div className="panel-right-section">
                  <a href="#" className={ 'shot-explorer-open' + (shotExplorerOpen ? ' active' : '') }
                     onClick={ e => { e.preventDefault(); setShotExplorerOpen(!shotExplorerOpen) } }>
                    ◎ { t("shot-generator.shot-explorer.open", "Shot Explorer – shot suggestions") }
                  </a>
                  <CamerasInspector/>
                  <GuidesInspector/>
                </div>
              </div>
            </div>

          </div>
        </div>
        <KeyHandler/>
        <MenuManager t={ t }/>

        <div
          className="notifications"
          ref={notificationsRef}
        />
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
      if (getIsSceneDirty(getState())) {
        // pass electron-specific flag
        // to trigger `will-prevent-unload` on BrowserWindow
        event.returnValue = false
      }
    }
  }
)(Editor)
