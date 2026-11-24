// Automatic movement arrows for keyframed characters and objects (Johnston style band arrows).
// Pure JS (no Three), CommonJS: used by the main window (SVG over the board) and the PDF export.
//
// A flat band is built in world space along the keyframed path (at hip, ground or head height),
// tilted towards the shot camera, then projected into the image as one polygon (outline + fill).
//
// Redux coordinates: x, y = ground, z = height. Board settings: board.figureMoves[id] = { on, height, color }.
const kf = require('./keyframes')
const { project } = require('../exporters/pdf/move-info')

const COLOR_ORDER = ['white', 'red', 'yellow']
const COLORS = {
  white: { fill: '#ffffff', stroke: '#151515' },
  red: { fill: '#e1392b', stroke: '#5a0f0a' },
  yellow: { fill: '#f2c230', stroke: '#4a3500' }
}
const HEIGHTS = ['hip', 'ground', 'head', 'text']
const HEIGHT_LABELS = { hip: 'Hip', ground: 'Ground', head: 'Head', text: 'Text only' }

const BAND = { width: 0.14, headLength: 0.32, headWidth: 2.2, outline: 0.02, facing: 0.7 }
const MAX_BODY_V = 0.035 // max band width in image heights (near the camera the band would get huge)
const MIN_MOVE = 0.15 // m – less is no change of place
const MIN_TURN = 10 * Math.PI / 180
const RUN_SPEED = 3 // m/s
const SAMPLES = 48

const num = v => Number(v) || 0
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s]
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const len = a => Math.sqrt(dot(a, a))
const norm = a => { const l = len(a); return l > 1e-9 ? mul(a, 1 / l) : a }
const wrap = a => { a = (a + Math.PI) % (2 * Math.PI); if (a < 0) a += 2 * Math.PI; return a - Math.PI }

const sceneOf = board => (board && board.sg && board.sg.data) || null
const rawCameraOf = board => {
  const d = sceneOf(board)
  return d && d.sceneObjects ? d.sceneObjects[d.activeCamera] : null
}

// Camera the image was rendered with: 'board' = the board image (raw camera values),
// 'pdf' = first frame of the PDF camera sheet (pose at the first camera key)
const cameraOf = (board, mode = 'board') => {
  const raw = rawCameraOf(board)
  if (!raw) return null
  const keys = kf.keyframesOf(raw)
  if (mode === 'pdf' && keys.length) return { ...raw, ...kf.poseAt(keys, keys[0].t) }
  return raw
}

const yawOf = o => (o.type === 'character' ? num(o.rotation) : num(o.rotation && typeof o.rotation === 'object' ? o.rotation.y : o.rotation))
const heightOf = o => num(o.height) || (o.type === 'character' ? 1.8 : 1)

// height of the arrow above the object's base (z = feet / bottom)
const liftOf = (o, mode) => {
  const h = heightOf(o)
  if (mode === 'ground') return 0.03
  if (mode === 'head') return o.type === 'character' ? h * 0.97 : h + 0.05
  return o.type === 'character' ? h * 0.53 : h * 0.5
}

const settingsOf = (board, o, index) => {
  const own = (board && board.figureMoves && board.figureMoves[o.id]) || {}
  return {
    on: own.on !== false,
    height: HEIGHTS.includes(own.height) ? own.height : 'hip',
    color: COLORS[own.color] ? own.color : COLOR_ORDER[index % COLOR_ORDER.length]
  }
}

const nameOf = o => String(o.name || o.displayName || (o.type === 'character' ? 'Character' : 'Object'))

// Analysis of every keyed object (>= 2 keys): path, distance, turn, kind
const analyze = board => {
  const d = sceneOf(board)
  if (!d) return []
  return kf.animatedObjects(d.sceneObjects, 2).filter(o => o.type !== 'camera').map((o, index) => {
    const keys = o.keyframes
    const profile = kf.profileOf(o)
    const t0 = keys[0].t, t1 = keys[keys.length - 1].t
    const vals = []
    for (let i = 0; i <= SAMPLES; i++) vals.push(profile.valueAt(keys, t0 + (t1 - t0) * i / SAMPLES))
    const ground = vals.map(v => [num(v.x), num(v.y), num(v.z)])
    let dist = 0, turn = 0
    for (let i = 1; i < vals.length; i++) {
      dist += Math.hypot(ground[i][0] - ground[i - 1][0], ground[i][1] - ground[i - 1][1])
      turn += wrap(yawOf(vals[i]) - yawOf(vals[i - 1]))
    }
    const dur = Math.max(1e-3, t1 - t0)
    let kind = 'none'
    if (dist >= MIN_MOVE) kind = o.type !== 'character' ? 'move' : dist / dur >= RUN_SPEED ? 'run' : 'walk'
    else if (Math.abs(turn) >= MIN_TURN) kind = 'turn'
    const mid = vals[Math.floor(vals.length / 2)]
    return { obj: o, id: o.id, name: nameOf(o), type: o.type, index, kind, dist, turn, ground, yawMid: yawOf(mid), settings: settingsOf(board, o, index) }
  })
}

// short label for the inspector: "Walk 1.9 m", "Turn 40°"
const kindLabel = e => {
  if (e.kind === 'turn') return 'Turn ' + Math.round(Math.abs(e.turn) * 180 / Math.PI) + '°'
  if (e.kind === 'none') return 'No movement'
  return { walk: 'Walk', run: 'Run', move: 'Move' }[e.kind] + ' ' + e.dist.toFixed(1) + ' m'
}

// ---------- Text ----------
const dirOf = e => {
  const a = e.ground[0], b = e.ground[e.ground.length - 1]
  const d = [b[0] - a[0], b[1] - a[1]]
  const l = Math.hypot(d[0], d[1]) || 1
  return [d[0] / l, d[1] / l]
}

const phraseOf = (e, cam, all) => {
  if (e.kind === 'turn') return `turns ${e.turn > 0 ? 'left' : 'right'}`
  const dir = dirOf(e)
  // follows another mover heading the same way from in front of it
  const leader = all.find(o => o !== e && o.kind !== 'none' && o.kind !== 'turn' && o.settings.on && (() => {
    const od = dirOf(o)
    const ahead = (o.ground[0][0] - e.ground[0][0]) * dir[0] + (o.ground[0][1] - e.ground[0][1]) * dir[1]
    const gap = Math.hypot(o.ground[0][0] - e.ground[0][0], o.ground[0][1] - e.ground[0][1])
    return od[0] * dir[0] + od[1] * dir[1] > 0.7 && ahead > 0.3 && gap < 4
  })())
  if (leader && e.type === 'character') return 'follows'
  let verb = { walk: 'walks', run: 'runs', move: 'moves' }[e.kind]
  if (e.type === 'character') {
    // characters face +Z in Three = (sin r, cos r) on the Redux ground
    const face = [Math.sin(e.yawMid), Math.cos(e.yawMid)]
    if (face[0] * dir[0] + face[1] * dir[1] < -0.5) verb = 'backs'
  }
  if (!cam) return verb
  const r = num(cam.rotation)
  const F = [-Math.sin(r), -Math.cos(r)], R = [Math.cos(r), -Math.sin(r)]
  const along = F[0] * dir[0] + F[1] * dir[1], side = R[0] * dir[0] + R[1] * dir[1]
  const depth = along > 0 ? 'away from camera' : 'towards camera'
  if (Math.abs(along) > 0.85) return verb + ' ' + depth
  const lr = side > 0 ? ' right' : ' left'
  return verb + lr + (Math.abs(along) > 0.4 ? ', ' + depth : '')
}

// [{ name: 'BEDRAENGTER', text: 'backs away from camera' }, { name: 'ANGREIFER', text: 'follows' }]
const movementParts = board => {
  const all = analyze(board).filter(e => e.kind !== 'none' && e.settings.on)
  if (!all.length) return []
  const cam = rawCameraOf(board)
  // leaders first, followers after them
  const parts = all.map(e => ({ name: e.name.toUpperCase(), text: phraseOf(e, cam, all) }))
  parts.sort((a, b) => (a.text === 'follows') - (b.text === 'follows'))
  return parts
}

// "BEDRAENGTER backs away from camera · ANGREIFER follows" ('' without movement)
const movementText = board => movementParts(board).map(p => p.name + ' ' + p.text).join(' · ')

// ---------- Band geometry ----------
// resample a 3D polyline evenly by arc length
const resample = (pts, n) => {
  const acc = [0]
  for (let i = 1; i < pts.length; i++) acc.push(acc[i - 1] + len(sub(pts[i], pts[i - 1])))
  const total = acc[acc.length - 1]
  const out = []
  let j = 0
  for (let i = 0; i <= n; i++) {
    const s = total * i / n
    while (j < pts.length - 2 && acc[j + 1] < s) j++
    const seg = Math.max(1e-9, acc[j + 1] - acc[j])
    const u = Math.max(0, Math.min(1, (s - acc[j]) / seg))
    out.push(add(pts[j], mul(sub(pts[j + 1], pts[j]), u)))
  }
  return { pts: out, total }
}

// a little inside the image, so the arrow visibly starts in the frame
const inImage = q => q && q.depth > 0.2 && q.u >= 0.01 && q.u <= 0.99 && q.v >= 0.01 && q.v <= 0.97

// longest run of consecutive points visible in the image
const visibleRun = (pts, cam, aspect) => {
  let best = null, start = -1
  for (let i = 0; i <= pts.length; i++) {
    const ok = i < pts.length && inImage(project(cam, pts[i], aspect))
    if (ok && start < 0) start = i
    if (!ok && start >= 0) {
      if (!best || i - start > best[1] - best[0]) best = [start, i]
      start = -1
    }
  }
  return best ? pts.slice(best[0], best[1]) : []
}

// band polygon in world space, extra = outline growth
const bandPolygon = (pts, cam, extra, scale) => {
  const camPos = [num(cam.x), num(cam.y), num(cam.z)]
  const up = [0, 0, 1]
  const { pts: line, total } = resample(pts, 40)
  const n = line.length - 1
  const tangent = i => norm(sub(line[Math.min(n, i + 1)], line[Math.max(0, i - 1)]))
  let prevFace = null
  const frame = i => {
    const p = line[i], t = tangent(i)
    let nFlat = sub(up, mul(t, dot(up, t)))
    nFlat = len(nFlat) < 1e-6 ? [1, 0, 0] : norm(nFlat)
    let nrm = nFlat
    const v = norm(sub(camPos, p))
    let nFace = sub(v, mul(t, dot(v, t)))
    if (len(nFace) > 1e-6) {
      nFace = norm(nFace)
      if (prevFace ? dot(nFace, prevFace) < 0 : dot(nFace, nFlat) < 0) nFace = mul(nFace, -1)
      prevFace = nFace
      nrm = norm(add(mul(nFlat, 1 - BAND.facing), mul(nFace, BAND.facing)))
    }
    return { p, t, side: norm(cross(t, nrm)) }
  }
  const k = i => scale(line[i])
  const headLen = Math.min(BAND.headLength * k(n), total * 0.45)
  // last body sample before the head
  let m = n
  while (m > 1 && total * m / n > total - headLen) m--
  const left = [], right = []
  for (let i = 0; i <= m; i++) {
    const f = frame(i)
    const w = BAND.width * k(i) * (0.55 + 0.45 * i / Math.max(1, m)) / 2 + extra
    const p = i === 0 && extra > 0 ? sub(f.p, mul(f.t, extra)) : f.p
    left.push(add(p, mul(f.side, w)))
    right.push(add(p, mul(f.side, -w)))
  }
  const fb = frame(m)
  const ft = frame(n)
  const hw = BAND.width * k(m) * BAND.headWidth / 2 + extra * 1.6
  const tip = add(ft.p, mul(ft.t, extra * 2.2))
  return [...left, add(fb.p, mul(fb.side, hw)), tip, add(fb.p, mul(fb.side, -hw)), ...right.reverse()]
}

// Arrows for the board image: [{ id, color, outline: [[u,v]...], fill: [[u,v]...] }], u/v in image fractions
const layout = (board, aspect, opts = {}) => {
  const cam = cameraOf(board, opts.camera || 'board')
  if (!cam || !aspect) return []
  const tv = Math.tan(num(cam.fov || 50) * Math.PI / 360)
  const out = []
  for (const e of analyze(board)) {
    if (!e.settings.on || e.kind === 'none' || e.kind === 'turn' || e.settings.height === 'text') continue
    const lift = liftOf(e.obj, e.settings.height)
    const pts = visibleRun(e.ground.map(g => [g[0], g[1], g[2] + lift]), cam, aspect)
    if (pts.length < 2) continue
    // world width -> at most MAX_BODY_V image heights at that depth
    const scale = p => {
      const q = project(cam, p, aspect)
      if (!q) return 1
      return Math.min(1, MAX_BODY_V * 2 * q.depth * tv / BAND.width)
    }
    const toUV = poly => {
      const uv = poly.map(p => project(cam, p, aspect))
      return uv.every(Boolean) ? uv.map(q => [q.u, q.v]) : null
    }
    const fill = toUV(bandPolygon(pts, cam, 0, scale))
    const outline = toUV(bandPolygon(pts, cam, BAND.outline, p => scale(p)))
    if (!fill || !outline) continue
    // too short on screen: text only
    const a = fill[0], b = fill[Math.floor(fill.length / 2)]
    if (Math.hypot((a[0] - b[0]) * aspect, a[1] - b[1]) < 0.01) continue
    out.push({ id: e.id, color: e.settings.color, outline, fill })
  }
  return out
}

const pathOf = (poly, x, y, w, h) => 'M' + poly.map(([u, v]) => (x + u * w).toFixed(1) + ' ' + (y + v * h).toFixed(1)).join('L') + 'Z'

// SVG for a frame { x, y, w, h }
const toSVG = (arrows, f) => arrows.map(a => {
  const c = COLORS[a.color] || COLORS.white
  return `<path d="${pathOf(a.outline, f.x, f.y, f.w, f.h)}" fill="${c.stroke}" stroke="${c.stroke}" stroke-width="1" stroke-linejoin="round"/>` +
    `<path d="${pathOf(a.fill, f.x, f.y, f.w, f.h)}" fill="${c.fill}"/>`
}).join('')

// pdfkit: arrows into the image rect { x, y, w, h }
const toPDF = (doc, arrows, r) => {
  for (const a of arrows) {
    const c = COLORS[a.color] || COLORS.white
    const pts = poly => poly.map(([u, v]) => [r.x + u * r.w, r.y + v * r.h])
    doc.save()
    doc.rect(r.x, r.y, r.w, r.h).clip()
    doc.polygon(...pts(a.outline)).lineWidth(0.6).lineJoin('round').fillAndStroke(c.stroke, c.stroke)
    doc.polygon(...pts(a.fill)).fill(c.fill)
    doc.restore()
  }
}

module.exports = { COLORS, COLOR_ORDER, HEIGHTS, HEIGHT_LABELS, analyze, kindLabel, settingsOf, movementParts, movementText, layout, toSVG, toPDF, cameraOf }
