// Camera move of a board for the PDF: description line, arrows, end frame and the frames from the sheet.
//
// Source: keyframes of the board's active camera (board.sg.data), older scenes camera.moveKeys {start, end}
// (no times). Images: board.cameraMoveSheet (older files: the sheet sits in board.cameraMove with url/frames).
// Pure computation, no pdfkit/DOM.
const { classifyMove, moveKeysOf } = require('../../shot-generator/utils/moveKeys')
const Sheet = require('../../shared/camera-move-sheet')

const DEG = Math.PI / 180
const STYLES = ['b1', 'b2', 'b3', 'start']
const STYLE_LABELS = { b1: 'Whole row', b2: 'Large + small', b3: 'Large + small + end frame', start: 'Start only' }
const DEFAULT_STYLE = 'b3'

const wrap = a => { a = (a + Math.PI) % (2 * Math.PI); if (a < 0) a += 2 * Math.PI; return a - Math.PI }

// Focal length like three.js PerspectiveCamera.getFocalLength (filmGauge 35, vertical fov) at the board aspect
const focalMm = (fov, aspect) => {
  const filmHeight = 35 / Math.max(aspect || 16 / 9, 1)
  return Math.round(0.5 * filmHeight / Math.tan(fov * DEG / 2))
}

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

// Analysis of start -> end: parts of the description, the main arrow, end frame
const describe = (s, e, aspect) => {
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

  if (cls === 'dolly-zoom') {
    parts.push({ text: 'DOLLY ZOOM', arrow: { type: dFov < 0 ? 'zoom-in' : 'zoom-out' } })
    note = fwd < 0 ? 'pull out + zoom in' : 'push in + zoom out'
    kinds.add('dolly-zoom')
  } else if (dist >= 0.3 && Math.abs(dRot) >= 20 * DEG) {
    // orbit: the camera travels sideways and turns towards the subject
    const right = side !== 0 ? side > 0 : dRot > 0
    parts.push({ text: `ARC ${right ? 'RIGHT' : 'LEFT'} ${Math.round(Math.abs(dRot) / DEG)}°`, arrow: { type: right ? 'arc-right' : 'arc-left' } })
    kinds.add('arc')
  } else {
    if (Math.abs(dTilt) >= 2 * DEG) parts.push({ text: dTilt < 0 ? 'TILT DOWN' : 'TILT UP', arrow: { type: 'tilt', second: { dx: 0, dy: dTilt < 0 ? 0.42 : -0.42 } } })
    if (Math.abs(dRot) >= 2 * DEG) parts.push({ text: dRot > 0 ? 'PAN LEFT' : 'PAN RIGHT', arrow: { type: 'pan', second: { dx: dRot > 0 ? -0.9 : 0.9, dy: 0 } } })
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

  // End frame in the start image (B3): size from the fov ratio (and an estimate for push in),
  // position from the change of view direction
  let endFrame = null
  if (kinds.has('push') || kinds.has('zoom') || kinds.has('dolly-zoom')) {
    let w = Math.tan(e.fov * DEG / 2) / Math.tan(s.fov * DEG / 2)
    if (kinds.has('push')) w *= (Math.abs(fwd) + 1) / (2 * Math.abs(fwd) + 1) // estimate: no subject distance known
    const tv = Math.tan(s.fov * DEG / 2), th = tv * (aspect || 16 / 9)
    const cx = 0.5 - 0.5 * Math.tan(dRot) / th
    const cy = 0.5 - 0.5 * Math.tan(dTilt) / tv
    const fits = w > 0.05 && w < 0.98 && cx - w / 2 >= 0 && cx + w / 2 <= 1 && cy - w / 2 >= 0 && cy + w / 2 <= 1
    if (fits) endFrame = { cx, cy, w, label: kinds.has('dolly-zoom') ? 'END ⋅ BACKGROUND' : 'END' }
  }
  const arrowPart = parts.find(p => p.arrow)
  return { cls, head: parts.map(p => p.text).join(' + '), note, arrow: arrowPart ? arrowPart.arrow : null, endFrame }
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
  const d = mk && mk.start && mk.end ? describe(mk.start, mk.end, aspect) : null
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
  if (keys && t1 > t0) rest.push(`${(t1 - t0).toFixed(1)} s`)
  const arrow = arrowOf(board)
  const custom = arrow && arrow.text && arrow.text.trim()
  const head = d ? d.head : (arrow ? (arrow.type.toUpperCase().replace(/-/g, ' ')) : 'CAMERA MOVE')
  // frames from the sheet: start, middle, end
  let frames = null
  if (sheet) {
    const a = t0 != null ? t0 * 1000 : 0
    const b = t1 != null ? t1 * 1000 : sheet.duration || (sheet.frames / sheet.fps) * 1000
    frames = [a, (a + b) / 2, b].map(ms => Sheet.frameRect(sheet, Sheet.frameIndexAt(sheet, ms)))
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
    captions,
    label: d ? d.head.split(' + ').map(p => p.charAt(0) + p.slice(1).toLowerCase()).join(' + ') : null
  }
}

// Display of a board: board.pdfMoveStyle, otherwise the default of the export page
const styleOf = (board, def) => (STYLES.includes(board.pdfMoveStyle) ? board.pdfMoveStyle : (STYLES.includes(def) ? def : DEFAULT_STYLE))

module.exports = { moveInfo, styleOf, sheetOf, focalMm, describe, STYLES, STYLE_LABELS, DEFAULT_STYLE }
