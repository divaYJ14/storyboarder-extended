import * as THREE from 'three'
import React, { useMemo } from 'react'
import buildSquareRoom from '../../utils/build-square-room'
import { SHOT_LAYERS } from '../../utils/ShotLayers'
import { useUpdate } from 'react-three-fiber'
import { gridTexture, GRID_TILE } from '../../utils/groundMode'

// Texture coordinates in world metres / GRID_TILE: floor and ceiling (x, z), walls (along the wall, height).
// So the room grid has the same size and position as the endless ground and the top view grid.
const v = new THREE.Vector3()
const n = new THREE.Vector3()
const worldUVs = mesh => {
  mesh.updateMatrix()
  const geo = mesh.geometry
  if (!geo.faces || !geo.faceVertexUvs) return
  const uvs = geo.faceVertexUvs[0]
  geo.faces.forEach((face, fi) => {
    n.copy(face.normal).transformDirection(mesh.matrix)
    const ax = Math.abs(n.x), ay = Math.abs(n.y)
    ;[face.a, face.b, face.c].forEach((vi, k) => {
      v.copy(geo.vertices[vi]).applyMatrix4(mesh.matrix)
      const uv = uvs[fi] && uvs[fi][k]
      if (!uv) return
      if (ay > 0.5) uv.set(v.x / GRID_TILE, v.z / GRID_TILE)
      else if (ax > 0.5) uv.set(v.z / GRID_TILE, v.y / GRID_TILE)
      else uv.set(v.x / GRID_TILE, v.y / GRID_TILE)
    })
  })
  geo.uvsNeedUpdate = true
}

const wallsFactory = ({ width, height, length }) => {
  let geometry = new THREE.BoxBufferGeometry(
    width,
    height,
    length
  )
  var edges = new THREE.EdgesGeometry( geometry )
  var line = new THREE.LineSegments(
    edges,
    new THREE.LineBasicMaterial({ color: 0x999999 })
  )
  line.position.set(0, height / 2, 0)
  return line
}

const Room = React.memo(({width, length, height, visible, isTopDown = false }) => {

  const ref = useUpdate(
    self => {
      self.layers.enable(SHOT_LAYERS) 
    }
  )

  const mesh = useMemo(
    () => {
      if(isTopDown) return 
      // shared grid texture (repeat 1), mapped by worldUVs
      let mesh = buildSquareRoom(
        width,
        length,
        height,
        {
          textures: {
            wall: gridTexture('light')
          },
        }
      )
      worldUVs(mesh)
      mesh.position.y = -0.03
      return mesh
  }, [width, length, height])

  const walls = useMemo(() => {
    if(!isTopDown) return []
    return wallsFactory({width, length, height})
  }, [ width, length, height])

  return <primitive
    ref={ref}
    name="room"
    userData={{
      type: "room"
    }}
    object={!isTopDown ? mesh : walls}
    visible={visible}
  />
})

export default Room
