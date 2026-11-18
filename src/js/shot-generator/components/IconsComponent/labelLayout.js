import * as THREE from 'three'

// Dark top view
// Labels and symbols of the top view are adapted to the camera every frame:
//  - camera with userData.labelPx (top view in the panel or large in the main area): dark theme,
//    names ~labelPx pixels high, gray (#999, light when selected), offset on collision.
//  - camera without labelPx (board export "Camera plot"): original light theme, world size, no offset.

const rootStyle = () => (typeof document !== 'undefined' ? getComputedStyle(document.documentElement) : null)
export const token = (name, fallback) => {
  const s = rootStyle()
  const v = s && s.getPropertyValue(name).trim()
  return v || fallback
}

let colors = null
export const topViewColors = () => {
  if (!colors) {
    colors = {
      bg: new THREE.Color(token('--bg-0', '#1f1f1f')),
      grid: new THREE.Color(token('--bg-1', '#2a2a2a')),
      gridMajor: new THREE.Color(token('--bg-2', '#3a3a3a')),
      text: new THREE.Color(token('--text', '#ececec')),
      text2: new THREE.Color(token('--text-2', '#999999')),
      line: new THREE.Color(token('--text-3', '#6b6b6b')),
      accent: token('--accent', '#7c6aef'),
      black: new THREE.Color('#000000')
    }
  }
  return colors
}

export const isDarkTopView = camera => !!(camera && camera.isOrthographicCamera && camera.userData && camera.userData.labelPx)

const rendererSize = new THREE.Vector2()

// Factor by which the font's world size is scaled so it is labelPx pixels high
const labelFactor = (mesh, renderer, camera) => {
  const base = mesh.userData.labelBase
  const px = camera.userData && camera.userData.labelPx
  if (!px || !camera.isOrthographicCamera) return 1
  renderer.getSize(rendererSize)
  const worldPerPx = (camera.right - camera.left) / (camera.zoom || 1) / Math.max(1, rendererSize.x)
  const fontSize = (mesh.geometry._opt && mesh.geometry._opt.font && mesh.geometry._opt.font.info.size) || 82
  return (px * (base.scale / 0.006) * worldPerPx / fontSize) / base.scale
}

const placeText = (mesh, k, shift) => {
  const base = mesh.userData.labelBase
  const sx = shift ? shift.x : 0, sz = shift ? shift.z : 0
  mesh.scale.set(base.scale * k, base.scale * k, base.scale * k)
  mesh.position.set(base.x + sx, base.y, base.z * k + sz)
  mesh.updateMatrixWorld(true)
}

// onBeforeRender of every label
export function labelBeforeRender (renderer, scene, camera) {
  const dark = isDarkTopView(camera)
  const owner = this.parent
  // Offset on collision in every top view (panel and board export "Camera plot"), colors only in the dark theme
  const ortho = !!(camera && camera.isOrthographicCamera)
  if (ortho && scene) {
    // Arrange all labels of the scene once per render (the first label triggers it)
    const key = renderer.info.render.frame + ':' + camera.uuid
    if (scene.userData.__labelKey !== key) {
      scene.userData.__labelKey = key
      layoutLabels(scene, camera, renderer)
    }
  }
  const k = labelFactor(this, renderer, camera)
  placeText(this, k, ortho && owner && owner.userData.labelShift)
  const u = this.material.uniforms && this.material.uniforms.color
  if (u) {
    const c = topViewColors()
    u.value.copy(dark ? (owner && owner.selected ? c.text : c.text2) : c.black)
  }
}

// onBeforeRender of the line sprites (camera field of view): gray instead of black on a dark background
export function lineSpriteBeforeRender (renderer, scene, camera) {
  const c = topViewColors()
  this.material.color.copy(isDarkTopView(camera) ? c.line : c.black)
}

const _v = new THREE.Vector3()
const _box = new THREE.Box3()
const _corner = new THREE.Vector3()

const toPx = (p, camera, W, H) => {
  _v.copy(p).project(camera)
  return { x: (_v.x + 1) / 2 * W, y: (1 - _v.y) / 2 * H }
}

const overlap = (a, b) => {
  const w = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)
  const h = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0)
  return (w > 0 && h > 0) ? w * h : 0
}

const shiftRect = (r, dx, dy) => ({ x0: r.x0 + dx, y0: r.y0 + dy, x1: r.x1 + dx, y1: r.y1 + dy })

// Arranges all labels in screen pixels: default to the right of the symbol; if that collides with
// an already placed name or another symbol, left, top, bottom and staggered
// positions are tried. The result is stored as a world offset in group.userData.labelShift.
export function layoutLabels (scene, camera, renderer) {
  renderer.getSize(rendererSize)
  const W = Math.max(1, rendererSize.x), H = Math.max(1, rendererSize.y)
  const pxPerWorld = W / ((camera.right - camera.left) / (camera.zoom || 1))
  if (!isFinite(pxPerWorld) || pxPerWorld <= 0) return

  const groups = []
  scene.traverseVisible(o => {
    if (o.isIconSprites && o.textMeshes && o.textMeshes.length && o.icon) groups.push(o)
  })
  if (!groups.length) return

  const gap = 3
  const items = groups.map(g => {
    g.updateMatrixWorld(true)
    const anchorW = new THREE.Vector3().setFromMatrixPosition(g.icon.matrixWorld)
    const anchor = toPx(anchorW, camera, W, H)
    // symbol as an obstacle (sprite size in world -> pixels)
    const ws = new THREE.Vector3().setFromMatrixScale(g.icon.matrixWorld)
    const r = Math.max(4, Math.max(Math.abs(ws.x), Math.abs(ws.y)) * pxPerWorld / 2)
    const iconRect = { x0: anchor.x - r, y0: anchor.y - r, x1: anchor.x + r, y1: anchor.y + r }
    // Measure the text block at the default position
    let rect = null
    g.textMeshes.forEach(({ value: mesh }) => {
      if (!mesh.visible || !mesh.userData.labelBase || !mesh.userData.text) return
      placeText(mesh, labelFactor(mesh, renderer, camera), null)
      if (!mesh.geometry.boundingBox || mesh.geometry.__bbText !== mesh.userData.text) {
        mesh.geometry.computeBoundingBox()
        mesh.geometry.__bbText = mesh.userData.text
      }
      const bb = mesh.geometry.boundingBox
      // an empty line (e.g. a missing extra line) has no extent
      if (!bb || bb.isEmpty() || !isFinite(bb.min.x) || !isFinite(bb.max.x)) return
      _box.copy(bb).applyMatrix4(mesh.matrixWorld)
      for (let i = 0; i < 8; i++) {
        _corner.set(i & 1 ? _box.max.x : _box.min.x, i & 2 ? _box.max.y : _box.min.y, i & 4 ? _box.max.z : _box.min.z)
        const p = toPx(_corner, camera, W, H)
        if (!rect) rect = { x0: p.x, y0: p.y, x1: p.x, y1: p.y }
        else { rect.x0 = Math.min(rect.x0, p.x); rect.y0 = Math.min(rect.y0, p.y); rect.x1 = Math.max(rect.x1, p.x); rect.y1 = Math.max(rect.y1, p.y) }
      }
    })
    return { g, anchor, r, iconRect, rect }
  }).filter(it => it.rect)

  // Stable order: selected first (keeps its place), then from top left to bottom right
  items.sort((a, b) => (b.g.selected ? 1 : 0) - (a.g.selected ? 1 : 0) || a.anchor.x - b.anchor.x || a.anchor.y - b.anchor.y)

  const placed = []
  items.forEach(it => {
    const { rect, anchor, r } = it
    const w = rect.x1 - rect.x0, h = rect.y1 - rect.y0
    const mirrorDx = (anchor.x - (rect.x1 - anchor.x)) - rect.x0 // same distance, to the left of the symbol
    const midDx = (anchor.x - w / 2) - rect.x0
    const cands = [
      [0, 0],
      [mirrorDx, 0],
      [midDx, (anchor.y - r - gap - h) - rect.y0],
      [midDx, (anchor.y + r + gap) - rect.y0]
    ]
    for (let n = 1; n <= 4; n++) {
      const dy = n * (h + gap)
      cands.push([0, dy], [0, -dy], [mirrorDx, dy], [mirrorDx, -dy])
    }
    const obstacles = placed.concat(items.filter(o => o !== it).map(o => o.iconRect))
    let best = null
    for (const [dx, dy] of cands) {
      const cr = shiftRect(rect, dx, dy)
      let cost = 0
      for (const o of obstacles) cost += overlap(cr, o)
      // outside the image also counts as a collision
      cost += Math.max(0, -cr.x0) * h + Math.max(0, cr.x1 - W) * h + Math.max(0, -cr.y0) * w + Math.max(0, cr.y1 - H) * w
      if (!best || cost < best.cost) best = { dx, dy, cost, cr }
      if (cost === 0) break
    }
    placed.push(best.cr)
    // Screen right = world +X, screen down = world +Z (camera looks from above, rotation.x = -PI/2)
    it.g.userData.labelShift = { x: best.dx / pxPerWorld, z: best.dy / pxPerWorld }
    it.g.userData.labelRect = { x0: Math.round(best.cr.x0), y0: Math.round(best.cr.y0), x1: Math.round(best.cr.x1), y1: Math.round(best.cr.y1) }
  })
}
