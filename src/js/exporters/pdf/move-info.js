// Camera move of a board for the PDF: description line, arrows, end frame and the frames from the sheet.
//
// Source: keyframes of the board's active camera (board.sg.data), older scenes camera.moveKeys {start, end}
// (no times). Images: board.cameraMoveSheet (older files: the sheet sits in board.cameraMove with url/frames).
// Pure computation, no pdfkit/DOM.
const { classifyMove, moveKeysOf } = require('../../shot-generator/utils/moveKeys')
const Sheet = require('../../shared/camera-move-sheet')
const { focalLengthMm } = require('../../shared/focal-length')

const DEG = Math.PI / 180
const STYLES = ['b1', 'b2', 'b3', 'start']
const STYLE_LABELS = { b1: 'Whole row', b2: 'Large + small', b3: 'Large + small + end frame', start: 'Start only' }
const DEFAULT_STYLE = 'b3'

const wrap = a => { a = (a + Math.PI) % (2 * Math.PI); if (a < 0) a += 2 * Math.PI; return a - Math.PI }

// Focal length as everywhere else (Shot Generator inspector, board info): shared/focal-length.js.
// The board aspect does not change the mm (it only matters for the projection of the end frame).
const focalMm = fov => focalLengthMm(fov)

// Sheet of the board, also from the older format
const sheetOf = board => {
  const s = board.cameraMoveSheet || (board.cameraMove && board.cameraMove.url && board.cameraMove.frames ? board.cameraMove : null)
  return s && s.url && s.frames > 1 && s.cols > 0 ? s : null
}

// Hand-set 2D arrow of the main window (only with a type; older files also keep the sheet in cameraMove)
const arrowOf = board => (board.cameraMove && board.cameraMove.type ? board.cameraMove : null)

const cameraOf = board => {
  const d = board.sg && board.sg.data
  const objs = d && d.sceneObjects
  if (!objs) return null
  const cam = objs[d.activeCamera]
  return cam && cam.type === 'camera' ? cam : null
}

// Camera basis in Redux coordinates (x, y = ground plane, z = up), Euler 'YXZ' = (tilt, rotation, roll):
// forward, right, up of the image
const basis = c => {
  const sr = Math.sin(c.rotation || 0), cr = Math.cos(c.rotation || 0), st = Math.sin(c.tilt || 0), ct = Math.cos(c.tilt || 0)
  const F = [-sr * ct, -cr * ct, st]
  const R0 = [cr, -sr, 0], U0 = [sr * st, cr * st, ct]
  const sl = Math.sin(c.roll || 0), cl = Math.cos(c.roll || 0)
  const R = R0.map((v, i) => cl * v + sl * U0[i])
  const U = U0.map((v, i) => -sl * R0[i] + cl * v)
  return { F, R, U, P: [c.x || 0, c.y || 0, c.z || 0] }
}
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]

// World point -> image of a camera: { u, v } in image sizes (0..1, v downwards), depth in m (null behind the camera)
const project = (cam, pt, aspect) => {
  const b = basis(cam), d = sub3(pt, b.P)
  const z = dot(d, b.F)
  if (z <= 1e-3) return null
  const tv = Math.tan((cam.fov || 50) * DEG / 2), th = tv * aspect
  return { u: 0.5 + 0.5 * dot(d, b.R) / (z * th), v: 0.5 - 0.5 * dot(d, b.U) / (z * tv), depth: z }
}

// Subject points: the characters at chest height (Redux z = feet, height in m)
const subjectPoints = objs => Object.values(objs || {})
  .filter(o => o && o.type === 'character' && o.visible !== false)
  .map(o => [o.x || 0, o.y || 0, (o.z || 0) + (o.height || 1.7) * 0.6])

const inView = p => p && p.u >= -0.05 && p.u <= 1.05 && p.v >= -0.05 && p.v <= 1.05

// Depth of the subject for the end camera: mean depth of the characters it sees
// (else those the start camera sees, measured along the end camera; else the distance travelled + 2 m)
const subjectDepth = (s, e, aspect, objs) => {
  const pts = subjectPoints(objs)
  const atEnd = pts.map(p => project(e, p, aspect)).filter(inView)
  if (atEnd.length) return atEnd.reduce((a, p) => a + p.depth, 0) / atEnd.length
  const atStart = pts.filter(p => inView(project(s, p, aspect))).map(p => project(e, p, aspect)).filter(Boolean)
  if (atStart.length) return atStart.reduce((a, p) => a + p.depth, 0) / atStart.length
  return Math.hypot(e.x - s.x, e.y - s.y, e.z - s.z) + 2
}

// Depth of the background for the end camera (dolly zoom): where the centre ray leaves the room
// (room centred on the origin, width along x, length along y, floor at z = 0); without a visible room
// the farthest object the end camera sees; else "far away".
const backgroundDepth = (e, aspect, objs, world) => {
  const b = basis(e)
  const room = world && world.room
  if (room && room.visible && room.width > 0 && room.length > 0 && room.height > 0) {
    const lo = [-room.width / 2, -room.length / 2, 0], hi = [room.width / 2, room.length / 2, room.height]
    const inside = b.P.every((p, i) => p > lo[i] && p < hi[i])
    if (inside) {
      let t = Infinity
      for (let i = 0; i < 3; i++) {
        if (Math.abs(b.F[i]) < 1e-9) continue
        t = Math.min(t, ((b.F[i] > 0 ? hi[i] : lo[i]) - b.P[i]) / b.F[i])
      }
      if (isFinite(t) && t > 0.1) return t
    }
  }
  const depths = Object.values(objs || {})
    .filter(o => o && (o.type === 'object' || o.type === 'character') && o.visible !== false)
    .map(o => project(e, [o.x || 0, o.y || 0, (o.z || 0) + (o.height || 1) / 2], aspect))
    .filter(inView).map(p => p.depth)
  return depths.length ? Math.max(...depths) : 1e4
}

// End frame in the start image, exact: the four corners of the end camera's image plane at the subject depth,
// projected into the start camera. quad = [TL, TR, BR, BL] in image sizes; may reach over the image edge (drawn clipped).
const endFrameQuad = (s, e, aspect, objs, depth) => {
  const D = depth || subjectDepth(s, e, aspect, objs)
  const b = basis(e)
  const tv = Math.tan((e.fov || 50) * DEG / 2), th = tv * aspect
  const quad = []
  for (const [a, c] of [[-1, 1], [1, 1], [1, -1], [-1, -1]]) {
    const pt = [0, 1, 2].map(i => b.P[i] + D * (b.F[i] + a * th * b.R[i] + c * tv * b.U[i]))
    const p = project(s, pt, aspect)
    if (!p) return null
    quad.push([p.u, p.v])
  }
  return { quad, depth: D }
}

// Share of the quad inside the image (sampled), for "does the end frame say anything here?"
const insideShare = quad => {
  let n = 0, hit = 0
  const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
  for (let i = 0; i <= 10; i++) for (let j = 0; j <= 10; j++) {
    const top = lerp(quad[0], quad[1], i / 10), bot = lerp(quad[3], quad[2], i / 10), p = lerp(top, bot, j / 10)
    n++; if (p[0] >= 0 && p[0] <= 1 && p[1] >= 0 && p[1] <= 1) hit++
  }
  return hit / n
}
const quadArea = q => Math.abs(q.reduce((a, p, i) => { const r = q[(i + 1) % 4]; return a + p[0] * r[1] - r[0] * p[1] }, 0)) / 2

// Analysis of start -> end: parts of the description, the main arrow, end frame
const describe = (s, e, aspect, objs, world) => {
  aspect = aspect || 16 / 9
  const cls = classifyMove(s, e)
  if (!cls || cls === 'static') return null
  const dx = e.x - s.x, dy = e.y - s.y, dz = e.z - s.z
  const dist = Math.hypot(dx, dy, dz)
  const dRot = wrap(e.rotation - s.rotation) // + = turns left
  const dTilt = e.tilt - s.tilt // + = up
  const dFov = Math.log(Math.max(e.fov, 1e-3) / Math.max(s.fov, 1e-3))
  const sr = Math.sin(s.rotation), cr = Math.cos(s.rotation), st = Math.sin(s.tilt), ct = Math.cos(s.tilt)
  const fwd = dx * (-sr * ct) + dy * (-cr * ct) + dz * st
  const side = dx * cr + dy * -sr
  const up = dx * (sr * st) + dy * (cr * st) + dz * ct
  const parts = [] // { text, arrow }
  let note = ''
  const kinds = new Set()

  // image width/height in degrees (fov = vertical, like three.js) for the pan/tilt end frame offset
  const vFov = s.fov * DEG, hFov = 2 * Math.atan(Math.tan(vFov / 2) * aspect)
  if (cls === 'dolly-zoom') {
    // own arrow: wide camera arrows in the corners + thin lens arrows on the edges (camera-move.js)
    parts.push({ text: 'DOLLY ZOOM', arrow: { type: fwd < 0 ? 'dolly-zoom-out' : 'dolly-zoom-in' } })
    note = fwd < 0 ? 'pull out + zoom in' : 'push in + zoom out'
    kinds.add('dolly-zoom')
  } else if (dist >= 0.3 && Math.abs(dRot) >= 20 * DEG && Math.abs(side) >= 0.6 * Math.abs(fwd) && side * dRot > 0) {
    // orbit: the camera travels mainly sideways and turns back towards the subject
    // (moving right while turning left). Pan + push (forward, turning) is no orbit.
    const right = side !== 0 ? side > 0 : dRot > 0
    // the curve lies around the subject: horizontal centre = characters in the start image
    const seen = subjectPoints(objs).map(p => project(s, p, aspect)).filter(inView)
    const ccx = seen.length ? Math.max(0.35, Math.min(0.65, seen.reduce((a, p) => a + p.u, 0) / seen.length)) : 0.5
    parts.push({ text: `ARC ${right ? 'RIGHT' : 'LEFT'} ${Math.round(Math.abs(dRot) / DEG)}°`, arrow: { type: right ? 'arc-right' : 'arc-left', orbit: { cx: ccx } } })
    kinds.add('arc')
  } else if (cls === 'crane-up' || cls === 'crane-down') {
    // crane/pedestal: vertical camera move in world space (no arrow yet), tilt that follows the subject is named too
    parts.push({ text: cls === 'crane-up' ? 'CRANE UP' : 'CRANE DOWN', arrow: null })
    if (Math.abs(dTilt) >= 2 * DEG) parts.push({ text: dTilt < 0 ? 'TILT DOWN' : 'TILT UP', arrow: null })
  } else {
    // end frame offset = turned angle / image angle (one image width = hFov)
    const rnd = v => Math.round(v * 100) / 100
    if (Math.abs(dTilt) >= 2 * DEG) parts.push({ text: dTilt < 0 ? 'TILT DOWN' : 'TILT UP', arrow: { type: 'tilt', second: { dx: 0, dy: rnd(Math.max(-1, Math.min(1, -dTilt / vFov))) } } })
    if (Math.abs(dRot) >= 2 * DEG) parts.push({ text: dRot > 0 ? 'PAN LEFT' : 'PAN RIGHT', arrow: { type: 'pan', second: { dx: rnd(Math.max(-1.1, Math.min(1.1, -dRot / hFov))), dy: 0 } } })
    const comps = [
      { v: Math.abs(fwd), text: fwd > 0 ? 'PUSH IN' : 'PULL OUT', arrow: { type: fwd > 0 ? 'push-in' : 'pull-out' }, kind: fwd > 0 ? 'push' : '' },
      { v: Math.abs(side), text: side > 0 ? 'TRACK RIGHT' : 'TRACK LEFT', arrow: { type: side > 0 ? 'track-right' : 'track-left' } },
      { v: Math.abs(up), text: up > 0 ? 'CRANE UP' : 'CRANE DOWN', arrow: null }
    ].sort((a, b) => b.v - a.v)
    const top = comps[0].v
    comps.filter(c => c.v >= 0.05 && c.v >= top * 0.5).forEach(c => { parts.push(c); if (c.kind) kinds.add(c.kind) })
    if (Math.abs(dFov) >= 0.03) {
      parts.push({ text: dFov < 0 ? 'ZOOM IN' : 'ZOOM OUT', arrow: { type: dFov < 0 ? 'zoom-in' : 'zoom-out' } })
      if (dFov < 0) kinds.add('zoom')
    }
  }
  if (!parts.length) parts.push({ text: 'MOVE', arrow: null })

  // End frame in the start image (B3): exact projection of the end camera's view at the subject depth
  // (dolly zoom: the subject keeps its size, the frame shows the background behind it)
  let endFrame = null
  if (kinds.has('push') || kinds.has('zoom') || kinds.has('dolly-zoom')) {
    // dolly zoom: the background is what changes size -> project at the depth of the background
    // (back wall of the room / farthest object; a fixed "far away" made the frame ~20 % too small in a 34 m room)
    const ef = endFrameQuad(s, e, aspect, objs, kinds.has('dolly-zoom') ? backgroundDepth(e, aspect, objs, world) : null)
    if (ef) {
      const share = insideShare(ef.quad), area = quadArea(ef.quad)
      // only if a good part of it lies in the image and it does not simply cover the whole image
      // (tilt + push: the frame may reach over the edge, it is drawn clipped)
      if (area > 0.004 && share >= 0.4 && share * area < 0.8) {
        endFrame = { quad: ef.quad, depth: ef.depth, label: kinds.has('dolly-zoom') ? 'END ⋅ BACKGROUND' : 'END' }
      }
    }
  }
  // arrows: the first is the main arrow, the others are drawn with it (combos: tilt + push, pan + tilt ...).
  // Push + zoom: the push arrows already lead to the end frame, the thin zoom arrows would cover them.
  let arrows = parts.filter(p => p.arrow).map(p => ({ ...p.arrow }))
  if (arrows.some(a => a.type === 'push-in' || a.type === 'pull-out')) arrows = arrows.filter(a => !/^zoom-/.test(a.type))
  // arrows leading to the end frame aim at its real position (bounding box of the projected quad)
  if (endFrame) {
    const us = endFrame.quad.map(p => p[0]), vs = endFrame.quad.map(p => p[1])
    const u0 = Math.min(...us), u1 = Math.max(...us), v0 = Math.min(...vs), v1 = Math.max(...vs)
    const r3 = v => Math.round(v * 1000) / 1000
    const target = { cx: r3((u0 + u1) / 2), cy: r3((v0 + v1) / 2), w: r3(Math.max(0.05, u1 - u0)) }
    arrows.forEach(a => { if (/^(push-in|zoom-in|dolly-zoom-)/.test(a.type)) a.target = target })
  }
  // outward moves (and frames outside the image): the start image sits on the optical axis = centred
  arrows.forEach(a => { if (!a.target && /^(push-in|pull-out|zoom-|dolly-zoom-)/.test(a.type)) a.target = { cx: 0.5, cy: 0.5, w: 0.42 } })
  const arrow = arrows.length ? Object.assign(arrows[0], arrows.length > 1 ? { extra: arrows.slice(1) } : {}) : null
  return { cls, head: parts.map(p => p.text).join(' + '), note, arrow, endFrame }
}

// fmt "0:02" / "0:02.5" from seconds
const fmtT = t => {
  const m = Math.floor(t / 60)
  const s = +(t - m * 60).toFixed(1)
  return `${m}:${Number.isInteger(s) ? String(s).padStart(2, '0') : (s < 10 ? '0' : '') + s}`
}

// Move of a board, or null (board without a camera move -> unchanged PDF)
const moveInfo = (board, aspect) => {
  const cam = cameraOf(board)
  const mk = cam ? moveKeysOf(cam) : null
  const keys = cam && Array.isArray(cam.keyframes) && cam.keyframes.length >= 2 ? cam.keyframes : null
  const sheet = sheetOf(board)
  const d = mk && mk.start && mk.end ? describe(mk.start, mk.end, aspect, board.sg.data.sceneObjects, board.sg.data.world) : null
  if (!d && !sheet) return null
  const s = mk && mk.start, e = mk && mk.end
  const mmA = s ? focalMm(s.fov, aspect) : (cam ? focalMm(cam.fov, aspect) : null)
  const mmB = e ? focalMm(e.fov, aspect) : mmA
  const rest = []
  if (mmA != null) rest.push(mmA === mmB ? `${mmA} mm` : `${mmA} → ${mmB} mm`)
  // times: keyframes (seconds), otherwise the sheet length; without either no times
  let t0 = null, t1 = null
  if (keys) { t0 = keys[0].t || 0; t1 = keys[keys.length - 1].t || 0 }
  else if (sheet && sheet.duration > 0) { t0 = 0; t1 = sheet.duration / 1000 }
  // older scenes (start/end keys): the move spans the whole shot = length of its sheet
  if ((keys || (mk && sheet)) && t1 > t0) rest.push(`move ${(t1 - t0).toFixed(1)} s`) // length of the move, not of the board (the board length is the time at the panel's top right)
  const arrow = arrowOf(board)
  const custom = arrow && arrow.text && arrow.text.trim()
  // a sheet without camera keys (only figures animated) -> static camera
  const head = d ? d.head : (arrow ? (arrow.type.toUpperCase().replace(/-/g, ' ')) : (keys || (mk && mk.end) ? 'CAMERA MOVE' : 'STATIC'))
  // frames from the sheet: start, middle, end
  // (frames = rectangles inside their file, frameFiles = file name of each, partSizes = [w, h] of each file)
  let frames = null, frameFiles = null, partSizes = null
  if (sheet) {
    const a = t0 != null ? t0 * 1000 : 0
    const b = t1 != null ? t1 * 1000 : sheet.duration || (sheet.frames / sheet.fps) * 1000
    const srcs = [a, (a + b) / 2, b].map(ms => Sheet.frameSource(sheet, Sheet.frameIndexAt(sheet, ms)))
    frames = srcs.map(s => s.rect)
    frameFiles = srcs.map(s => s.url)
    partSizes = srcs.map(s => Sheet.partSize(sheet, s.part))
  }
  const hasTimes = t0 != null && t1 > t0
  const captions = hasTimes
    ? [`${fmtT(t0)} START`, fmtT((t0 + t1) / 2), `${fmtT(t1)} END`]
    : ['START', 'MIDDLE', 'END']
  return {
    head,
    rest: (d && d.note ? ` (${d.note})` : '') + rest.map(r => ' ⋅ ' + r).join('') + (custom ? ` – ${custom}` : ''),
    // the hand-set arrow wins over the automatic one
    arrow: arrow ? arrow : (d && d.arrow ? Object.assign({ color: 'white', hideTarget: true }, d.arrow) : null),
    endFrame: d ? d.endFrame : null,
    sheet,
    frames,
    frameFiles,
    partSizes,
    captions,
    label: d ? d.head.split(' + ').map(p => p.charAt(0) + p.slice(1).toLowerCase()).join(' + ') : null
  }
}

// Display of a board: board.pdfMoveStyle, otherwise the default of the export page
// Suggestion for the main window ("Use"): the arrow derived from the camera keyframes, as a cameraMove
// (type, target = end frame, second, orbit, extra) or null
const suggestedArrow = (board, aspect) => {
  const cam = cameraOf(board)
  const mk = cam ? moveKeysOf(cam) : null
  if (!mk || !mk.start || !mk.end) return null
  const d = describe(mk.start, mk.end, aspect, board.sg.data.sceneObjects, board.sg.data.world)
  return d && d.arrow ? JSON.parse(JSON.stringify(d.arrow)) : null
}

const styleOf = (board, def) => (STYLES.includes(board.pdfMoveStyle) ? board.pdfMoveStyle : (STYLES.includes(def) ? def : DEFAULT_STYLE))

module.exports = { moveInfo, suggestedArrow, styleOf, sheetOf, focalMm, describe, project, endFrameQuad, STYLES, STYLE_LABELS, DEFAULT_STYLE }
