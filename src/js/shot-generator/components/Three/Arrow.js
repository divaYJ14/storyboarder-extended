import * as THREE from 'three'
import React, { useEffect, useMemo, useRef } from 'react'
import { useThree, useFrame } from 'react-three-fiber'
import { SHOT_LAYERS } from '../../utils/ShotLayers'
import { axis } from "../../../shared/IK/utils/TransformControls"
import { createBandpfeilGeometries } from '../../utils/bandpfeil'

const SELECTED_COLOR = 0x7c6aef

// Punkte sind lokal zum Pfeil gespeichert, in Redux-Koordinaten (y = Tiefe, z = Hoehe)
const toVectors = points => points.map(p => new THREE.Vector3(p.x, p.z, p.y))

const Arrow = React.memo(({ sceneObject, isSelected, isIcon, ...props }) => {
  const ref = useRef()
  const { camera } = useThree()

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

  const { x, y, z, visible, rotation, locked, blocked, points, width, headLength, facing, color, outlineColor } = sceneObject
  // In der Draufsicht immer flach, sonst dreht sich das Band zur Kamera dieser Ansicht
  const effectiveFacing = isIcon ? 0 : facing

  const lastCameraMatrix = useRef(new THREE.Matrix4())
  const rebuild = () => {
    if (!ref.current || !points || points.length < 2) return
    let cameraPosition = null
    if (effectiveFacing > 0) {
      ref.current.updateMatrixWorld(true)
      cameraPosition = ref.current.worldToLocal(camera.getWorldPosition(new THREE.Vector3()))
    }
    const { fill, outline } = createBandpfeilGeometries({
      points: toVectors(points), width, headLength, facing: effectiveFacing, cameraPosition
    })
    fillMesh.geometry.dispose()
    fillMesh.geometry = fill
    outlineMesh.geometry.dispose()
    outlineMesh.geometry = outline || new THREE.BufferGeometry()
    lastCameraMatrix.current.copy(camera.matrixWorld)
  }

  useEffect(rebuild, [points, width, headLength, effectiveFacing, x, y, z, rotation.y])

  // Kamera-zugewandte Pfeile neu bauen, wenn sich die (Shot-)Kamera bewegt
  useFrame(() => {
    if (effectiveFacing > 0 && !camera.matrixWorld.equals(lastCameraMatrix.current)) rebuild()
  })

  useEffect(() => {
    fillMaterial.color.set(color)
    outlineMaterial.color.set(isSelected && !isIcon ? SELECTED_COLOR : outlineColor)
  }, [color, outlineColor, isSelected])

  useEffect(() => {
    if (isIcon) return
    if (sceneObject.visibleToCam) ref.current.traverse(child => child.layers.enable(SHOT_LAYERS))
    else ref.current.traverse(child => child.layers.disable(SHOT_LAYERS))
  }, [ref.current, sceneObject.visibleToCam])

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
    </group>
  )
})

export default Arrow
