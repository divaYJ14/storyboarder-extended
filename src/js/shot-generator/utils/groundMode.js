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

// Swaps background and ground for exactly the render call fn and restores both afterwards
export const withGround = (scene, fn) => {
  if (mode !== 'dark' || !scene) return fn()
  const bg = scene.background
  const ground = findGround(scene)
  const mat = ground && ground.material
  scene.background = darkBg
  if (ground) ground.material = getDarkMaterial(mat)
  try { return fn() } finally {
    scene.background = bg
    if (ground) ground.material = mat
  }
}
