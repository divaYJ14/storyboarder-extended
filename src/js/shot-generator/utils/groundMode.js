// Ground in the free view: dark (default) or light like the shot image.
// Only the free view's render call swaps the background and ground material and restores both
// right afterwards. Shot image, "All cameras" and Save to Board see the scene unchanged and light.
import * as THREE from 'three'
import { useState, useEffect } from 'react'

const KEY = 'sg.ground'
const read = () => { try { return localStorage.getItem(KEY) === 'light' ? 'light' : 'dark' } catch (e) { return 'dark' } }
let mode = read()
const subs = new Set()

export const getGround = () => mode
export const setGround = m => {
  mode = m === 'light' ? 'light' : 'dark'
  try { localStorage.setItem(KEY, mode) } catch (e) {}
  subs.forEach(f => f(mode))
}
export const useGround = () => {
  const [m, set] = useState(mode)
  useEffect(() => { subs.add(set); set(mode); return () => { subs.delete(set) } }, [])
  return m
}

export const DARK_BG = '#1c1c1c'
export const DARK_FLOOR = '#2b2b2b'
export const DARK_GRID = '#3a3a3a'

let darkMaterial = null
const getDarkMaterial = src => {
  if (!darkMaterial) {
    const c = document.createElement('canvas')
    c.width = c.height = 256
    const g = c.getContext('2d')
    g.fillStyle = DARK_FLOOR
    g.fillRect(0, 0, 256, 256)
    g.fillStyle = DARK_GRID
    g.fillRect(0, 0, 256, 4) // line as in grid_floor_1.png (at the tile edge)
    g.fillRect(0, 0, 4, 256)
    const tex = new THREE.CanvasTexture(c)
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping
    tex.anisotropy = 8
    // unlit, so the colors are exact
    darkMaterial = new THREE.MeshBasicMaterial({ map: tex, side: THREE.FrontSide })
  }
  const srcMap = src && src.map
  if (srcMap) darkMaterial.map.repeat.copy(srcMap.repeat)
  return darkMaterial
}

const darkBg = new THREE.Color(DARK_BG)
let groundCache = null
const isGround = o => o.userData && o.userData.type === 'ground'
// The ground lives in the root group of the large viewport (scene.children[0]), not directly in the scene
const findGround = scene => {
  if (groundCache && groundCache.parent && (groundCache.parent === scene || groundCache.parent.parent === scene)) return groundCache
  groundCache = scene.children.find(isGround) || null
  for (let i = 0; !groundCache && i < scene.children.length; i++) groundCache = (scene.children[i].children || []).find(isGround) || null
  return groundCache
}

let darkWall = null
let darkRoomFloor = null
const getDarkRoomFloor = src => {
  if (!darkRoomFloor) {
    const base = getDarkMaterial(null)
    darkRoomFloor = new THREE.MeshBasicMaterial({ map: base.map.clone(), side: THREE.FrontSide })
    darkRoomFloor.map.needsUpdate = true
  }
  if (src && src.map) darkRoomFloor.map.repeat.copy(src.map.repeat)
  return darkRoomFloor
}
const getDarkWall = () => {
  if (!darkWall) {
    darkWall = new THREE.MeshBasicMaterial({ color: '#333333', side: THREE.FrontSide })
  }
  return darkWall
}
let roomCache = null
const isRoom = o => o.userData && o.userData.type === 'room' && o.isMesh
const findRoom = scene => {
  if (roomCache && roomCache.parent && (roomCache.parent === scene || roomCache.parent.parent === scene)) return roomCache
  roomCache = scene.children.find(isRoom) || null
  for (let i = 0; !roomCache && i < scene.children.length; i++) roomCache = (scene.children[i].children || []).find(isRoom) || null
  return roomCache
}

// Swaps background, ground and room for exactly the render call fn and restores them afterwards.
// The room floor is the ground when World › Room is "Limited", so it follows the tone too.
export const withGround = (scene, fn) => {
  if (mode !== 'dark' || !scene) return fn()
  const bg = scene.background
  const ground = findGround(scene)
  const mat = ground && ground.material
  const room = findRoom(scene)
  const roomMat = room && room.material
  // World › Fog fades into the background color, so it follows the dark background in this pass
  const fogColor = scene.fog && scene.fog.color ? scene.fog.color.clone() : null
  if (fogColor) scene.fog.color.copy(darkBg)
  scene.background = darkBg
  if (ground) ground.material = getDarkMaterial(mat)
  if (room && roomMat) {
    const floor = getDarkRoomFloor(Array.isArray(roomMat) ? roomMat[0] : roomMat)
    room.material = Array.isArray(roomMat) ? roomMat.map((m, i) => i === 0 ? floor : getDarkWall()) : floor
  }
  try { return fn() } finally {
    scene.background = bg
    if (fogColor && scene.fog) scene.fog.color.copy(fogColor)
    if (ground) ground.material = mat
    if (room && roomMat) room.material = roomMat
  }
}
