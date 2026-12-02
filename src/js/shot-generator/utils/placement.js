// Placement preview ("ghost before the click") for the add bar.
// The toolbar arms the mode with startPlacement({ kind, label, preset, onPlace }). While armed, a translucent
// ghost of the new object follows the mouse in the shot view, the free view and the top view and snaps
// onto the floor. Left click hands { x, y, rotation } (Redux coordinates, y = depth) to onPlace(at, keep):
// the toolbar creates the object there with the usual creators (one undo step). Shift keeps the mode on,
// R turns the ghost by 90°, Esc (or the add button again) cancels.
// Default rotation: facing the active shot camera like the old "add in front of the camera";
// a new camera looks in the same direction as the active one.
import * as THREE from 'three'
import { useEffect, useRef, useState } from 'react'
import { getEditViews, onEditViewsChange } from './editViews'
import { cancelFxPlacement } from './fxPlacement'
import { presetValues } from './arrowPresets'
import log from '../../shared/storyboarder-electron-log'

const ACCENT = 0x7c6aef
const EDGE = 0xb4a9ff
const MAX_DISTANCE = 100 // metres from the view camera; further away (horizon) shows no ghost

let pending = null // { kind, label, preset, onPlace }
let quarter = 0 // R presses (90° each)
const listeners = new Set()
const notify = () => listeners.forEach(fn => fn(pending))

export const startPlacement = opts => {
  cancelFxPlacement()
  pending = { ...opts }
  quarter = 0
  notify()
}
export const cancelPlacement = () => { if (!pending) return; pending = null; notify() }
export const isPlacing = () => !!pending
export const usePlacing = () => {
  const [value, setValue] = useState(pending)
  useEffect(() => { listeners.add(setValue); return () => listeners.delete(setValue) }, [])
  return value ? value.kind : null
}

// Shot view registered by the large scene manager. Without it (swapped views, export render)
// the toolbar falls back to adding in front of the camera right away.
let mainView = null
export const canPlace = () => !!mainView

// Top view (small scene manager): own scene graph, gets a clone of the ghost
let topView = null
const topListeners = new Set()
export const useTopViewPlacement = small => {
  const scene = small && small.scene
  const camera = small && small.camera
  const gl = small && small.gl
  useEffect(() => {
    if (!small) return
    topView = { scene, camera, gl, canvas: gl.domElement, host: gl.domElement.parentElement, top: true }
    topListeners.forEach(fn => fn())
    return () => { topView = null; topListeners.forEach(fn => fn()) }
  }, [scene, camera, gl])
}

// ---------- ghost geometry ----------

const ghostMaterials = () => ({
  fill: new THREE.MeshBasicMaterial({ color: ACCENT, transparent: true, opacity: 0.42, depthWrite: false, side: THREE.DoubleSide, fog: false }),
  edge: new THREE.LineBasicMaterial({ color: EDGE, transparent: true, opacity: 0.95, depthWrite: false, fog: false }),
  dash: new THREE.LineDashedMaterial({ color: EDGE, transparent: true, opacity: 0.95, dashSize: 0.09, gapSize: 0.06, depthWrite: false, fog: false })
})

const mesh = (geometry, m, edges = true) => {
  const g = new THREE.Group()
  g.add(new THREE.Mesh(geometry, m.fill))
  if (edges) g.add(new THREE.LineSegments(new THREE.EdgesGeometry(geometry, 25), m.edge))
  return g
}

const dashed = (points, m, loop = false) => {
  const geo = new THREE.BufferGeometry().setFromPoints(points)
  const line = loop ? new THREE.LineLoop(geo, m.dash) : new THREE.Line(geo, m.dash)
  line.computeLineDistances()
  return line
}

const FLOOR = 0.006
const circle = (r, n = 48) => [...Array(n)].map((_, i) => new THREE.Vector3(Math.cos(i / n * Math.PI * 2) * r, FLOOR, Math.sin(i / n * Math.PI * 2) * r))
const rect = (w, d) => [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]].map(([x, z]) => new THREE.Vector3(x, FLOOR, z))
const seg = (a, b) => [new THREE.Vector3(...a), new THREE.Vector3(...b)]

const at = (obj, x, y, z) => { obj.position.set(x, y, z); return obj }

// body: turns with the rotation; footprint: dashed outline on the floor
const buildGhost = (kind, opts) => {
  const m = ghostMaterials()
  const root = new THREE.Group()
  const body = new THREE.Group()
  root.add(body)
  switch (kind) {
    case 'object': {
      body.add(at(mesh(new THREE.BoxBufferGeometry(1, 1, 1), m), 0, 0.5, 0))
      body.add(dashed(rect(1, 1), m, true))
      break
    }
    case 'character': {
      const cyl = (r, h, x, y) => at(mesh(new THREE.CylinderBufferGeometry(r, r, h, 16), m), x, y, 0)
      body.add(cyl(0.075, 0.82, -0.1, 0.41), cyl(0.075, 0.82, 0.1, 0.41))
      body.add(cyl(0.17, 0.62, 0, 1.13))
      body.add(cyl(0.05, 0.6, -0.25, 1.12), cyl(0.05, 0.6, 0.25, 1.12))
      body.add(at(mesh(new THREE.SphereBufferGeometry(0.12, 20, 14), m, false), 0, 1.6, 0))
      // nose: which way the character faces
      const nose = mesh(new THREE.ConeBufferGeometry(0.035, 0.09, 10), m, false)
      nose.rotation.x = Math.PI / 2
      body.add(at(nose, 0, 1.6, 0.14))
      body.add(dashed(circle(0.35), m, true))
      body.add(dashed(seg([0, FLOOR, 0.35], [0, FLOOR, 0.55]), m))
      break
    }
    case 'camera': {
      const h = opts.height
      const cam = new THREE.Group()
      cam.add(mesh(new THREE.BoxBufferGeometry(0.2, 0.26, 0.38), m))
      const lens = mesh(new THREE.CylinderBufferGeometry(0.075, 0.09, 0.16, 18), m)
      lens.rotation.x = Math.PI / 2
      cam.add(at(lens, 0, 0, -0.27))
      // viewing direction: short dashed frustum
      const f = -1.1, w = 0.45, hh = 0.26
      ;[[-w, -hh], [w, -hh], [w, hh], [-w, hh]].forEach(([x, y]) => cam.add(dashed(seg([0, 0, -0.35], [x, y, f]), m)))
      cam.add(dashed([[-w, -hh], [w, -hh], [w, hh], [-w, hh]].map(([x, y]) => new THREE.Vector3(x, y, f)), m, true))
      body.add(at(cam, 0, h, 0))
      body.add(dashed(seg([0, FLOOR, 0], [0, h - 0.13, 0]), m))
      body.add(dashed(circle(0.28), m, true))
      body.add(dashed(seg([0, FLOOR, -0.28], [0, FLOOR, -0.5]), m))
      break
    }
    case 'light': {
      body.add(at(mesh(new THREE.SphereBufferGeometry(0.14, 20, 14), m, false), 0, 2, 0))
      const cone = mesh(new THREE.ConeBufferGeometry(0.28, 0.4, 20, 1, true), m)
      body.add(at(cone, 0, 1.72, 0))
      body.add(dashed(seg([0, FLOOR, 0], [0, 1.52, 0]), m))
      body.add(dashed(circle(0.25), m, true))
      break
    }
    case 'image': {
      body.add(at(mesh(new THREE.PlaneBufferGeometry(1, 1), m), 0, 1, 0))
      body.add(dashed(rect(1, 0.06), m, true))
      body.add(dashed(seg([0, FLOOR, 0.03], [0, FLOOR, 0.25]), m))
      break
    }
    case 'arrow': {
      // flat ribbon along the preset points (local, Redux y = depth, z = height) with a head
      const p = presetValues(opts.preset || 'walk')
      const pts = (p.points || []).map(q => new THREE.Vector3(q.x, (q.z || 0) + 0.02, q.y))
      if (pts.length >= 2) {
        const w = (p.width || 0.3) / 2
        const pos = []
        for (let i = 0; i < pts.length - 1; i++) {
          const a = pts[i], b = pts[i + 1]
          const d = new THREE.Vector3().subVectors(b, a); d.y = 0
          if (d.lengthSq() < 1e-8) continue
          d.normalize()
          const n = new THREE.Vector3(-d.z, 0, d.x).multiplyScalar(w)
          const a1 = a.clone().add(n), a2 = a.clone().sub(n), b1 = b.clone().add(n), b2 = b.clone().sub(n)
          pos.push(a1, a2, b1, b1, a2, b2)
        }
        const end = pts[pts.length - 1], prev = pts[pts.length - 2]
        const d = new THREE.Vector3().subVectors(end, prev); d.y = 0; d.normalize()
        const n = new THREE.Vector3(-d.z, 0, d.x).multiplyScalar(w * 2)
        const tip = end.clone().add(d.clone().multiplyScalar(p.headLength || 0.5))
        pos.push(end.clone().add(n), end.clone().sub(n), tip)
        const geo = new THREE.BufferGeometry().setFromPoints(pos)
        body.add(new THREE.Mesh(geo, m.fill))
        body.add(dashed(pts, m))
      }
      body.add(dashed(circle(0.08), m, true))
      break
    }
  }
  root.traverse(o => {
    o.raycast = () => {}
    o.renderOrder = 999
    o.userData.placementGhost = true
  })
  root.name = 'placement-ghost'
  root.userData.type = 'ghost'
  root.visible = false
  return root
}

// ---------- maths ----------

const floorHit = (view, clientX, clientY) => {
  const rect = view.canvas.getBoundingClientRect()
  if (!rect.width || !rect.height) return null
  const ndc = new THREE.Vector2(
    ((clientX - rect.left) / rect.width) * 2 - 1,
    -((clientY - rect.top) / rect.height) * 2 + 1
  )
  if (Math.abs(ndc.x) > 1 || Math.abs(ndc.y) > 1) return null
  view.camera.updateMatrixWorld(true)
  const raycaster = new THREE.Raycaster()
  raycaster.setFromCamera(ndc, view.camera)
  const p = raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3())
  if (!p) return null
  if (!view.top && p.distanceTo(raycaster.ray.origin) > MAX_DISTANCE) return null
  return p
}

const shotCameraPose = camera => {
  camera.updateMatrixWorld(true)
  const pos = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld)
  const dir = camera.getWorldDirection(new THREE.Vector3())
  return { pos, yaw: Math.atan2(-dir.x, -dir.z) }
}

const rotationFor = (kind, p, shot) => {
  const base = kind === 'camera'
    ? shot.yaw
    : Math.atan2(shot.pos.x - p.x, shot.pos.z - p.z)
  return base + quarter * Math.PI / 2
}

// ---------- HUD (mode pill top left, key hints at the bottom) ----------

const buildHud = label => {
  const el = document.createElement('div')
  el.className = 'place-hud'
  el.innerHTML =
    '<div class="place-hud__pill"><span class="place-hud__dot"></span><span>Placing:</span> <b></b></div>' +
    '<div class="place-hud__hints">' +
      '<span><kbd>Click</kbd>place</span>' +
      '<span><kbd>R</kbd>rotate 90°</span>' +
      '<span><kbd>Shift</kbd>place several</span>' +
      '<span><kbd>Esc</kbd>cancel</span>' +
    '</div>'
  el.querySelector('b').textContent = label
  return el
}

const mountHud = (hud, host) => {
  if (!host || hud.parentElement === host) return
  if (getComputedStyle(host).position === 'static') host.style.position = 'relative'
  // Kleine Panels (Shot-Ansicht, Draufsicht): knappere Hinweise, sonst wird die Leiste abgeschnitten
  hud.classList.toggle('place-hud--compact', host.clientWidth < 480)
  host.appendChild(hud)
}

// After a placing pointerdown, swallow the matching pointerup/click so selection tools don't react
let swallow = false
const swallowUp = e => { if (!swallow) return; e.stopPropagation(); e.stopImmediatePropagation(); if (e.type === 'click') swallow = false }
window.addEventListener('pointerup', swallowUp, true)
window.addEventListener('mouseup', swallowUp, true)
window.addEventListener('click', swallowUp, true)
window.addEventListener('pointerdown', () => { swallow = false }, false)

// ---------- hook in the large scene manager ----------

export const usePlacement = main => {
  const mainRef = useRef(main)
  mainRef.current = main
  const kind = usePlacing()
  const scene = main && main.scene
  const [viewsVersion, setViewsVersion] = useState(0)

  useEffect(() => {
    if (!main) return
    mainView = true
    return () => { mainView = null; cancelPlacement() }
  }, [scene])

  useEffect(() => {
    const bump = () => setViewsVersion(v => v + 1)
    const offEdit = onEditViewsChange(bump)
    topListeners.add(bump)
    return () => { offEdit(); topListeners.delete(bump) }
  }, [])

  useEffect(() => {
    if (!kind || !main || !pending) return
    const job = pending
    const shotCamera = () => mainRef.current.camera
    const ghost = buildGhost(kind, { preset: job.preset, height: Math.max(0.3, shotCameraPose(shotCamera()).pos.y) })
    main.scene.add(ghost)
    const top = topView
    const topGhost = top ? ghost.clone() : null
    if (topGhost) { topGhost.visible = false; top.scene.add(topGhost) }

    const mainEntry = { canvas: main.gl.domElement, host: main.gl.domElement.parentElement, get camera () { return shotCamera() } }
    const views = [mainEntry, ...getEditViews(), ...(top ? [top] : [])].filter(v => v.host && v.canvas && v.camera)

    const hud = buildHud(job.label)
    mountHud(hud, mainEntry.host)

    let last = null // { p, view }
    const update = () => {
      if (!last) { ghost.visible = false; if (topGhost) topGhost.visible = false; return }
      const rot = rotationFor(kind, last.p, shotCameraPose(shotCamera()))
      ;[ghost, topGhost].forEach(g => {
        if (!g) return
        g.position.set(last.p.x, 0, last.p.z)
        g.rotation.set(0, rot, 0)
        g.visible = true
      })
    }

    const onMove = view => e => {
      const p = floorHit(view, e.clientX, e.clientY)
      last = p ? { p, view } : null
      mountHud(hud, view.host)
      update()
    }
    const onLeave = view => () => {
      if (last && last.view === view) { last = null; update() }
    }
    const onDown = view => e => {
      if (e.button !== 0 || !pending) return
      const current = pending
      e.preventDefault()
      e.stopPropagation()
      e.stopImmediatePropagation()
      swallow = true
      const keep = e.shiftKey
      const p = floorHit(view, e.clientX, e.clientY)
      if (!p) return
      const placed = { x: p.x, y: p.z, rotation: rotationFor(kind, p, shotCameraPose(shotCamera())) }
      if (!keep) cancelPlacement()
      try {
        current.onPlace(placed, keep)
      } catch (err) {
        log.error('Placement failed', err)
      }
    }
    const onKey = e => {
      const t = e.target
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return
      if (e.key === 'Escape') {
        e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation()
        cancelPlacement()
      } else if ((e.key === 'r' || e.key === 'R') && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation()
        if (!e.repeat) { quarter = (quarter + 1) % 4; update() }
      }
    }
    const onKeyUp = e => {
      if (e.key === 'r' || e.key === 'R' || e.key === 'Escape') { e.stopPropagation(); e.stopImmediatePropagation() }
    }

    const unbind = views.map(v => {
      const move = onMove(v), leave = onLeave(v), down = onDown(v)
      v.host.addEventListener('pointermove', move, true)
      v.host.addEventListener('pointerleave', leave)
      v.host.addEventListener('pointerdown', down, true)
      v.host.classList.add('is-placing')
      return () => {
        v.host.removeEventListener('pointermove', move, true)
        v.host.removeEventListener('pointerleave', leave)
        v.host.removeEventListener('pointerdown', down, true)
        v.host.classList.remove('is-placing')
      }
    })
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('keyup', onKeyUp, true)
    // Views in their own window (detached free view): R/Esc and the click swallowing there as well
    const otherWindows = [...new Set(views.map(v => v.host.ownerDocument && v.host.ownerDocument.defaultView))]
      .filter(w => w && w !== window)
    const swallowTypes = ['pointerup', 'mouseup', 'click']
    otherWindows.forEach(w => {
      w.addEventListener('keydown', onKey, true)
      w.addEventListener('keyup', onKeyUp, true)
      swallowTypes.forEach(t => w.addEventListener(t, swallowUp, true))
    })

    return () => {
      unbind.forEach(fn => fn())
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('keyup', onKeyUp, true)
      otherWindows.forEach(w => {
        try {
          w.removeEventListener('keydown', onKey, true)
          w.removeEventListener('keyup', onKeyUp, true)
          swallowTypes.forEach(t => w.removeEventListener(t, swallowUp, true))
        } catch (err) {} // window already closed
      })
      if (ghost.parent) ghost.parent.remove(ghost)
      if (topGhost && topGhost.parent) topGhost.parent.remove(topGhost)
      ghost.traverse(o => { if (o.geometry) o.geometry.dispose() })
      if (hud.parentElement) hud.parentElement.removeChild(hud)
    }
  }, [kind, scene, viewsVersion, pending && pending.preset])
}
