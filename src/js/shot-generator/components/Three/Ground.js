import * as THREE from 'three'
import React, { useMemo } from 'react'
import { SHOT_LAYERS } from '../../utils/ShotLayers'
import { gridTexture, GRID_TILE } from '../../utils/groundMode'

// 200 m, centred: the grid lines lie on whole metres and every GRID_TILE m, like room and top view
const SIZE = 200

const Ground = React.memo(({ objRef, visible }) => {
  const texture = useMemo(() => {
    const tex = gridTexture('light').clone()
    tex.needsUpdate = true
    tex.offset.set(0, 0)
    tex.repeat.set(SIZE / GRID_TILE, SIZE / GRID_TILE)
    return tex
  }, [])

  return <mesh
    ref={ objRef } 
    // slightly offset to allow for outlines
    position={ [0, -0.03, 0] }
    rotation={ [-Math.PI / 2, 0, 0] }
    userData={{
      type: "ground"
    }}
    onUpdate={self => (self.layers.enable(SHOT_LAYERS))}
    visible={ visible }
  >
    <planeBufferGeometry attach="geometry" args={ [SIZE, SIZE, 32] } />
    <meshToonMaterial attach="material" side={ THREE.FrontSide } >
      <primitive attach="map" object={ texture } />
    </meshToonMaterial>
  </mesh>
})

export default Ground
