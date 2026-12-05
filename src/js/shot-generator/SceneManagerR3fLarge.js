import { connect } from 'react-redux'
import { getGizmoMode, subscribeGizmoMode, gizmoModesFor } from './utils/gizmoMode'
import ModelObject from './components/Three/ModelObject'
import Environment from './components/Three/Environment'
import React, { useRef, useEffect, useMemo, useCallback, useState, useContext } from 'react'
import Ground from './components/Three/Ground'
import TWEEN from '@tweenjs/tween.js'
import useShadingEffect from './hooks/use-shading-effect'
import { withGround } from './utils/groundMode'
import { applyHaze, hazedBackground } from './utils/haze'
import Atmosphere from './components/Three/Atmosphere'
import { 
    getSceneObjects,
    getWorld,
    getSelections,
    getSelectedBone,
    getSelectedAttachable,
    selectObject,
    updateCharacterSkeleton,
    updateCharacterIkSkeleton,
    updateObject,
    updateObjects,
    updateCharacterPoleTargets,
    deleteObjects,

 } from '../shared/reducers/shot-generator'

import systemEmotionPresets from '../shared/reducers/shot-generator-presets/emotions.json'

import { useThree, useFrame } from 'react-three-fiber'

import ModelLoader from '../services/model-loader'
import Character from './components/Three/Character'
import Attachable from './components/Three/Attachable'
import Light from './components/Three/Light'
import Volume from './components/Three/Volume'
import Image from './components/Three/Image'
import Arrow from './components/Three/Arrow'
import Impact from './components/Three/Impact'
import { useFxPlacement } from './utils/fxPlacement'
import { usePlacement } from './utils/placement'
import InteractionManager from './components/Three/InteractionManager'
import SGIkHelper from '../shared/IK/SGIkHelper'
import SimpleErrorBoundary from './components/SimpleErrorBoundary'
import { getFilePathForImages } from './helpers/get-filepath-for-images'
import { computeShotForCamera } from './utils/shotPose'
import { shotBridge } from './utils/shotBridge'
import CameraShotGuard from './components/CameraShotGuard'
import KeyCommandsSingleton from './components/KeyHandler/KeyCommandsSingleton'
import { dropObject, dropCharacter } from '../utils/dropToObjects'
import { SHOT_LAYERS } from './utils/ShotLayers'
import Room from './components/Three/Room'
import Group from './components/Three/Group'
import CameraUpdate from './CameraUpdate'
import deepEqualSelector from '../utils/deepEqualSelector'
import ObjectRotationControl from '../shared/IK/objects/ObjectRotationControl'
import RemoteProvider from "./components/RemoteProvider"
import RemoteClients from "./components/RemoteClients"
import XRClient from "./components/Three/XRClient"
import path from "path"

import FilepathsContext from './contexts/filepaths'

const sceneObjectSelector = (state) => {
  const sceneObjects = getSceneObjects(state)

  let newSceneObjects = {}
  let keys = Object.keys(sceneObjects)
  for(let i = 0; i < keys.length; i++) {
    let key = keys[i]
    if(sceneObjects[key].type !== "camera")
      newSceneObjects[key] = sceneObjects[key]
  }
  return newSceneObjects
}
const attachableIdsSelector = (state) => {
  const sceneObjects = getSceneObjects(state)
  return Object.values(sceneObjects).filter(o => o.type === 'attachable').map(o => o.id)
}
const getSceneObjectsM = deepEqualSelector([sceneObjectSelector], (sceneObjects) => sceneObjects)
const getAttachableIdsM = deepEqualSelector([attachableIdsSelector], (sceneObjects) => sceneObjects)

const SceneManagerR3fLarge = connect(
    state => ({
        sceneObjects: getSceneObjectsM(state),
        world: getWorld(state),
        storyboarderFilePath: state.meta.storyboarderFilePath,
        selections: getSelections(state),
        models: state.models,
        selectedBone: getSelectedBone(state),
        cameraShots: state.cameraShots,
        selectedAttachable: getSelectedAttachable(state),
        aspectRatio: state.aspectRatio,
        attachableIds: getAttachableIdsM(state),
        emotionPresets: state.presets.emotions
    }),
    {
        selectObject,
        updateCharacterSkeleton,
        updateCharacterIkSkeleton,
        updateObject,
        updateCharacterPoleTargets,
        updateObjects,
        deleteObjects,
        withState: (fn) => (dispatch, getState) => fn(dispatch, getState())
    }
)( React.memo(({ 
    sceneObjects,

    world,
    storyboarderFilePath,
    selections,
    updateCharacterSkeleton,
    updateCharacterIkSkeleton,
    updateObject,
    updateCharacterPoleTargets,
    models,
    updateObjects,
    selectedBone,

    cameraShots,
    setLargeCanvasData,
    renderData,
    selectedAttachable,
    aspectRatio,
    deleteObjects,
    withState,
    attachableIds,
    emotionPresets,

    stats,
    mainViewCamera
}) => {
    const { scene, camera, gl, size } = useThree()
    const rootRef = useRef()
    const groundRef = useRef()
    const ambientLightRef = useRef()
    const directionalLightRef = useRef()
    const selectedCharacters = useRef()

    const objectRotationControl = useRef()
    const sceneObjectLength = Object.values(sceneObjects).length
    const [update, forceUpdate] = useState(null)
    const activeGL = useMemo(() => renderData ? renderData.gl : gl, [renderData]) 

    const modelObjectIds = useMemo(() => {
      return Object.values(sceneObjects).filter(o => o.type === 'object').map(o => o.id)
    }, [sceneObjectLength])

    const characterIds = useMemo(() => {
      return Object.values(sceneObjects).filter(o => o.type === 'character').map(o => o.id)
    }, [sceneObjectLength]) 

    const lightIds = useMemo(() => {
      return Object.values(sceneObjects).filter(o => o.type === 'light').map(o => o.id)
    }, [sceneObjectLength])

    const volumeIds = useMemo(() => {
      // old weather volumes (weather: true, 2D layers) are no longer drawn; World › Weather replaces them
      return Object.values(sceneObjects).filter(o => o.type === 'volume' && !o.weather).map(o => o.id)
    }, [sceneObjectLength]) 

    const imageIds = useMemo(() => {
      return Object.values(sceneObjects).filter(o => o.type === 'image').map(o => o.id)
    }, [sceneObjectLength])

    const groupIds = useMemo(() => {
      return Object.values(sceneObjects).filter(o => o.type === 'group').map(o => o.id)
    }, [sceneObjectLength])

    const arrowIds = useMemo(() => {
      return Object.values(sceneObjects).filter(o => o.type === 'arrow').map(o => o.id)
    }, [sceneObjectLength])

    const fxIds = useMemo(() => {
      return Object.values(sceneObjects).filter(o => o.type === 'fx').map(o => o.id)
    }, [sceneObjectLength])

    // "Bullet impact" in the toolbar: next click on a surface places the effect
    useFxPlacement(renderData ? null : { scene, camera, gl })
    // Add bar: ghost preview, next click places the new object on the floor
    usePlacement(renderData ? null : { scene, camera, gl })

    useEffect(() => {
      let sgIkHelper = SGIkHelper.getInstance()
      sgIkHelper.setUp(null, rootRef.current, camera, gl.domElement)
      const updateCharacterRotation = (name, rotation) => { updateCharacterSkeleton({
        id: sgIkHelper.characterObject.userData.id,
        name : name,
        rotation:
        {
          x : rotation.x,
          y : rotation.y,
          z : rotation.z,
        }
      } )}

      const updateSkeleton = (skeleton) => { updateCharacterIkSkeleton({
        id: sgIkHelper.characterObject.userData.id,
        skeleton: skeleton
      } )}

      const updateCharacterPos = ({ x, y, z}) => updateObject(
        sgIkHelper.characterObject.userData.id,
        { x, y: z, z: y }
      )

      const updatePoleTarget = (poleTargets) => updateCharacterPoleTargets({
          id: sgIkHelper.characterObject.userData.id,
          poleTargets: poleTargets
        }
      )

      sgIkHelper.setUpdate(
        updateCharacterRotation,
        updateSkeleton,
        updateCharacterPos,
        updatePoleTarget,
        updateObjects
      )

      
      //#region initialization of objectRotationControl 
      objectRotationControl.current = new ObjectRotationControl(scene.children[0], camera, gl.domElement)
      objectRotationControl.current.control.canSwitch = false
      objectRotationControl.current.isEnabled = true
      // for the free view: allow attaching the rotation gizmo to its camera/canvas
      scene.userData.objectRotationControl = objectRotationControl.current
      // Toolbar W/E/R (free view): follow the tool, write move/scale to the store
      const orc = objectRotationControl.current
      orc.modesFor = gizmoModesFor
      orc.onTransformEnd = (object, mode) => {
        const id = object.userData.id
        if(!id) return
        if(mode === 'translate') {
          updateObject(id, { x: object.position.x, y: object.position.z, z: object.position.y })
        } else if(mode === 'scale') {
          const s = v => Math.max(0.01, Math.abs(v))
          updateObject(id, { width: s(object.scale.x), height: s(object.scale.y), depth: s(object.scale.z) })
        }
      }
      orc.setRequestedMode(getGizmoMode())
      const unsubscribeGizmoMode = subscribeGizmoMode(m => orc.setRequestedMode(m))
      //#endregion
      return () => {
        unsubscribeGizmoMode()
        if(objectRotationControl.current) {
          objectRotationControl.current.cleanUp()
          objectRotationControl.current = null
        }
      }
    }, [])

    useEffect(() => {
      if(objectRotationControl.current) {
        let object = objectRotationControl.current.object
        let meshId = objectRotationControl.current.meshId
        objectRotationControl.current.deselectObject()
        objectRotationControl.current.control.domElement = activeGL.domElement
        // find the 3D Bone matching the selectedBone uuid
        objectRotationControl.current.selectObject(object, meshId)
      }
    }, [activeGL])

    useEffect(() => {
      if(!objectRotationControl.current) return
      objectRotationControl.current.setCamera(camera)
    }, [camera])

    useEffect(() => {  
      selectedCharacters.current = selections.filter((id) => {
        return (sceneObjects[id] && sceneObjects[id].type === "character")
      })
    }, [selections])

    useEffect(() => {
      shotBridge.source = { scene, camera }
      return () => { if (shotBridge.source && shotBridge.source.scene === scene) shotBridge.source = null }
    }, [scene, camera])

    // Shot chips: compute the pose (utils/shotPose, pure computation) and apply it to the camera
    useEffect(() => {
      if(!selectedCharacters.current) return
      let keys = Object.keys(cameraShots)
      for(let i = 0; i < keys.length; i++ ) {
        let shot = cameraShots[keys[i]]
        // no stamp = chips restored with a loaded scene: the camera is already where it was saved
        if((!shot.size && !shot.angle && !shot.framing) || !shot.stamp || camera.userData.id !== shot.cameraId ) continue
        let result = computeShotForCamera({ scene, camera, shot, selections: selectedCharacters.current })
        if (!result) continue
        shotBridge.applied[shot.cameraId] = result.pose
        updateObject(shot.cameraId, result.pose)
      }
    }, [cameraShots])

    const sceneChildren = scene && scene.children[0] && scene.children[0].children.length

    const getDropingPlaces = useCallback(() => {
      if(!scene || !scene.children[0]) return
      return scene.children[0].children.filter(o =>
        o.userData.type === "object" ||
        o.userData.type === "character" ||
        o.userData.type === "ground")
    }, [sceneChildren])

    const onCommandDrop = useCallback(() => {
      let changes = {}
      for( let i = 0; i < selections.length; i++ ) {
        let selection = scene.children[0].children.find( child => child.userData.id === selections[i] )
        let droppingPlaces = getDropingPlaces()
        if( selection.userData.locked ) continue
        if( selection.userData.type === "object" ) {
          dropObject( selection,  droppingPlaces)
          let pos = selection.position
          changes[ selections[i] ] = { x: pos.x, y: pos.z, z: pos.y }
        } else if ( selection.userData.type === "character" ) {
          dropCharacter( selection, droppingPlaces )
          let pos = selection.position
          changes[ selections[i] ] = { x: pos.x, y: pos.z, z: pos.y }
        }
      }
      updateObjects(changes)
    }, [getDropingPlaces, selections])

    useEffect(() => {
      KeyCommandsSingleton.getInstance().addIPCKeyCommand({key: "shot-generator:object:drop", value:
      onCommandDrop})
      return () => {
        KeyCommandsSingleton.getInstance().removeIPCKeyCommand({key: "shot-generator:object:drop"})
      } 
    }, [onCommandDrop])

    useEffect(() => { 
      setLargeCanvasData(camera, scene, gl)
    }, [scene, camera, gl, renderData])

    useEffect(() => { 
        directionalLightRef.current.intensity = world.directional.intensity
        directionalLightRef.current.rotation.x = 0
        directionalLightRef.current.rotation.z = 0
        directionalLightRef.current.rotation.y = world.directional.rotation
        directionalLightRef.current.rotateX(world.directional.tilt+Math.PI/2)
    }, [world])

    // World › Atmosphere › Haze (utils/haze.js): volumetric haze over the true distance, same from every
    // direction. Lives on this scene: shot view, free view and Save to Board see it, the top view (own scene) not.
    // The empty background takes the haze colour by the same amount as a view into 40 m of haze.
    useEffect(() => {
      applyHaze(scene, world.fog)
      scene.background = hazedBackground(scene, new THREE.Color(world.backgroundColor))
    }, [world.fog, world.backgroundColor])

    useEffect(() => {
      if(!directionalLightRef.current) return
      directionalLightRef.current.rotation.x = 0
      directionalLightRef.current.rotation.z = 0
      directionalLightRef.current.rotation.y = world.directional.rotation
      directionalLightRef.current.rotateX(world.directional.tilt+Math.PI/2)
    }, [world.directional.rotation, world.directional.tilt])

    const renderer = useShadingEffect(
      gl,
      world.shadingMode, // one shading mode for all views (World › Shading)
      world.backgroundColor
    )
    useFrame(({ scene, camera }) => {
      // SceneManagerR3FLarge view is responsible for stats
      if (stats) stats.begin()

      TWEEN.update()

      if (renderData) {
        renderer.current.render(renderData.scene, renderData.camera)
      } else {
        // World › Ground › Tone applies to the shot camera as in the free view (Save to Board stays light)
        withGround(scene, () => renderer.current.render(scene, camera))
      }

      if (stats) stats.end()
    }, 1)

    const { getAssetPath, getUserPresetPath } = useContext(FilepathsContext)

    return <group ref={ rootRef }> 
    <CameraUpdate/>
    <CameraShotGuard/>
    <InteractionManager renderData={ renderData }/> 
    <Atmosphere fog={ world.fog } weather={ world.weather } room={ world.room }/>
    <ambientLight
        ref={ ambientLightRef }
        color={ 0xffffff }
        intensity={ world.ambient.intensity } 
        onUpdate={ self => (self.layers.enable(SHOT_LAYERS)) }/>

    <directionalLight
        ref={ directionalLightRef }
        color={ 0xffffff }
        intensity={ world.directional.intensity }
        position={ [0, 1.5, 0] }
        target-position={ [0, 0, 0.4] }
        onUpdate={ self => (self.layers.enable(SHOT_LAYERS)) }
    > 
      <primitive object={directionalLightRef.current ? directionalLightRef.current.target : new THREE.Object3D()}/>
    </directionalLight>
    {
        modelObjectIds.map(id => {
            let sceneObject = sceneObjects[id]
            return <SimpleErrorBoundary  key={ id }>
              <ModelObject
                path={ModelLoader.getFilepathForModel(sceneObject, {storyboarderFilePath}) }
                sceneObject={ sceneObject }
                isSelected={ selections.includes(sceneObject.id) }
                updateObject={ updateObject }
                objectRotationControl={ objectRotationControl.current }
                />
            </SimpleErrorBoundary>
        })
    }

    {    
        characterIds.map(id => {
          let sceneObject = sceneObjects[id]

          let { emotionPresetId } = sceneObject
          let imagePath =  emotionPresetId
            ? Object.keys(systemEmotionPresets).includes(emotionPresetId)
              ? getAssetPath('emotion', `${emotionPresetId}-texture.png`)
              : getUserPresetPath('emotions', `${emotionPresetId}-texture.png`)
            : null

            return <SimpleErrorBoundary  key={ id }>
              <Character
                path={ModelLoader.getFilepathForModel(sceneObject, {storyboarderFilePath}) }
                sceneObject={ sceneObject }
                modelSettings={ models[sceneObject.model] }
                isSelected={ selections.includes(id) } 
                selectedBone={ selectedBone }
                updateCharacterSkeleton={ updateCharacterSkeleton }
                updateCharacterIkSkeleton={ updateCharacterIkSkeleton }
                renderData={renderData}
                withState={ withState }
                updateObject={ updateObject }
                objectRotationControl={ objectRotationControl.current }
                imagePath={imagePath}
                forceUpdate={ forceUpdate }
                />
              </SimpleErrorBoundary>
        })
    }
    {
        lightIds.map(id => {
            let sceneObject = sceneObjects[id]
            return <SimpleErrorBoundary  key={ id }>
              <Light
                sceneObject={ sceneObject }
                isSelected={ selections.includes(id) } 
                updateObject={ updateObject }
                objectRotationControl={ objectRotationControl.current }
                />
              </SimpleErrorBoundary>
        })
    }
    {
        attachableIds.map(id => {
            let sceneObject = sceneObjects[id]
            let needsUpdate = !update || update.id !== sceneObject.attachToId ? null : update.id
            return <SimpleErrorBoundary  key={ id }>
              <Attachable
                path={ModelLoader.getFilepathForModel(sceneObject, {storyboarderFilePath}) }
                sceneObject={ sceneObject }
                isSelected={ selectedAttachable === sceneObject.id } 
                updateObject={ updateObject }
                сharacterModelPath={ ModelLoader.getFilepathForModel(sceneObjects[sceneObject.attachToId], {storyboarderFilePath}) }
                deleteObjects={ deleteObjects }
                character={ sceneObjects[sceneObject.attachToId] }
                withState={ withState }
                needsUpdate={ needsUpdate }
              />
              </SimpleErrorBoundary>
        })
    }
    {
        volumeIds.map(id => {
            let sceneObject = sceneObjects[id]
            return <SimpleErrorBoundary  key={ id }>
              <Volume
                imagesPaths={ getFilePathForImages(sceneObject, storyboarderFilePath) }
                sceneObject={ sceneObject }
                numberOfLayers= { sceneObject.numberOfLayers }/>
              </SimpleErrorBoundary>
        })
    }
    {
        imageIds.map(id => {
            let sceneObject = sceneObjects[id]
            return <SimpleErrorBoundary key={ id }>
              <Image
                imagesPaths={getFilePathForImages(sceneObject, storyboarderFilePath)}
                sceneObject={ sceneObject }
                isSelected={ selections.includes(id) }
                updateObject={ updateObject }
                objectRotationControl={ objectRotationControl.current }
                />
              </SimpleErrorBoundary>
        })
    }
    {
        arrowIds.map(id => {
            let sceneObject = sceneObjects[id]
            return <SimpleErrorBoundary key={ id }>
              <Arrow
                sceneObject={ sceneObject }
                editable={ !renderData }
                isSelected={ selections.includes(id) }
                updateObject={ updateObject }
                objectRotationControl={ objectRotationControl.current }
                />
              </SimpleErrorBoundary>
        })
    }
    {
        fxIds.map(id => {
            let sceneObject = sceneObjects[id]
            return <SimpleErrorBoundary key={ id }>
              <Impact
                sceneObject={ sceneObject }
                isSelected={ selections.includes(id) }
                />
              </SimpleErrorBoundary>
        })
    }
    {
       groupIds.map(id => {
          let sceneObject = sceneObjects[id]
          return <Group
            key={ sceneObject.id }
            isSelected={ selections.includes(sceneObject.id) }
            updateObject={ updateObject }
            withState={ withState }
            objectRotationControl={ objectRotationControl.current }
            { ...sceneObject }

          />
       })
        
    }
    { 
        <Ground
            objRef={ groundRef }
            visible={ !world.room.visible && world.ground } />
    }   
    {
        world.environment.file &&  <Environment
              path={ModelLoader.getFilepathForModel({
                type: "environment",
                model: world.environment.file
              }, { storyboarderFilePath } )}
              environment={world.environment}
              visible={world.environment.visible}
              grayscale={ world.environment.grayscale } />
    }
    {
        <Room
              width={world.room.width}
              length={world.room.length}
              height={world.room.height}
              visible={world.room.visible} />
    }
      <RemoteProvider>
        <RemoteClients
          Component={XRClient}
        />
      </RemoteProvider>
    </group>
    })
)

export default SceneManagerR3fLarge
