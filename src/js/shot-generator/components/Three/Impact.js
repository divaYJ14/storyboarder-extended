import * as THREE from 'three'
import React, { useEffect, useMemo, useRef } from 'react'
import { useFrame } from 'react-three-fiber'
import { SHOT_LAYERS } from '../../utils/ShotLayers'
import { createImpact, resolveSmoke } from '../../utils/impactFx'
import { fxStateTime, registerFx } from '../../utils/fxClock'
import log from '../../../shared/storyboarder-electron-log'

const SELECTED_COLOR = 0x7c6aef
const noRaycast = () => {}

// Bullet impact (type 'fx', fxType 'impact'): hole, splinters, flash, dust cloud.
// Everything is computed from seed + time, so the timeline can scrub back and forth.
// isIcon (top view): only a flat marker with the wall direction, no effect.
const Impact = React.memo(({ sceneObject, isSelected, isIcon }) => {
  const ref = useRef()
  const { id, x, y, z, visible, visibleToCam, locked, blocked } = sceneObject
  const seed = sceneObject.seed || 1
  const smoke = sceneObject.smoke == null ? 1 : sceneObject.smoke
  const size = sceneObject.size || 1
  const normal = sceneObject.normal || { x: 0, y: 1, z: 0 }
  // Redux normal (y = depth, z = height) -> Three (x, z, y)
  // smoke shape (preset or custom values); older scenes without these fields get the default preset (Spray)
  const smokeParams = useMemo(() => resolveSmoke(sceneObject), [sceneObject.smokePreset, sceneObject.smokeParams])
  const nThree = useMemo(() => new THREE.Vector3(normal.x, normal.z, normal.y).normalize(), [normal.x, normal.y, normal.z])

  const startTimeRef = useRef(sceneObject.startTime || 0)
  startTimeRef.current = sceneObject.startTime || 0

  const fx = useMemo(() => {
    if (isIcon) return null
    try {
      const f = createImpact(THREE, { seed, smoke, smokeParams, normal: nThree, height: z, size })
      // effect parts are not clickable themselves (pick sphere below), and never in the outline pass
      f.root.traverse(o => { o.raycast = noRaycast })
      return f
    } catch (err) {
      log.error('Impact: effect could not be built', err)
      return null
    }
  }, [seed, isIcon])

  useEffect(() => () => { if (fx) fx.dispose() }, [fx])

  // amount and shape only change instance values (fixed instance count) -> no rebuild, no shader compile
  useEffect(() => {
    if (!fx) return
    try { fx.setSmoke(smokeParams, smoke) } catch (err) { log.error('Impact: setSmoke failed', err) }
  }, [fx, smokeParams, smoke])

  useEffect(() => {
    if (!fx) return
    try { fx.setFrame(nThree, z, size) } catch (err) { log.error('Impact: setFrame failed', err) }
  }, [fx, nThree, z, size])

  useEffect(() => {
    if (!fx) return
    return registerFx({ id, fx, getStartTime: () => startTimeRef.current })
  }, [fx, id])

  const failed = useRef(false)
  useFrame(state => {
    if (!fx || failed.current) return
    if (process.env.NODE_ENV === 'development') window.__fxGl = state.gl // test access: shader program count
    try {
      fx.setTime(fxStateTime(id, startTimeRef.current))
    } catch (err) {
      failed.current = true
      log.error('Impact: setTime failed', err)
    }
  })

  // pick sphere (invisible, raycaster in three r115 ignores visibility) + selection ring (layer 0 only)
  const helpers = useMemo(() => {
    const g = new THREE.Group()
    const pick = new THREE.Mesh(new THREE.SphereBufferGeometry(1, 10, 8), new THREE.MeshBasicMaterial())
    pick.visible = false
    pick.userData.fxPick = true
    g.add(pick)
    const pts = []
    for (let i = 0; i <= 48; i++) { const a = i / 48 * Math.PI * 2; pts.push(new THREE.Vector3(Math.cos(a), Math.sin(a), 0)) }
    const ring = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(pts),
      new THREE.LineBasicMaterial({ color: SELECTED_COLOR, depthTest: false, transparent: true })
    )
    ring.renderOrder = 10
    ring.raycast = noRaycast
    g.add(ring)
    return { g, pick, ring }
  }, [])
  useEffect(() => () => helpers.g.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose() }), [])

  useEffect(() => {
    helpers.pick.scale.setScalar(0.15 * size)
    helpers.ring.scale.setScalar(0.14 * size)
    helpers.ring.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), nThree)
    helpers.ring.position.copy(nThree).multiplyScalar(0.004)
    helpers.ring.visible = !!isSelected
  }, [size, nThree, isSelected])

  // top view icon: flat disc + line in the wall direction
  const icon = useMemo(() => {
    if (!isIcon) return null
    const g = new THREE.Group()
    const disc = new THREE.Mesh(new THREE.CircleBufferGeometry(0.12, 20), new THREE.MeshBasicMaterial({ color: 0xffffff }))
    disc.rotation.x = -Math.PI / 2
    g.add(disc)
    const line = new THREE.Mesh(new THREE.PlaneBufferGeometry(0.035, 0.35), new THREE.MeshBasicMaterial({ color: 0xffffff }))
    line.rotation.x = -Math.PI / 2
    line.position.z = 0.175
    const lineHolder = new THREE.Group()
    lineHolder.add(line)
    g.add(lineHolder)
    g.traverse(child => child.layers.enable(SHOT_LAYERS))
    return { g, disc, lineHolder }
  }, [isIcon])
  useEffect(() => {
    if (!icon) return
    icon.lineHolder.rotation.y = Math.atan2(nThree.x, nThree.z)
    icon.lineHolder.visible = Math.abs(nThree.y) < 0.95
    const c = isSelected ? SELECTED_COLOR : 0xffffff
    icon.disc.material.color.set(c)
    icon.lineHolder.children[0].material.color.set(c)
  }, [icon, nThree, isSelected])

  useEffect(() => {
    if (isIcon || !ref.current) return
    ref.current.traverse(child => {
      if (visibleToCam) child.layers.enable(SHOT_LAYERS)
      else child.layers.disable(SHOT_LAYERS)
    })
    // selection helpers never in the board image
    helpers.g.traverse(child => child.layers.disable(SHOT_LAYERS))
  }, [fx, visibleToCam])

  return (
    <group
      ref={ ref }
      onController={ visible ? () => null : null }
      userData={{ type: 'fx', id, locked, blocked }}
      visible={ visible }
      position={ [x, z, y] }
    >
      { fx && <primitive object={ fx.root }/> }
      { !isIcon && <primitive object={ helpers.g }/> }
      { icon && <primitive object={ icon.g }/> }
    </group>
  )
})

export default Impact
