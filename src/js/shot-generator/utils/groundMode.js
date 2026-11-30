// World › Ground › Tone: dark (default) or light.
// The working views (shot camera, free view, "All cameras") render through withGround, which swaps
// background, ground and room materials for that one render call and restores them right afterwards.
// Save to Board renders without it and always shows the light tone (printable boards).
import * as THREE from 'three'
import { useState, useEffect } from 'react'
import { hazedBackground } from './haze'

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

// One grid for every view: a texture tile is GRID_TILE metres with a line every metre and a
// stronger line on the tile edge, like the top view grid (1 m / 5 m). Ground and room map it in
// world metres (Ground.js: repeat over its size, Room.js: world UVs), so the lines meet the same
// spots in shot camera, free view and top view, whatever Room/Ground combination is set.
export const GRID_TILE = 5
const GRID_PX = 512
const GRID_COLORS = {
  // "Light": the mid grey of the former limited room, lit like the rest of the scene
  light: { fill: '#4a4a4a', line: '#3c3c3c', major: '#303030' },
  // "Dark": unlit, so the colors are exact
  dark: { fill: DARK_FLOOR, line: DARK_GRID, major: '#4a4a4a' },
  darkWall: { fill: '#333333', line: '#404040', major: '#4e4e4e' }
}
const gridCache = {}
export const gridTexture = tone => {
  if (gridCache[tone]) return gridCache[tone]
  const c = GRID_COLORS[tone] || GRID_COLORS.light
  const cv = document.createElement('canvas')
  cv.width = cv.height = GRID_PX
  const g = cv.getContext('2d')
  g.fillStyle = c.fill
  g.fillRect(0, 0, GRID_PX, GRID_PX)
  const step = GRID_PX / GRID_TILE
  // lines centred on their position; the edge line is split over both borders so it tiles seamlessly
  const line = (pos, w, color) => {
    g.fillStyle = color
    g.fillRect(pos - w / 2, 0, w, GRID_PX)
    g.fillRect(0, pos - w / 2, GRID_PX, w)
  }
  for (let i = 1; i < GRID_TILE; i++) line(i * step, 4, c.line)
  line(0, 8, c.major)
  line(GRID_PX, 8, c.major)
  const tex = new THREE.CanvasTexture(cv)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.anisotropy = 8
  gridCache[tone] = tex
  return tex
}

const copyMapping = (dst, src) => {
  if (!src || !src.map) return
  dst.map.repeat.copy(src.map.repeat)
  dst.map.offset.copy(src.map.offset)
}

let darkMaterial = null
const getDarkMaterial = src => {
  if (!darkMaterial) {
    darkMaterial = new THREE.MeshBasicMaterial({ map: gridTexture('dark').clone(), side: THREE.FrontSide })
    darkMaterial.map.needsUpdate = true
  }
  copyMapping(darkMaterial, src)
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
    darkRoomFloor = new THREE.MeshBasicMaterial({ map: gridTexture('dark').clone(), side: THREE.FrontSide })
    darkRoomFloor.map.needsUpdate = true
  }
  copyMapping(darkRoomFloor, src)
  return darkRoomFloor
}
const getDarkWall = src => {
  if (!darkWall) {
    darkWall = new THREE.MeshBasicMaterial({ map: gridTexture('darkWall').clone(), side: THREE.FrontSide })
    darkWall.map.needsUpdate = true
  }
  copyMapping(darkWall, src)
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
  // World › Atmosphere › Haze: an own colour stays, the Auto colour turns into a dim haze (AUTO_COLOR_DARK)
  // so the dark tone stays dark; the empty background takes the haze over the dark tone.
  // Other fog (none today) follows the dark background.
  const isHaze = !!(scene.fog && scene.fog.isHaze)
  const hazeDark = isHaze && scene.userData.haze && scene.userData.haze.darkColor
  const fogColor = scene.fog && scene.fog.color && (!isHaze || hazeDark) ? scene.fog.color.clone() : null
  if (fogColor) scene.fog.color.copy(hazeDark || darkBg)
  scene.background = isHaze ? hazedBackground(scene, darkBg, scene.fog.color) : darkBg
  if (ground) ground.material = getDarkMaterial(mat)
  if (room && roomMat) {
    const floor = getDarkRoomFloor(Array.isArray(roomMat) ? roomMat[0] : roomMat)
    room.material = Array.isArray(roomMat) ? roomMat.map((m, i) => i === 0 ? floor : getDarkWall(m)) : floor
  }
  try { return fn() } finally {
    scene.background = bg
    if (fogColor && scene.fog) scene.fog.color.copy(fogColor)
    if (ground) ground.material = mat
    if (room && roomMat) room.material = roomMat
  }
}
