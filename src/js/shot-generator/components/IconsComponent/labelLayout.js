import * as THREE from 'three'

// Draufsicht dunkel (UI-Ueberarbeitung Paket 2, 2026-11-14)
// Beschriftungen und Symbole der Draufsicht werden pro Bild an die Kamera angepasst:
//  - Kamera mit userData.labelPx (Draufsicht im Panel oder gross im Hauptbereich): dunkles Thema,
//    Namen ~labelPx Pixel gross, grau (#999, gewaehlt hell), bei Kollision versetzt.
//  - Kamera ohne labelPx (Board-Export "Camera plot"): urspruengliches helles Thema, Weltgroesse, kein Versatz.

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

// Faktor, um den die Weltgroesse der Schrift skaliert wird, damit sie labelPx Pixel gross ist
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

// onBeforeRender jeder Beschriftung
export function labelBeforeRender (renderer, scene, camera) {
  const dark = isDarkTopView(camera)
  const owner = this.parent
  // Versatz bei Kollision in jeder Draufsicht (Panel und Board-Export "Camera plot"), Farben nur im dunklen Thema
  const ortho = !!(camera && camera.isOrthographicCamera)
  if (ortho && scene) {
    // Einmal pro Rendervorgang alle Beschriftungen der Szene anordnen (erste Beschriftung loest es aus)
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

// onBeforeRender der Strich-Sprites (Bildwinkel der Kamera): auf dunklem Grund grau statt schwarz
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

// Ordnet alle Beschriftungen in Bildschirm-Pixeln an: Standard rechts vom Symbol; kollidiert das mit
// einem schon gesetzten Namen oder einem fremden Symbol, werden links, oben, unten und gestaffelte
// Positionen probiert. Ergebnis als Weltversatz in group.userData.labelShift.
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
    // Symbol als Hindernis (Sprite-Groesse in Welt -> Pixel)
    const ws = new THREE.Vector3().setFromMatrixScale(g.icon.matrixWorld)
    const r = Math.max(4, Math.max(Math.abs(ws.x), Math.abs(ws.y)) * pxPerWorld / 2)
    const iconRect = { x0: anchor.x - r, y0: anchor.y - r, x1: anchor.x + r, y1: anchor.y + r }
    // Textblock an der Standardposition messen
    let rect = null
    g.textMeshes.forEach(({ value: mesh }) => {
      if (!mesh.visible || !mesh.userData.labelBase || !mesh.userData.text) return
      placeText(mesh, labelFactor(mesh, renderer, camera), null)
      if (!mesh.geometry.boundingBox || mesh.geometry.__bbText !== mesh.userData.text) {
        mesh.geometry.computeBoundingBox()
        mesh.geometry.__bbText = mesh.userData.text
      }
      const bb = mesh.geometry.boundingBox
      // leere Zeile (z. B. fehlende Zusatzzeile) hat keine Ausdehnung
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

  // Reihenfolge stabil: Gewaehltes zuerst (behaelt seinen Platz), dann von links oben nach rechts unten
  items.sort((a, b) => (b.g.selected ? 1 : 0) - (a.g.selected ? 1 : 0) || a.anchor.x - b.anchor.x || a.anchor.y - b.anchor.y)

  const placed = []
  items.forEach(it => {
    const { rect, anchor, r } = it
    const w = rect.x1 - rect.x0, h = rect.y1 - rect.y0
    const mirrorDx = (anchor.x - (rect.x1 - anchor.x)) - rect.x0 // gleicher Abstand, links vom Symbol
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
      // ausserhalb des Bildes zaehlt auch als Kollision
      cost += Math.max(0, -cr.x0) * h + Math.max(0, cr.x1 - W) * h + Math.max(0, -cr.y0) * w + Math.max(0, cr.y1 - H) * w
      if (!best || cost < best.cost) best = { dx, dy, cost, cr }
      if (cost === 0) break
    }
    placed.push(best.cr)
    // Bildschirm rechts = Welt +X, Bildschirm unten = Welt +Z (Kamera schaut von oben, rotation.x = -PI/2)
    it.g.userData.labelShift = { x: best.dx / pxPerWorld, z: best.dy / pxPerWorld }
    it.g.userData.labelRect = { x0: Math.round(best.cr.x0), y0: Math.round(best.cr.y0), x1: Math.round(best.cr.x1), y1: Math.round(best.cr.y1) }
  })
}
