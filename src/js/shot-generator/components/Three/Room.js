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
// A grid line lying exactly on a room edge (corner, floor/wall seam) would show only its half on each
// face. Edge coordinates within half a line width of a metre line are pushed outwards by that half
// width, so every face shows the full line (the stretch is a few mm, invisible).
const LINE_HALF = 2 / 512 * GRID_TILE // 4 px line on the 512 px tile
const MAJOR_HALF = 4 / 512 * GRID_TILE // 8 px tile-edge line
const nudge = (s, dir) => {
  const k = Math.round(s)
  const half = k % GRID_TILE === 0 ? MAJOR_HALF : LINE_HALF
  return Math.abs(s - k) < half ? k + dir * half : s
}
const worldUVs = mesh => {
  mesh.updateMatrix()
  const geo = mesh.geometry
  if (!geo.faces || !geo.faceVertexUvs) return
  const uvs = geo.faceVertexUvs[0]
  geo.faces.forEach((face, fi) => {
    if (!uvs[fi]) return
    n.copy(face.normal).transformDirection(mesh.matrix)
    const ax = Math.abs(n.x), ay = Math.abs(n.y)
    const pts = [face.a, face.b, face.c].map(vi => {
      v.copy(geo.vertices[vi]).applyMatrix4(mesh.matrix)
      if (ay > 0.5) return [v.x, v.z]
      if (ax > 0.5) return [v.z, v.y]
      return [v.x, v.y]
    })
    const lo = [0, 1].map(i => Math.min(...pts.map(p => p[i])))
    const hi = [0, 1].map(i => Math.max(...pts.map(p => p[i])))
    pts.forEach((p, k) => {
      const uv = uvs[fi][k]
      if (!uv) return
      const c = [0, 1].map(i => {
        if (hi[i] - lo[i] < 1e-6) return p[i]
        if (Math.abs(p[i] - lo[i]) < 1e-6) return nudge(p[i], -1)
        if (Math.abs(p[i] - hi[i]) < 1e-6) return nudge(p[i], 1)
        return p[i]
      })
      uv.set(c[0] / GRID_TILE, c[1] / GRID_TILE)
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
