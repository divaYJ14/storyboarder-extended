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
import { tipProps } from '../Tip'

import {useServerConnect, SERVER_STATUS} from '../../../services/server'

import { useTranslation } from 'react-i18next'
import { useInsertImage } from '../../hooks/use-insert-image'
import { LAYOUTS, LAYOUT_ORDER, usePanelPrefs, setLayout } from '../../utils/panelLayout'
import { startFxPlacement, cancelFxPlacement, useFxPlacing } from '../../utils/fxPlacement'
import { startPlacement, cancelPlacement, usePlacing, canPlace } from '../../utils/placement'
// Bullet impact is hidden from the add bar for now; flip to bring the button back
const SHOW_IMPACT_BUTTON = false
// "Open in VR" is off for the alpha (shared/features.js)
const { VR: SHOW_VR_BUTTON } = require('../../../shared/features')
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

    // at: { x, y, rotation } from the placement preview click; without it (paste/drop) in front of the camera
    const initializeImage = (id, imagePath = "", at = null) => {
      initCamera()
      undoGroupStart()
      createImage(id, camera.current, room.visible && roomObject3d, imagePath, at)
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

    // Placement preview (utils/placement): an add button arms the mode, a ghost follows the mouse and the
    // next click places the object there (one undo step). Same button again cancels. Without a view that
    // can take the click (swapped views) it adds in front of the camera right away, as before.
    const placing = usePlacing()
    const arm = (kind, label, add, preset = null) => {
      if (placing === kind && (kind !== 'arrow' || preset === null)) { cancelPlacement(); return }
      if (!canPlace()) { add(null); return }
      startPlacement({ kind, label, preset, onPlace: at => add(at) })
    }
    const placingClass = kind => placing === kind ? 'is-placing' : null

    const addCamera = (at = null) => {
      let id = THREE.Math.generateUUID()

      initCamera()
      undoGroupStart()
      createCamera(id, cameraState, camera.current, at)
      selectObject(id)
      setActiveCamera(id)
      undoGroupEnd()
    }
    const onCreateCameraClick = () => arm('camera', 'Camera', addCamera)

    const addObject = (at = null) => {
      let id = THREE.Math.generateUUID()
      initCamera()
      undoGroupStart()
      createModelObject(id, camera.current, room.visible && roomObject3d, at)
      selectObject(id)
      undoGroupEnd()
    }
    const onCreateObjectClick = () => arm('object', 'Box', addObject)

    const addCharacter = (at = null) => {
      let id = THREE.Math.generateUUID()
      initCamera()
      undoGroupStart()
      createCharacter(id, camera.current, room.visible && roomObject3d, at)
      selectObject(id)
      undoGroupEnd()
    }
    const onCreateCharacterClick = () => arm('character', 'Character', addCharacter)

    const addLight = (at = null) => {
      let id = THREE.Math.generateUUID()
      initCamera()
      undoGroupStart()
      createLight(id, camera.current, room.visible && roomObject3d, at)
      selectObject(id)
      undoGroupEnd()
    }
    const onCreateLightClick = () => arm('light', 'Light', addLight)

    const onCreateVolumeClick = () => {
      let id = THREE.Math.generateUUID()
      initCamera()
      undoGroupStart()
      createVolume(id, camera.current, room.visible && roomObject3d)
      selectObject(id)
      undoGroupEnd()
    }

    const onCreateImageClick = () => arm('image', 'Image', at => initializeImage(THREE.Math.generateUUID(), "", at))

    const [arrowMenuOpen, setArrowMenuOpen] = useState(false)
    useEffect(() => {
      if (!arrowMenuOpen) return
      const close = () => setArrowMenuOpen(false)
      window.addEventListener('pointerdown', close)
      return () => window.removeEventListener('pointerdown', close)
    }, [arrowMenuOpen])

    const addArrow = (presetKey, anchor, at = null) => {
      let id = THREE.Math.generateUUID()
      initCamera()
      undoGroupStart()
      createArrow(id, camera.current, room.visible && roomObject3d, presetKey, anchor, at)
      selectObject(id)
      undoGroupEnd()
    }
    const onCreateArrowClick = (presetKey) => {
      let anchor = null
      // a selected character gets the arrow right away (as before); otherwise preview + click
      withState((dispatch, state) => {
        const sceneObjects = getSceneObjects(state)
        const selected = (state.undoable.present.selections || []).map(sid => sceneObjects[sid]).filter(Boolean)
        const character = selected.find(o => o.type === 'character')
        if (character) anchor = { x: character.x, y: character.y }
      })
      setArrowMenuOpen(false)
      if (anchor) { if (placing) cancelPlacement(); addArrow(presetKey, anchor); return }
      const label = (ARROW_PRESETS[presetKey] ? ARROW_PRESETS[presetKey].label : 'Arrow') + ' arrow'
      arm('arrow', label, at => addArrow(presetKey, null, at), presetKey)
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

    // Tooltips (components/Tip): title, shortcut if any, one sentence
    const cameraTip = tipProps(t("shot-generator.toolbar.camera.tooltip.title"), 'Click, then click in a view to place it. Shift places several, Esc cancels.', null, 'camera')
    const characterTip = tipProps(t("shot-generator.toolbar.character.tooltip.title"), 'Click, then click in a view to place it. Change the pose by dragging the control points.', null, 'character')
    const objectTip = tipProps(t("shot-generator.toolbar.object.tooltip.title"), 'Click, then click in a view to place a box. Swap it for any model in the Inspector.', null, 'object')
    const lightTip = tipProps(t("shot-generator.toolbar.light.tooltip.title"), 'Click, then click in a view to place a spot light. Aim and soften it in the Inspector.', null, 'light')
    const imageTip = tipProps(t("shot-generator.toolbar.image.tooltip.title"), 'Click, then click in a view to place an image plane for references or posters.', null, 'image')
    const arrowTip = tipProps(t("shot-generator.toolbar.arrow.tooltip.title", "Add Arrow"), 'Movement arrow for a character, drawn as a 3D ribbon in the scene.', null, 'arrow')
    const impactTip = tipProps(t("shot-generator.toolbar.impact.tooltip.title", "Add bullet impact"), 'Click, then click a surface to place it. Esc cancels.', null, 'fx')
    const vrTip = tipProps(t("shot-generator.toolbar.open-in-vr.tooltip.title"), "Starts a local server and shows a link to open this scene in a VR headset's browser on the same network.", null, 'vr')
    const explorerTip = tipProps(t("shot-generator.toolbar.shot-explorer.title", "Shot Explorer"), 'Shot suggestions for the active camera.', 'Ctrl+J', 'explorer')
    const LAYOUT_TIPS = {
      build: 'Free view large on the left, shot image and top view on the right.',
      shoot: 'Shot image large on the left, top view and free view on the right.',
      compare: 'All cameras side by side, with the shot image and top view.',
      monitors: 'Shot image here, the other views for a second monitor.'
    }
    const saveTip = tipProps(t("shot-generator.toolbar.save-to-board.tooltip.title"), 'Saves this shot into the current board.', 'Ctrl+S', 'save')
    const panelPrefs = usePanelPrefs()
    // Save target: shot label of the loaded board (e.g. 1B), otherwise the board number
    const boardLabel = board && (board.shot || (board.number != null ? String(board.number) : ''))
    const insertTip = tipProps(t("shot-generator.toolbar.insert-as-new-board.tooltip.title"), 'Adds this shot as a new board after the current one.', 'Ctrl+Shift+S', 'insert')

    return (
      <div id="toolbar" key="toolbar">
        <div className="toolbar__addition row">
          <span className="toolbar__add-label">Add</span>
          <a href="#"
             className={placingClass('camera')}
             onClick={preventDefault(onCreateCameraClick)}
             {...cameraTip}>
            <LineIcon name="camera"/>
            <span>{t("shot-generator.toolbar.camera.title")}</span>
          </a>
          <a href="#"
             className={placingClass('character')}
             onClick={preventDefault(onCreateCharacterClick)}
             {...characterTip}>
            <LineIcon name="character"/>
            <span>{t("shot-generator.toolbar.character.title")}</span>
          </a>
          <a href="#"
             className={placingClass('object')}
             onClick={preventDefault(onCreateObjectClick)}
             {...objectTip}>
            <LineIcon name="object"/>
            <span>{t("shot-generator.toolbar.object.title")}</span>
          </a>
          <a href="#"
             className={placingClass('light')}
             onClick={preventDefault(onCreateLightClick)}
             {...lightTip}>
            <LineIcon name="light"/>
            <span>{t("shot-generator.toolbar.light.title")}</span>
          </a>
          {/* Volume (rain/fog) moved to World › Atmosphere › Weather */}
          <a href="#"
             className={placingClass('image')}
             onClick={preventDefault(onCreateImageClick)}
             {...imageTip}>
            <LineIcon name="image"/>
            <span>{t("shot-generator.toolbar.image.title")}</span>
          </a>
          <span className="toolbar-arrow-wrap">
            <a href="#"
               id="toolbar-add-arrow"
               className={arrowMenuOpen ? 'active' : placingClass('arrow')}
               onClick={preventDefault(() => {
                 // while an arrow is being placed, the button cancels instead of opening the menu
                 if (placing === 'arrow') { cancelPlacement(); return }
                 setArrowMenuOpen(!arrowMenuOpen)
               })}
               {...arrowTip}>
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
             {...impactTip}>
            <LineIcon name="fx"/>
            <span>{fxPlacing ? t("shot-generator.toolbar.impact.placing", "Click a surface…") : t("shot-generator.toolbar.impact.title", "Bullet impact")}</span>
          </a>}
          {/* Set library: now a tab of the left column (ElementsPanel) */}
        </div>
        <div className="toolbar__board-actions row">
          <a href="#"
            id="toolbar-shot-explorer"
            className="toolbar-shot-explorer"
            {...explorerTip}
            onClick={ e => { e.preventDefault(); window.dispatchEvent(new Event('sg:toggle-shot-explorer')) } }>
            <LineIcon name="explorer"/><span>{t("shot-generator.toolbar.shot-explorer.title", "Shot Explorer")}</span>
          </a>
          {SHOW_VR_BUTTON && <a href="#"
            className={VRStatusClassname}
            onClick={ onVRClick }
            {...vrTip}>
            <LineIcon name="vr"/>
            <span>{t("shot-generator.toolbar.open-in-vr.title")}</span>
          </a>}
        </div>
        <span className="toolbar__sep"/>
        <div className="toolbar__layout row" role="group" aria-label="Layout">
          { LAYOUT_ORDER.map(name => (
            <a href="#" key={name} data-layout={name}
               className={panelPrefs.layout === name ? 'active' : null}
               {...tipProps('Layout: ' + LAYOUTS[name].label, LAYOUT_TIPS[name], null, name === 'monitors' ? 'monitors' : 'layout')}
               onClick={preventDefault(() => setLayout(name))}>{LAYOUTS[name].label}</a>
          )) }
        </div>
        <span className="toolbar__sep"/>
        <div className="toolbar__save row">
          <a href="#"
            className="toolbar__insert"
            onClick={preventDefault(onInsertNewBoardClick)}
            {...insertTip}>
            <LineIcon name="insert"/>
            <span>{t("shot-generator.toolbar.insert-as-new-board.title")}</span>
          </a>
          <a href="#"
            className="toolbar__save-primary"
            onClick={preventDefault(onSaveToBoardClick)}
            {...saveTip}>
            <LineIcon name="save"/>
            <span>{t("shot-generator.toolbar.save-to-board.title")}{boardLabel ? ' ' + boardLabel : ''}</span>
          </a>
        </div>
      </div>
    )
  }
))

export default Toolbar
