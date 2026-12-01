import { connect } from 'react-redux'
import React, { useRef, useEffect, useCallback, useMemo, useLayoutEffect } from 'react'
import { 
  getSceneObjects,
  getWorld,
  selectObject,
  getSelections,
  updateObjects,
  setActiveCamera
} from '../shared/reducers/shot-generator'
import { useThree, useFrame } from 'react-three-fiber'
import IconsComponent from './components/IconsComponent'
import CameraIcon from './components/Three/Icons/CameraIcon'
import CameraMoveGhost, { MovePreviewPath } from './components/Three/Icons/CameraMoveGhost'
import { useMovePanel } from './utils/keyframeView'
import { useTopViewPlacement } from './utils/placement'
import useFontLoader from './hooks/use-font-loader'
import { topViewColors } from './components/IconsComponent/labelLayout'
import path from 'path'
import ModelObject from './components/Three/ModelObject'
import Arrow from './components/Three/Arrow'
import Impact from './components/Three/Impact'
import ModelLoader from '../services/model-loader'
import { useDraggingManager } from './hooks/use-dragging-manager'
import useShadingEffect from './hooks/use-shading-effect'
import { ShadingType } from '../vendor/shading-effects/ShadingType'
import Room from './components/Three/Room'
import RemoteClients from "./components/RemoteClients"
import XRClient from "./components/Three/XRClient"
import RemoteProvider from "./components/RemoteProvider"

const fontpath = path.join(window.__dirname, '..', 'src', 'fonts', 'thicccboi-bmfont', 'thicccboi-bold.fnt')
const fontpnguri = 'fonts/thicccboi-bmfont/thicccboi-bold.png'

const SceneManagerR3fSmall = connect(
    state => ({
        sceneObjects: getSceneObjects(state),
        world: getWorld(state),
        aspectRatio: state.aspectRatio,
        storyboarderFilePath: state.meta.storyboarderFilePath,
        selections: getSelections(state)
    }),
    {
      selectObject,
      updateObjects,
      setActiveCamera
    }
)( React.memo(({ 
    sceneObjects,
    world,
    aspectRatio,
    storyboarderFilePath,
    selectObject,
    selections,
    updateObjects,
    setSmallCanvasData,
    renderData,
    mainRenderData,
    setActiveCamera,

    mainViewCamera
}) => {
    const movePanel = useMovePanel()
    const { scene, camera, gl, size } = useThree()
    const rootRef = useRef()
    const draggedObject = useRef(null)

    const actualGL = useMemo(() => renderData ? renderData.gl : gl, [renderData])
    const ambientLightRef = useRef()
    const directionalLightRef = useRef()
    const { prepareDrag, drag, updateStore, endDrag } = useDraggingManager(true)
    const sceneObjectLength = Object.values(sceneObjects).length

    const modelObjectIds = useMemo(() => {
     return Object.values(sceneObjects).filter(o => o.type === 'object').map(o => o.id)
    }, [sceneObjectLength])

    const camerasIds = useMemo(() => {
      return Object.values(sceneObjects).filter(o => o.type === 'camera').map(o => o.id)
    }, [sceneObjectLength]) 

    const arrowIds = useMemo(() => {
      return Object.values(sceneObjects).filter(o => o.type === 'arrow').map(o => o.id)
    }, [sceneObjectLength])

    const fxIds = useMemo(() => {
      return Object.values(sceneObjects).filter(o => o.type === 'fx').map(o => o.id)
    }, [sceneObjectLength])

    const iconIds = useMemo(() => {
      return Object.values(sceneObjects).filter(o => o.type === 'light' || o.type === 'character' || o.type === 'volume' || o.type === 'image').map(o => o.id)
    }, [sceneObjectLength]) 

    const mouse = useCallback(event => {
      const rect = actualGL.domElement.getBoundingClientRect()
      return {
        x: ( ( event.clientX - rect.left ) / rect.width ) * 2 - 1,
        y: - ( ( event.clientY - rect.top ) / rect.height ) * 2 + 1
      }
    }, [actualGL])

    useEffect(() => {
      if(!scene) return
      // Top view dark with a fine grid (1 m, every 5 m a bit lighter). The board export "Camera plot"
      // switches both back to the old light look for its image (use-save-to-storyboarder).
      const c = topViewColors()
      scene.background = c.bg.clone()
      let grid = scene.getObjectByName('top-view-grid')
      if (!grid) {
        grid = new THREE.Group()
        grid.name = 'top-view-grid'
        grid.userData.type = 'grid'
        const fine = new THREE.GridHelper(200, 200, c.grid, c.grid)
        const major = new THREE.GridHelper(200, 40, c.gridMajor, c.gridMajor)
        ;[fine, major].forEach((g, i) => {
          g.position.y = -0.05 + i * 0.001
          g.material.depthWrite = false
          g.renderOrder = -10 + i
          g.raycast = () => {} // clicks pass through the grid
          grid.add(g)
        })
        scene.add(grid)
      }
      return () => { if (grid.parent) grid.parent.remove(grid) }
    }, [scene])

    // Add bar placement preview: the top view shows a clone of the ghost and takes the click too
    useTopViewPlacement(renderData ? null : { scene, camera, gl })

    useEffect(() => { 
      setSmallCanvasData(camera, scene, gl)
      // Development only: make the top view reachable for automated checks (label size)
      if (process.env.NODE_ENV === 'development') window.__topView = { camera, scene, gl }
    }, [scene, camera, gl])

    const onPointerDown = useCallback((e) => {
      let match
      e.object.traverseAncestors((o) => {
        if(o.userData.id) match = o
      })
      if(!match || !match.userData || match.userData.locked || match.userData.blocked) return
      selectObject(match.userData.id)
      if(match.userData.type === "camera") {
        setActiveCamera(match.userData.id)
      }
      draggedObject.current = match
      const { x, y } = mouse(e)
      prepareDrag( draggedObject.current, {x, y, camera, scene, selections:[match.userData.id] })
    }, [selections, mouse])

    const onPointerMove = useCallback((e) => {
      if(!draggedObject.current) return
      const { x, y } = mouse(e)
      drag({ x, y }, draggedObject.current, camera, selections)
      updateStore(updateObjects)
    }, [selections, mouse])

    const onPointerUp = useCallback((e) => {
      endDrag(updateObjects)
      draggedObject.current = null
    }, [updateObjects])

    const fontMesh = useFontLoader(fontpath, fontpnguri)
    useEffect(() => { 
        directionalLightRef.current.intensity = world.directional.intensity
        directionalLightRef.current.rotation.x = 0
        directionalLightRef.current.rotation.z = 0
        directionalLightRef.current.rotation.y = world.directional.rotation
        directionalLightRef.current.rotateX(world.directional.tilt+Math.PI/2)
    }, [world])

    // Area the user chose with the mouse wheel/dragging ({ cx, cz, scale } in meters or pixels per meter).
    // While set, the top view no longer fits itself automatically; "Fit" in the panel header clears it.
    const userView = useRef(null)
    const applyUserView = useCallback(() => {
      const v = userView.current
      const w = Math.max(size.width, 100), h = Math.max(size.height, 100)
      camera.position.x = v.cx
      camera.position.z = v.cz
      camera.left = -w / 2 / v.scale
      camera.right = w / 2 / v.scale
      camera.top = h / 2 / v.scale
      camera.bottom = -h / 2 / v.scale
      camera.near = -1000
      camera.far = 1000
      camera.updateProjectionMatrix()
    }, [camera, size.width, size.height])

    const autofitOrtho = useCallback(() => {
      if (!renderData && userView.current) { applyUserView(); return }
      let minMax = [9999,-9999,9999,-9999]
        
      // go through all appropriate objects and get the min max
      let numVisible = 0
      for (let i = 0, length = scene.children[0].children.length; i < length; i++ ) {
        let child = scene.children[0].children[i]
        if (
            child.userData &&
            child.userData.type === 'object' ||
            child.userData.type === 'character' ||
            child.userData.type === 'light' ||
            child.userData.type === 'volume' ||
            child.userData.type === 'image' ||
            child.userData.type === 'camera'
        ) {
          minMax[0] = Math.min(child.position.x, minMax[0])
          minMax[1] = Math.max(child.position.x, minMax[1])
          minMax[2] = Math.min(child.position.z, minMax[2])
          minMax[3] = Math.max(child.position.z, minMax[3])
          numVisible++
        }
      }
      
      // Camera keyframes belong in the view too
      Object.values(sceneObjects).forEach(o => {
        if (o.type !== 'camera' || !Array.isArray(o.keyframes)) return
        o.keyframes.forEach(k => {
          minMax[0] = Math.min(k.x, minMax[0]); minMax[1] = Math.max(k.x, minMax[1])
          minMax[2] = Math.min(k.y, minMax[2]); minMax[3] = Math.max(k.y, minMax[3])
        })
      })

      // if only one object is in the scene (a single camera)
      if (numVisible === 1) {
        // add some extra padding
        minMax[0] -= 2
        minMax[1] += 2
        minMax[2] -= 2
        minMax[3] += 2
      }
      
      if (!renderData) {
        // Panel (Top view): fit the content centered with a fixed margin in pixels. Room stays free on the right for the names
        // (constant ~11 px, see IconSprites). Without this pixel computation the content stuck to the left in narrow panels
        // (Compare) and was tiny, because 2 m of world margin on each side used up the width.
        const w = Math.max(size.width, 100), h = Math.max(size.height, 100)
        const margin = 10
        const labels = Math.min(110, w * 0.25)
        // 0.5 m world margin: the symbols themselves (character, camera) have world size and need room around the center
        const spanX = Math.max(minMax[1] - minMax[0], 1.5) + 1
        const spanZ = Math.max(minMax[3] - minMax[2], 1.5) + 1
        const cx = (minMax[0] + minMax[1]) / 2, cz = (minMax[2] + minMax[3]) / 2
        const availW = Math.max(w - 2 * margin - labels, 30), availH = Math.max(h - 2 * margin, 30)
        const scale = Math.min(availW / spanX, availH / spanZ) // Pixel pro Meter
        // Pixel of the content center: middle of the area left of the names
        const px = margin + availW / 2, pz = h / 2
        const viewW = w / scale, viewH = h / scale
        minMax[0] = cx - px / scale
        minMax[1] = minMax[0] + viewW
        minMax[2] = cz - pz / scale
        minMax[3] = minMax[2] + viewH
      } else {
      // add some padding
      minMax[0] -= 2
      minMax[1] += 2
      minMax[2] -= 2
      minMax[3] += 2
      }
      
      // get the aspect ratio of the container window
      // target aspect ratio
      let rs = (!renderData)
          ? Math.max(0.1, size.width / Math.max(1, size.height))
          : aspectRatio
      
      // make sure the min max box fits in the aspect ratio
      let mWidth = minMax[1]-minMax[0]
      let mHeight = minMax[3]-minMax[2]
      let mAspectRatio = (mWidth/mHeight)
      
      if (mAspectRatio>rs) {
        let padding = (mWidth / rs)-mHeight
        minMax[2] -= padding/2
        minMax[3] += padding/2
      } else {
        let padding = (mHeight / (1/rs))-mWidth
        minMax[0] -= padding/2
        minMax[1] += padding/2
      }
      
      camera.position.x = minMax[0]+((minMax[1]-minMax[0])/2)
      camera.position.z = minMax[2]+((minMax[3]-minMax[2])/2)
      camera.left = -(minMax[1]-minMax[0])/2
      camera.right = (minMax[1]-minMax[0])/2
      camera.top = (minMax[3]-minMax[2])/2
      camera.bottom = -(minMax[3]-minMax[2])/2
      camera.near = -1000
      camera.far = 1000
      camera.updateProjectionMatrix()
    }, [scene, camera, renderData, size.width, size.height, sceneObjects, applyUserView])

    // Zoom around the mouse pointer (wheel), pan with the right or middle mouse button, "Fit" via event
    useEffect(() => {
      if (renderData) return
      const el = actualGL.domElement
      const current = () => {
        const w = Math.max(size.width, 100)
        return userView.current || { cx: camera.position.x, cz: camera.position.z, scale: w / (camera.right - camera.left) }
      }
      const onWheel = e => {
        e.preventDefault()
        const v = current()
        const r = el.getBoundingClientRect()
        // the world point under the mouse pointer stays in place
        const wx = v.cx + (e.clientX - r.left - r.width / 2) / v.scale
        const wz = v.cz + (e.clientY - r.top - r.height / 2) / v.scale
        const factor = Math.exp(-e.deltaY * 0.0015)
        const scale = Math.min(2000, Math.max(2, v.scale * factor))
        userView.current = {
          cx: wx - (e.clientX - r.left - r.width / 2) / scale,
          cz: wz - (e.clientY - r.top - r.height / 2) / scale,
          scale
        }
        applyUserView()
      }
      let pan = null
      const onDown = e => {
        if (e.button !== 1 && e.button !== 2) return
        e.preventDefault()
        pan = { x: e.clientX, y: e.clientY, v: current() }
        el.setPointerCapture && el.setPointerCapture(e.pointerId)
      }
      const onMove = e => {
        if (!pan) return
        const { v } = pan
        userView.current = { ...v, cx: v.cx - (e.clientX - pan.x) / v.scale, cz: v.cz - (e.clientY - pan.y) / v.scale }
        applyUserView()
      }
      const onUp = e => { if (pan && (e.button === 1 || e.button === 2)) pan = null }
      const noMenu = e => e.preventDefault()
      const onFit = () => { userView.current = null; autofitOrtho() }
      el.addEventListener('wheel', onWheel, { passive: false })
      el.addEventListener('pointerdown', onDown)
      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
      el.addEventListener('contextmenu', noMenu)
      window.addEventListener('sg:top-view-fit', onFit)
      return () => {
        el.removeEventListener('wheel', onWheel)
        el.removeEventListener('pointerdown', onDown)
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        el.removeEventListener('contextmenu', noMenu)
        window.removeEventListener('sg:top-view-fit', onFit)
      }
    }, [actualGL, renderData, camera, size.width, size.height, applyUserView, autofitOrtho])

    useEffect(() => {
        camera.position.y = 900
        camera.rotation.x = -Math.PI / 2
        camera.layers.enable(2)
        camera.userData.labelPx = 11 // labels always ~11 px (see IconSprites)
        camera.updateMatrixWorld(true)
    }, [])

    useEffect(autofitOrtho, [sceneObjects, aspectRatio, fontMesh, renderData, size.width, size.height])
    useEffect(() => {
      window.addEventListener("pointerup", onPointerUp)
      return () => window.removeEventListener("pointerup", onPointerUp)
    }, [onPointerUp])

    const getIntersectable = () => {
      let objects = scene.children[0].children
      for(let i = 0; i < objects.length; i++) {
        let object = objects[i]
        object.renderOrder = i
      }
      return objects
    }

    const raycaster = useRef(new THREE.Raycaster())
    const intersectLogic = useCallback((e) => {
      if (!renderData && e.button !== undefined && e.button !== 0) return // right/middle: pan
      const { x, y } = mouse(e)
      raycaster.current.setFromCamera({x, y}, camera)
      var intersects = raycaster.current.intersectObjects( getIntersectable(), true )
      let target

      if (intersects.length) {
        let closest 
        let linkedPosition
        for (let intersect of intersects) {
          let parent
          if (intersect.object.type === 'Sprite') {
            parent = intersect.object.parent.parent
          } else {
            parent = intersect.object.parent
          }
          linkedPosition = parent.position.clone().setY(0)
          let newDist = linkedPosition.distanceTo(intersect.point.setY(0))
          if (newDist < 0.30){
            if(!closest) {
              closest = {}
              closest.parent = parent
              closest.target = intersect
            } else if(closest.parent.renderOrder < parent.renderOrder) {
              closest.parent = parent
              closest.target = intersect
            }
          }
        }

        target = closest ? closest.target : intersects[0]
      }
      if(!target || (target.object.userData && target.object.userData.type === "ground")) {
        deselect()
        return
      }
      onPointerDown({ clientX: e.clientX, clientY: e.clientY, object: target.object })
    }, [onPointerDown, actualGL, renderData])

    const deselect = () => {
        selectObject(null)
    }

    useLayoutEffect(() => {
      actualGL.domElement.addEventListener("pointerdown", intersectLogic)
      actualGL.domElement.addEventListener("pointermove", onPointerMove)
      actualGL.domElement.addEventListener("pointerup", onPointerUp)
      return () => {
        actualGL.domElement.removeEventListener("pointerdown", intersectLogic)
        actualGL.domElement.removeEventListener("pointermove", onPointerMove)
        actualGL.domElement.removeEventListener("pointerup", onPointerUp)
      }
    }, [actualGL, intersectLogic, onPointerMove])

    const renderer = useShadingEffect(
      gl,
      world.shadingMode, // one shading mode for all views (World › Shading)
      world.backgroundColor
    )
    useEffect(
      () => {
        if (renderData) {
          renderer.current.setSize(300, Math.floor(300 / aspectRatio))
        } else {
          renderer.current.setSize(size.width || 300, size.height || 300)
        }
      },
      [renderer.current, renderData, aspectRatio, size]
    )
    useFrame(({ scene, camera }) => {
      if (renderData) {
        renderer.current.render(renderData.scene, renderData.camera)
      } else {
        renderer.current.render(scene, camera)
      }
    }, 1)

    /////Render components
    return <group ref={rootRef}>
   
      <ambientLight
        ref={ambientLightRef}
        color={0xffffff}
        intensity={world.ambient.intensity} />

    <directionalLight
        ref={directionalLightRef}
        color={0xffffff}
        intensity={world.directional.intensity}
        position={[0, 1.5, 0]}
        target-position={[0, 0, 0.4]}
    />
    {
        modelObjectIds.map(object => {
          let sceneObject = sceneObjects[object]
          return <ModelObject
              key={ sceneObject.id }
              path={ModelLoader.getFilepathForModel(sceneObject, {storyboarderFilePath})}
              sceneObject={ sceneObject }
              isIcon={true}
              isSelected={ selections.includes(sceneObject.id) }/>
        })
    }

    {
        arrowIds.map(id => {
          let sceneObject = sceneObjects[id]
          return <Arrow
              key={ id }
              sceneObject={ sceneObject }
              isIcon={ true }
              isSelected={ selections.includes(id) }/>
        })
    }
    {
        fxIds.map(id => {
          let sceneObject = sceneObjects[id]
          return <Impact
              key={ id }
              sceneObject={ sceneObject }
              isIcon={ true }
              isSelected={ selections.includes(id) }/>
        })
    }
    {
        fontMesh && iconIds.map((object, index) => {
          let sceneObject = sceneObjects[object]
          return <IconsComponent
              key={ index }
              type={ sceneObject.type }
              text={ sceneObject.name ? sceneObject.name : sceneObject.displayName }
              sceneObject={ sceneObject }
              fontMesh={ fontMesh }
              isSelected={ selections.includes(sceneObject.id) }/>
        })
    }
    {
        fontMesh && camerasIds.map(( object, index) => {
            let sceneObject = sceneObjects[object]
            return <CameraIcon
                key={ index }
                type={ sceneObject.type }
                text={ sceneObject.name || sceneObject.displayName }
                sceneObject={ sceneObject }
                mainCamera={ mainRenderData.camera }
                isSelected={ selections.includes(sceneObject.id) }
                fontMesh={ fontMesh } 
                autofitOrtho={ autofitOrtho } />
        })
    }
    {
        fontMesh && camerasIds.map(id => {
            let sceneObject = sceneObjects[id]
            let keys = sceneObject.keyframes
            // while the "Camera move" panel previews this camera, its old path gives way to the preview
            if (movePanel.preview && movePanel.preview.cameraId === id) return null
            return Array.isArray(keys) && keys.length >= 2
              ? <CameraMoveGhost key={ 'ghost-' + id } sceneObject={ sceneObject } fontMesh={ fontMesh }/>
              : null
        })
    }
    {
        fontMesh && movePanel.preview && <MovePreviewPath keys={ movePanel.preview.keys } fontMesh={ fontMesh }/>
    }
    {
      <Room width={ world.room.width }
        length={ world.room.length }
        height={ world.room.height }
        visible={ world.room.visible }
        isTopDown={ true } />
    }

      <RemoteProvider>
        <RemoteClients
          Component={XRClient}
        />
      </RemoteProvider>
    </group>
    })
)
export default SceneManagerR3fSmall
