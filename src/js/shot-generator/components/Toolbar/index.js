import { connect } from 'react-redux'
import React, { useMemo, useRef, useCallback, useEffect, useState }  from 'react'
import {
  // action creators
  selectObject,
  undoGroupStart,
  undoGroupEnd,
  setActiveCamera,

  // selectors
  getWorld,
  getSceneObjects,
  getActiveCamera
} from '../../../shared/reducers/shot-generator'

import SceneObjectCreators from '../../../shared/actions/scene-object-creators'
import { ARROW_PRESETS } from '../../utils/arrowPresets'

import LineIcon from '../LineIcon'
import useTooltip from '../../../hooks/use-tooltip'

import {useServerConnect, SERVER_STATUS} from '../../../services/server'

import { useTranslation } from 'react-i18next'
import { useInsertImage } from '../../hooks/use-insert-image'
import { LAYOUTS, LAYOUT_ORDER, usePanelPrefs, setLayout } from '../../utils/panelLayout'
import { startFxPlacement, cancelFxPlacement, useFxPlacing } from '../../utils/fxPlacement'
// Bullet impact is hidden from the add bar for now; flip to bring the button back
const SHOW_IMPACT_BUTTON = false
import { getSceneTime } from '../../utils/keyframeView'
// because webpack
const { shell } = require('electron')

// TODO DRY
const preventDefault = (fn, ...args) => e => {
  e.preventDefault()
  fn(e, ...args)
}

const Toolbar = connect(
    state => ({
      room: getWorld(state).room,
      server: state.server,
      board: state.board
    }),
    {
      selectObject,
      undoGroupStart,
      undoGroupEnd,
      setActiveCamera,

      createCamera: SceneObjectCreators.createCamera,
      createModelObject: SceneObjectCreators.createModelObject,
      createCharacter: SceneObjectCreators.createCharacter,
      createLight: SceneObjectCreators.createLight,
      createVolume: SceneObjectCreators.createVolume,
      createImage: SceneObjectCreators.createImage,
      createArrow: SceneObjectCreators.createArrow,
      createImpact: SceneObjectCreators.createImpact
    }
)(
  React.memo(({
    // redux state
    room,
    server,
    board,

    // action creators
    selectObject,
    undoGroupStart,
    undoGroupEnd,
    setActiveCamera,

    createCamera,
    createModelObject,
    createCharacter,
    createLight,
    createVolume,
    createImage,
    createArrow,
    createImpact,

    // props
    ipcRenderer,
    withState,

    notifications
  }) => {

    let cameraState = null
    let camera = useRef(null)
    let { t } = useTranslation()

    const roomObject3dFactory = ({ width, height, length }) => {
      let geometry = new THREE.BoxBufferGeometry(
        width,
        height,
        length
      )
      let material = new THREE.MeshBasicMaterial( { color: 0xff0000, side: THREE.BackSide } )
      let mesh = new THREE.Mesh(geometry, material)
      return mesh
    }

    const roomObject3d = useMemo(
      () => roomObject3dFactory(room),
      [room]
    )

    const initializeImage = (id, imagePath = "") => {
      initCamera()
      undoGroupStart()
      createImage(id, camera.current, room.visible && roomObject3d, imagePath)
      selectObject(id)
      undoGroupEnd()
    }

    const { dragOver, imageDrop, createImageFromClipboard } = useInsertImage(initializeImage)

    useEffect(() => {
      window.addEventListener('paste', createImageFromClipboard, false)
      window.addEventListener('drop', imageDrop, false) 
      window.addEventListener('dragover', dragOver, false); 
      return () => {
        window.removeEventListener('dragover', dragOver); 
        window.removeEventListener('drop', imageDrop)
        window.removeEventListener('paste', createImageFromClipboard)
      }
    }, [])
  

    const initCamera = () => {
      withState((dispatch, state) => {
        cameraState = getSceneObjects(state)[getActiveCamera(state)]
      })

      if(camera.current === null) {
        camera.current = new THREE.PerspectiveCamera(cameraState.fov)
      } else {
        camera.current.fov = cameraState
        camera.current.updateProjectionMatrix()
      }
      camera.current.position.set(cameraState.x, cameraState.z, cameraState.y)
      camera.current.rotation.set(cameraState.tilt, cameraState.rotation, cameraState.roll)
      camera.current.updateMatrixWorld(true)
    }

    const onCreateCameraClick = () => {
      let id = THREE.Math.generateUUID()

      initCamera()
      undoGroupStart()
      createCamera(id, cameraState, camera.current)
      selectObject(id)
      setActiveCamera(id)
      undoGroupEnd()
    }

    const onCreateObjectClick = () => {
      let id = THREE.Math.generateUUID()
      initCamera()
      undoGroupStart()
      createModelObject(id, camera.current, room.visible && roomObject3d)
      selectObject(id)
      undoGroupEnd()
    }

    const onCreateCharacterClick = () => {
      let id = THREE.Math.generateUUID()
      initCamera()
      undoGroupStart()
      createCharacter(id, camera.current, room.visible && roomObject3d)
      selectObject(id)
      undoGroupEnd()
    }

    const onCreateLightClick = () => {
      let id = THREE.Math.generateUUID()
      initCamera()
      undoGroupStart()
      createLight(id, camera.current, room.visible && roomObject3d)
      selectObject(id)
      undoGroupEnd()
    }

    const onCreateVolumeClick = () => {
      let id = THREE.Math.generateUUID()
      initCamera()
      undoGroupStart()
      createVolume(id, camera.current, room.visible && roomObject3d)
      selectObject(id)
      undoGroupEnd()
    }

    const onCreateImageClick = () => {
      let id = THREE.Math.generateUUID()
      initializeImage(id)
    }

    const [arrowMenuOpen, setArrowMenuOpen] = useState(false)
    useEffect(() => {
      if (!arrowMenuOpen) return
      const close = () => setArrowMenuOpen(false)
      window.addEventListener('pointerdown', close)
      return () => window.removeEventListener('pointerdown', close)
    }, [arrowMenuOpen])

    const onCreateArrowClick = (presetKey) => {
      let id = THREE.Math.generateUUID()
      let anchor = null
      initCamera()
      // place character arrows at the selected character
      withState((dispatch, state) => {
        const sceneObjects = getSceneObjects(state)
        const selected = (state.undoable.present.selections || []).map(sid => sceneObjects[sid]).filter(Boolean)
        const character = selected.find(o => o.type === 'character')
        if (character) anchor = { x: character.x, y: character.y }
      })
      undoGroupStart()
      createArrow(id, camera.current, room.visible && roomObject3d, presetKey, anchor)
      selectObject(id)
      undoGroupEnd()
      setArrowMenuOpen(false)
    }



    // Bullet impact: next click on a surface (shot view or free view) places it there.
    // Starts 0.5 s before the current scene time, so the playhead shows the cloud right away.
    const fxPlacing = useFxPlacing()
    const onCreateImpactClick = () => {
      if (fxPlacing) { cancelFxPlacement(); return }
      startFxPlacement(hit => {
        let id = THREE.Math.generateUUID()
        initCamera()
        const startTime = Math.round(((getSceneTime() || 0) - 0.5) * 100) / 100
        undoGroupStart()
        createImpact(id, camera.current, room.visible && roomObject3d, hit, startTime)
        selectObject(id)
        undoGroupEnd()
      })
    }

    const onSaveToBoardClick = () => {
      ipcRenderer.send('shot-generator:requestSaveShot')
    }

    const onInsertNewBoardClick = () => {
      ipcRenderer.send('shot-generator:requestInsertShot')
    }

    const [serverStatus, onConnect] = useServerConnect()
    const onVRClick = useCallback(preventDefault(() => {
      console.log('SERVER CONN', serverStatus)
      if (serverStatus === SERVER_STATUS.DISABLED) {
        console.log('SERVER CONN 22')
        onConnect()
      } else if (serverStatus === SERVER_STATUS.ACTIVE) {
        notifications.notify({
          message:
            `To view, open a VR web browser to:\n` +
            `<a href="${server.xrUri}">${server.xrUri}</a>`,
          timing: 30,
          onClick: () => shell.openExternal(server.xrUri)
        })
      } else if (serverStatus === SERVER_STATUS.ERROR) {
        notifications.notify({
          message:
            `Server connection error\n` +
            `Try later`,
          timing: 30
        })
      }

    }), [serverStatus])

    useMemo(() => {
      if (serverStatus === SERVER_STATUS.ACTIVE) {
        notifications.notify({
          message:
            `${t("shot-generator.toolbar.popup.open-vr")}:\n` +
            `<a href="${server.xrUri}">${server.xrUri}</a>`,
          timing: 30,
          onClick: () => shell.openExternal(server.xrUri)
        })
      }
    }, [serverStatus])

    const VRStatusClassname = (serverStatus === SERVER_STATUS.CONNECTING) ? 'active' : null

    const cameraTooltipEvents = useTooltip(t("shot-generator.toolbar.camera.tooltip.title"), t("shot-generator.toolbar.camera.tooltip.description"), null, "bottom center")
    const objectTooltipEvents = useTooltip(t("shot-generator.toolbar.object.tooltip.title"), t("shot-generator.toolbar.object.tooltip.description"), null, "bottom center")
    const characterTooltipEvents = useTooltip(t("shot-generator.toolbar.character.tooltip.title"), t("shot-generator.toolbar.character.tooltip.description"), null, "bottom center")
    const lightTooltipEvents = useTooltip(t("shot-generator.toolbar.light.tooltip.title"), t("shot-generator.toolbar.light.tooltip.description"), null, "bottom center")
    const volumeTooltipEvents = useTooltip(t("shot-generator.toolbar.volume.tooltip.title"), t("shot-generator.toolbar.volume.tooltip.description"), null, "bottom center")
    const imageTooltipEvents = useTooltip(t("shot-generator.toolbar.image.tooltip.title"), t("shot-generator.toolbar.image.tooltip.description"), null, "bottom center")
    const arrowTooltipEvents = useTooltip(
      t("shot-generator.toolbar.arrow.tooltip.title", "Add Arrow"),
      t("shot-generator.toolbar.arrow.tooltip.description", "Movement arrow for characters or the camera. Drawn as a 3D ribbon in the scene, so perspective is always correct. Use the Inspector to change width and how much it turns toward the camera."),
      null, "bottom center")

    const impactTooltipEvents = useTooltip(
      t("shot-generator.toolbar.impact.tooltip.title", "Add bullet impact"),
      t("shot-generator.toolbar.impact.tooltip.description", "Click, then click a wall, object or the floor: hole, splinters, muzzle-bright flash and a dust cloud thrown out of the surface. Follows the timeline. Esc cancels."),
      null, "bottom center")
    const vrTooltipEvents = useTooltip(t("shot-generator.toolbar.open-in-vr.tooltip.title"), t("shot-generator.toolbar.open-in-vr.tooltip.description"), null, "bottom center")

    const saveTooltipEvents = useTooltip(t("shot-generator.toolbar.save-to-board.tooltip.title"), t("shot-generator.toolbar.save-to-board.tooltip.description"), "CommandOrControl+S", "bottom center")
    const panelPrefs = usePanelPrefs()
    // Save target: shot label of the loaded board (e.g. 1B), otherwise the board number
    const boardLabel = board && (board.shot || (board.number != null ? String(board.number) : ''))
    const insertTooltipEvents = useTooltip(t("shot-generator.toolbar.insert-as-new-board.tooltip.title"), t("shot-generator.toolbar.insert-as-new-board.tooltip.description"), "CommandOrControl+Shift+S", "bottom right")

    return (
      <div id="toolbar" key="toolbar">
        <div className="toolbar__addition row">
          <span className="toolbar__add-label">Add</span>
          <a href="#"
             onClick={preventDefault(onCreateCameraClick)}
             {...cameraTooltipEvents}>
            <LineIcon name="camera"/>
            <span>{t("shot-generator.toolbar.camera.title")}</span>
          </a>
          <a href="#"
             onClick={preventDefault(onCreateCharacterClick)}
             {...characterTooltipEvents}>
            <LineIcon name="character"/>
            <span>{t("shot-generator.toolbar.character.title")}</span>
          </a>
          <a href="#"
             onClick={preventDefault(onCreateObjectClick)}
             {...objectTooltipEvents}>
            <LineIcon name="object"/>
            <span>{t("shot-generator.toolbar.object.title")}</span>
          </a>
          <a href="#"
             onClick={preventDefault(onCreateLightClick)}
             {...lightTooltipEvents}>
            <LineIcon name="light"/>
            <span>{t("shot-generator.toolbar.light.title")}</span>
          </a>
          <a href="#"
             onClick={preventDefault(onCreateVolumeClick)}
             {...volumeTooltipEvents}>
            <LineIcon name="volume"/>
            <span>{t("shot-generator.toolbar.volume.title")}</span>
          </a>
          <a href="#"
             onClick={preventDefault(onCreateImageClick)}
             {...imageTooltipEvents}>
            <LineIcon name="image"/>
            <span>{t("shot-generator.toolbar.image.title")}</span>
          </a>
          <span className="toolbar-arrow-wrap">
            <a href="#"
               id="toolbar-add-arrow"
               className={arrowMenuOpen ? 'active' : null}
               onClick={preventDefault(() => setArrowMenuOpen(!arrowMenuOpen))}
               {...arrowTooltipEvents}>
              <LineIcon name="arrow"/>
              <span>{t("shot-generator.toolbar.arrow.title", "Arrow")} ▾</span>
            </a>
            {arrowMenuOpen && (
              <div className="arrow-menu" onPointerDown={e => e.stopPropagation()}>
                {/* Camera moves belong to the 2D layer on the board (Camera move), not as a 3D arrow */}
                {['figure'].map(kind => (
                  <React.Fragment key={kind}>
                    <div className="arrow-menu__heading">
                      {kind === 'figure' ? t("shot-generator.toolbar.arrow.figure", "Character moves") : t("shot-generator.toolbar.arrow.camera", "Camera moves")}
                    </div>
                    {Object.entries(ARROW_PRESETS).filter(([, p]) => p.kind === kind).map(([key, p]) => (
                      <a href="#" key={key} className="arrow-menu__item" data-preset={key}
                         onClick={preventDefault(() => onCreateArrowClick(key))}>
                        <span className="arrow-menu__swatch" style={{ background: p.color }}/>
                        <span>{p.label}<small>{p.description}</small></span>
                      </a>
                    ))}
                  </React.Fragment>
                ))}
              </div>
            )}
          </span>
          {/* Bullet impact: code and placement stay, but it is no longer offered in the add bar (Yannic 30.11.) */}
          {SHOW_IMPACT_BUTTON && <a href="#"
             id="toolbar-add-impact"
             className={fxPlacing ? 'active' : null}
             onClick={preventDefault(onCreateImpactClick)}
             {...impactTooltipEvents}>
            <LineIcon name="fx"/>
            <span>{fxPlacing ? t("shot-generator.toolbar.impact.placing", "Click a surface…") : t("shot-generator.toolbar.impact.title", "Bullet impact")}</span>
          </a>}
          {/* Set library: now a tab of the left column (ElementsPanel) */}
        </div>
        <div className="toolbar__layout row">
          <span className="toolbar__layout-label">Layout</span>
          { LAYOUT_ORDER.map(name => (
            <a href="#" key={name} data-layout={name}
               className={panelPrefs.layout === name ? 'active' : null}
               onClick={preventDefault(() => setLayout(name))}>{LAYOUTS[name].label}</a>
          )) }
        </div>
        <div className="toolbar__board-actions row">
          <a href="#"
            id="toolbar-shot-explorer"
            className="toolbar-shot-explorer"
            title={t("shot-generator.toolbar.shot-explorer.tooltip", "Shot suggestions for the active camera (Ctrl+J)")}
            onClick={ e => { e.preventDefault(); window.dispatchEvent(new Event('sg:toggle-shot-explorer')) } }>
            <LineIcon name="explorer"/><span>{t("shot-generator.toolbar.shot-explorer.title", "Shot Explorer")}</span><kbd className="toolbar__kbd">Ctrl+J</kbd>
          </a>
          <a href="#"
            className={VRStatusClassname}
            onClick={ onVRClick }
            {...vrTooltipEvents}>
            <LineIcon name="vr"/>
            <span>{t("shot-generator.toolbar.open-in-vr.title")}</span>
          </a>
        </div>
        <div className="toolbar__save row">
          <a href="#"
            className="toolbar__insert"
            onClick={preventDefault(onInsertNewBoardClick)}
            {...insertTooltipEvents}>
            <LineIcon name="insert"/>
            <span>{t("shot-generator.toolbar.insert-as-new-board.title")}</span>
          </a>
          <a href="#"
            className="toolbar__save-primary"
            onClick={preventDefault(onSaveToBoardClick)}
            {...saveTooltipEvents}>
            <LineIcon name="save"/>
            <span>{t("shot-generator.toolbar.save-to-board.title")}{boardLabel ? ' ' + boardLabel : ''}</span>
          </a>
        </div>
      </div>
    )
  }
))

export default Toolbar
