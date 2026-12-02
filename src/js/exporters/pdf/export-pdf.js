// PDF generators of the export page: storyboard, shooting board, shot list (PDF + CSV).
// Own layout (no grid with fixed cell size as in generate.js): the text fields grow with their content,
// rows in a line have equal height, overflowing pages shrink the images instead of cutting off text.
// generate.js (print window) stays unchanged.
//
// Structure: normalize(opts) -> plan(kind, doc, project, o) (pure computation, measures text with pdfkit) -> generate(kind, {project}, opts) draws.
const path = require('path')
const fs = require('fs')
const PDFDocument = require('pdfkit')
const moment = require('moment')

const pkg = require('../../../../package.json')
const CameraMove = require('../../shared/camera-move')
// log file in the app, console in Node test harnesses (no Electron there)
const logWarn = (...args) => { try { require('../../shared/storyboarder-electron-log').warn(...args) } catch (e) { console.warn(...args) } }
const MoveInfo = require('./move-info')
const FigureMove = require('../../shared/figure-move')
const Transitions = require('../../shared/transitions')
const BoardInfo = require('../../window/board-info')
const stringContainsForeign = require('./string-contains-foreign')
const { boardDuration, boardFilenameForPosterFrame } = require('../../models/board')
const { sceneDuration } = require('../../models/scene')

// Fonts relative to this file, not to the working directory (installed app: cwd is the install folder,
// fonts live in resources/app.asar/src/fonts). Bundled (src/build, __dirname: false) or direct (src/js/exporters/pdf).
const fontPath = [path.join(__dirname, '..', 'fonts'), path.join(__dirname, '..', '..', '..', 'fonts')]
  .find(p => fs.existsSync(path.join(p, 'thicccboi'))) || path.join('.', 'src', 'fonts')
const THIN = path.join(fontPath, 'thicccboi', 'THICCCBOI-Thin.woff2')
const BOLD = path.join(fontPath, 'thicccboi', 'THICCCBOI-Bold.woff2')
const REGULAR = path.join(fontPath, 'thicccboi', 'THICCCBOI-Regular.woff2')
const FALLBACK = path.join(fontPath, 'unicore.ttf')

const PAPER = { a4: [841.89, 595.28], letter: [792.0, 612.0] }
const MARGIN = 28
const GAP_X = 14
const GAP_Y = 12
const HEADING_H = 17
const TOP_H = 11
const LINE_GAP = 1.5
const MIN_SCALE = 0.4
const KINDS = ['storyboard', 'shooting', 'shotlist']

const paperSize = (key, orientation) => {
  const [a, b] = PAPER[key] || PAPER.a4
  const long = Math.max(a, b)
  const short = Math.min(a, b)
  return orientation === 'portrait' ? [short, long] : [long, short]
}

// Export page options (state) -> complete configuration
const normalize = (opts = {}) => {
  const o = Object.assign({
    paper: 'a4', orientation: 'landscape', gridDim: [3, 2], // gridDim = [columns, rows]
    scenes: 'headings', // 'headings' | 'page' | 'off'
    shotNumber: true, cameraMove: true, arrows: true, arrowMode: 'image', // 'image' | 'outside'
    arrowOverhang: CameraMove.DEFAULT_OVERHANG, // 'outside': default overhang of push/pull arrows (board.cameraMove.overhang wins)
    dialogue: true, action: false, notes: false, cameraData: false,
    header: true, pageNumbers: true, title: '', stamp: 'DRAFT', textSize: 8, fileLabel: '',
    // camera moves: default display (board.pdfMoveStyle wins), frameImage(file, [sx, sy, sw, sh]) -> image buffer (optional, cuts a frame out of the sheet)
    moveStyle: MoveInfo.DEFAULT_STYLE, frameImage: null
  }, opts)
  o.paperSize = opts.paperSize || paperSize(o.paper, o.orientation)
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(v)) || lo))
  o.gridDim = [clamp(o.gridDim[0], 1, 8), clamp(o.gridDim[1], 1, 8)]
  return o
}

/* ---------- Data ---------- */

const ANGLE_NAMES = { Low: 'Low angle', Eye: 'Eye level', High: 'High angle', Overhead: 'Overhead' }

// "Cam 2 ⋅ 35 mm ⋅ OTS ⋅ MCU ⋅ Eye level" (empty without Shot Generator data)
const cameraData = board => {
  const info = BoardInfo.shotInfo(board)
  if (!info) return ''
  return [info.camera, info.mm != null ? `${info.mm} mm` : null, info.framing, info.size,
    info.angle ? (ANGLE_NAMES[info.angle] || info.angle) : null].filter(Boolean).join(' ⋅ ')
}

const moveParts = board => {
  const mv = board.cameraMove && board.cameraMove.type ? board.cameraMove : null
  if (!mv) return { head: '', body: '' } // no move: nothing under the board (was 'STATIC' on every board, UI-Kritik 28.11.)
  const auto = CameraMove.autoText(mv)
  const custom = mv.text && mv.text.trim()
  const [h, ...rest] = (custom || auto).split(' – ')
  if (rest.length) return { head: h, body: rest.join(' – ') }
  return custom ? { head: auto.split(' – ')[0] || mv.type.toUpperCase(), body: custom } : { head: h, body: '' }
}

// Camera move from keyframes/sheet (null = board without a move, PDF as before); cached per board object
const infoCache = new WeakMap()
const moveOf = (board, scene) => {
  const aspect = (scene && scene.data && scene.data.aspectRatio) || 16 / 9
  const hit = infoCache.get(board)
  if (hit && hit.aspect === aspect && hit.sig === boardSig(board)) return hit.info
  const info = MoveInfo.moveInfo(board, aspect)
  infoCache.set(board, { aspect, sig: boardSig(board), info })
  return info
}
const boardSig = board => JSON.stringify([board.cameraMove, board.cameraMoveSheet, board.sg && board.sg.data && board.sg.data.activeCamera,
  board.sg && board.sg.data && board.sg.data.sceneObjects && board.sg.data.sceneObjects[board.sg.data.activeCamera]])

// Display of the move: 'b1' | 'b2' | 'b3' | 'start'; without sheet only the start image; c = columns
const styleOfTile = (board, mv, o) => {
  if (!mv) return null
  if (!mv.frames) return 'start'
  const st = MoveInfo.styleOf(board, o.moveStyle)
  return st === 'b1' && o.gridDim[0] === 1 ? 'b2' : st
}

// Boards with a move but without a precomputed sheet (hint on the export page)
const movesWithoutPreview = project => flatBoards(project).filter(({ scene, board }) => { const m = moveOf(board, scene); return m && !m.frames }).length

const moveLabel = (board, scene) => {
  const info = moveOf(board, scene)
  if (info && info.label) return info.label
  const mv = board.cameraMove && board.cameraMove.type
  if (!mv) return 'Static'
  const m = CameraMove.MOVES.find(x => x.key === mv)
  return m ? m.label : mv
}

const splitDialogue = text => {
  const t = String(text || '').replace(/\s+/g, ' ').trim()
  const m = /^([^:]{1,30}):\s*(.+)$/.exec(t)
  return m ? { name: m[1].trim(), line: m[2] } : { name: '', line: t }
}

const seconds = ms => +(Number(ms) / 1000).toFixed(1)

// 0:03 or 0:02.5
const fmtDur = ms => {
  const t = Math.max(0, Number(ms) || 0) / 1000
  const m = Math.floor(t / 60)
  const s = +(t - m * 60).toFixed(1)
  const sp = Number.isInteger(s) ? String(s).padStart(2, '0') : (s < 10 ? '0' : '') + s
  return `${m}:${sp}`
}

const sceneLabel = (project, scene) => project.script && scene.sceneNumber != null ? `${scene.sceneNumber} ⋅ ${scene.title}` : String(scene.title || '')

const projectTitle = (project, o) => o.title || project.title || (project.scenes[0] && project.scenes[0].title) || 'Storyboard'

// Poster frame (JPG, written by Storyboarder on save), otherwise the board PNG
const imagePath = (scene, board) => {
  const dir = path.join(path.dirname(scene.storyboarderFilePath), 'images')
  const poster = path.join(dir, boardFilenameForPosterFrame(board))
  return fs.existsSync(poster) || !board.url ? poster : path.join(dir, board.url)
}

// All boards in order, with their scene
const flatBoards = project => {
  const out = []
  project.scenes.forEach((scene, si) => (scene.data.boards || []).forEach((board, i) => out.push({ scene, sceneIndex: si, board, index: i })))
  return out
}

const shotLabel = board => String(board.shot || board.number || '')

// Shot list rows (same data for PDF and CSV)
const SHOT_COLUMNS = ['Shot', 'Scene', 'Size', 'Angle', 'Framing', 'Camera', 'Lens', 'Move', 'Duration', 'Description']
const shotRows = project => flatBoards(project).map(({ scene, board }) => {
  const info = BoardInfo.shotInfo(board) || {}
  const framing = info.framing ? (info.on ? `${info.framing} on ${info.on}` : String(info.framing)) : ''
  const dia = splitDialogue(board.dialogue)
  const description = [String(board.action || '').trim(), dia.line ? `${dia.name ? dia.name + ': ' : ''}“${dia.line}”` : ''].filter(Boolean).join(' — ')
  return {
    board,
    scene,
    cells: [
      shotLabel(board),
      sceneLabel(project, scene),
      info.size || '',
      info.angle ? (ANGLE_NAMES[info.angle] || info.angle) : '',
      framing,
      info.camera || '',
      info.mm != null ? `${info.mm} mm` : '',
      moveLabel(board, scene),
      String(seconds(boardDuration(scene.data, board))),
      description
    ]
  }
})

// transition after this board (null = hard cut) / fade in before the first board of its scene
const trOut = (scene, board) => {
  const boards = (scene && scene.data && scene.data.boards) || []
  const i = boards.indexOf(board)
  return i < 0 ? null : Transitions.outAt(boards, i)
}
const trIn = (scene, board) => {
  const boards = (scene && scene.data && scene.data.boards) || []
  return boards[0] === board ? Transitions.inAt(boards) : null
}

const csvField = v => {
  const s = String(v == null ? '' : v)
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s
}

// UTF-8 with BOM, comma, CRLF (Excel-friendly)
// last column "Transition out" (appended, so existing spreadsheet templates keep their columns)
const shotListCsv = project =>
  '﻿' + [[...SHOT_COLUMNS, 'Transition out'], ...shotRows(project).map(r => [...r.cells, Transitions.listLabel(trOut(r.scene, r.board))])].map(row => row.map(csvField).join(',')).join('\r\n') + '\r\n'

/* ---------- pdfkit ---------- */

// Set "foreign" characters (Cyrillic, CJK ...) with the fallback font, like generate.js
const patchPDFDocument = doc => {
  const fn = doc.text
  doc.text = function () {
    const [text, ...rest] = arguments
    if (stringContainsForeign(text)) this.font(FALLBACK)
    // Without a height, pdfkit adds pages by itself when text runs past the page bottom
    // (very long dialogue): stray pages, rows upside down. The layout clips anyway, so stop at the page edge.
    const i = rest.findIndex(a => a && typeof a === 'object')
    const opts = i >= 0 ? rest[i] : {}
    if (opts.lineBreak !== false && opts.height == null && this.page) {
      const y = typeof rest[1] === 'number' ? rest[1] : this.y
      const capped = Object.assign({}, opts, { height: Math.max(0, this.page.height - y) })
      if (i >= 0) rest[i] = capped; else rest.push(capped)
    }
    fn.apply(this, [text, ...rest])
    return this
  }
}

const newDoc = (o, title) => {
  const doc = new PDFDocument({ autoFirstPage: false, size: o.paperSize, info: { Title: title, Creator: `Storyboarder Extended v${pkg.version}` } })
  patchPDFDocument(doc)
  doc.registerFont(THIN, THIN)
  doc.registerFont(BOLD, BOLD)
  doc.registerFont(REGULAR, REGULAR)
  return doc
}

const addPage = (doc, o) => doc.addPage({ margins: { top: 0, right: 0, bottom: 0, left: 0 }, size: o.paperSize })

// Line made of pieces [{ t, font, color }] -> height at width w. Measured by test-drawing on the measuring document
// (heightOfString wraps mixed fonts with "continued" differently than real drawing -> overlaps).
const segsHeight = (doc, segs, size, w) => {
  if (!segs.some(s => s.t)) return 0
  drawSegs(doc, segs, size, 0, 0, w)
  const h = doc.y
  if (doc.y > 400) doc.y = 0
  return h
}

const drawSegs = (doc, segs, size, x, y, w) => {
  const parts = segs.filter(s => s.t)
  parts.forEach((s, i) => {
    doc.font(s.font).fontSize(size).fillColor(s.color || '#000')
    if (i === 0) doc.text(s.t, x, y, { width: w, align: s.align || 'left', continued: i < parts.length - 1 })
    else doc.text(s.t, { continued: i < parts.length - 1 })
  })
}

// Content below a board, in the order of the export page
const textLines = (board, o, mv, scene) => {
  const lines = []
  if (o.cameraMove && mv && mv.head !== 'STATIC') {
    lines.push([{ t: mv.head, font: BOLD }, ...(mv.rest ? [{ t: mv.rest, font: REGULAR }] : [])])
  } else if (o.cameraMove && mv) {
    // static camera (sheet only animates figures): no 'STATIC' label, only the lens/time details if any
    const rest = String(mv.rest || '').replace(/^ ⋅ /, '')
    if (rest) lines.push([{ t: rest, font: REGULAR }])
  } else if (o.cameraMove) {
    const m = moveParts(board)
    if (m.head) lines.push([{ t: m.head, font: BOLD }, ...(m.body ? [{ t: ' – ' + m.body, font: REGULAR }] : [])])
  }
  if (o.cameraMove) {
    // figure moves from keyframes: "BEDRAENGTER backs away from camera, ANGREIFER follows"
    let parts = []
    try { parts = FigureMove.movementParts(board) } catch (e) { parts = [] }
    if (parts.length) lines.push(parts.flatMap((p, i) => [{ t: (i ? ', ' : '') + p.name + ' ', font: BOLD }, { t: p.text, font: REGULAR }]))
  }
  if (o.dialogue && String(board.dialogue || '').trim()) {
    const d = splitDialogue(board.dialogue)
    lines.push(d.name ? [{ t: d.name + ' ', font: BOLD }, { t: d.line, font: REGULAR }] : [{ t: d.line, font: REGULAR }])
  }
  if (o.action && String(board.action || '').trim()) lines.push([{ t: String(board.action).trim(), font: REGULAR }])
  if (o.notes && String(board.notes || '').trim()) lines.push([{ t: String(board.notes).trim(), font: REGULAR, color: '#555' }])
  if (o.cameraData) {
    const cd = cameraData(board)
    if (cd) lines.push([{ t: cd, font: REGULAR, color: '#555' }])
  }
  // screenplay notation of the transition after this board, right-aligned, without duration (a hard cut shows nothing)
  const tr = Transitions.notation(trOut(scene, board))
  if (tr) lines.push([{ t: tr, font: BOLD, align: 'right' }])
  return lines
}

const linesHeight = (doc, lines, size, w) => lines.reduce((h, segs) => h + segsHeight(doc, segs, size, w) + LINE_GAP, 0)

const drawLines = (doc, lines, size, x, y, w, maxH) => {
  doc.save().rect(x - 1, y - 1, w + 2, maxH + 2).clip()
  let cy = y
  for (const segs of lines) {
    drawSegs(doc, segs, size, x, cy, w)
    cy = doc.y + LINE_GAP
  }
  doc.restore()
}

// Text of one table cell so that it never runs past maxH (into the next row or the footer):
// first shrink the font in 0.5 pt steps down to minSize, then cut the text and end it with '…'.
// -> { lines, size }
const ELLIPSIS = '…'
const cutSegs = (segs, n) => {
  const out = []
  let left = n
  for (const s of segs) {
    if (left <= 0) break
    const t = String(s.t || '')
    out.push(Object.assign({}, s, { t: t.slice(0, left) }))
    left -= t.length
  }
  if (!out.length) return null
  const last = out[out.length - 1]
  last.t = last.t.replace(/\s+$/, '') + ELLIPSIS
  return out
}
const fitLines = (doc, lines, size, minSize, w, maxH) => {
  for (let s = size; s >= minSize - 1e-6; s -= 0.5) {
    if (linesHeight(doc, lines, s, w) <= maxH) return { lines, size: s }
  }
  const s = minSize
  const fits = ls => linesHeight(doc, ls, s, w) <= maxH
  const out = []
  for (const segs of lines) {
    if (fits([...out, segs])) { out.push(segs); continue }
    const total = segs.reduce((n, p) => n + String(p.t || '').length, 0)
    let lo = 0
    let hi = total
    while (lo < hi) { // longest prefix (in characters) that still fits with the ellipsis
      const mid = Math.ceil((lo + hi) / 2)
      if (fits([...out, cutSegs(segs, mid)])) lo = mid
      else hi = mid - 1
    }
    if (lo > 0) out.push(cutSegs(segs, lo))
    else if (out.length) { // not even one character fits: mark the previous line as cut
      const prev = out[out.length - 1]
      const plen = prev.reduce((n, p) => n + String(p.t || '').length, 0)
      const marked = cutSegs(prev, plen)
      if (fits([...out.slice(0, -1), marked])) out[out.length - 1] = marked
    }
    break
  }
  return { lines: out, size: s }
}

// Image or placeholder
const drawImage = (doc, file, x, y, w, h) => {
  if (fs.existsSync(file)) {
    doc.image(file, x, y, { fit: [w, h] })
  } else {
    doc.save().rect(x, y, w, h).fill('#e8e8e8')
    doc.fillColor('#888').font(REGULAR).fontSize(7).text('No image', x, y + h / 2 - 4, { width: w, align: 'center', lineBreak: false })
    doc.restore()
  }
  doc.save().lineWidth(0.5).strokeColor('#000').rect(x, y, w, h).stroke().restore()
}

// Frame of the camera move sheet: cut out by o.frameImage (export page: Electron nativeImage),
// otherwise the whole sheet clipped (pdfkit embeds it once per file)
// Long moves: each frame names its own sheet file (mv.frameFiles, see move-info.js)
const sheetPath = (scene, url) => path.join(path.dirname(scene.storyboarderFilePath), 'images', url)
const drawFrame = (doc, o, scene, board, mv, i, x, y, w, h) => {
  const file = mv && mv.frames ? sheetPath(scene, (mv.frameFiles && mv.frameFiles[i]) || mv.sheet.url) : null
  if (!file || !fs.existsSync(file)) return drawImage(doc, imagePath(scene, board), x, y, w, h)
  const r = mv.frames[i]
  let buf = null
  if (o.frameImage) { try { buf = o.frameImage(file, r) } catch (e) { buf = null; logWarn(`PDF export: could not cut frame ${i} out of the camera move sheet ${file} (board ${board.uid}), using the whole sheet clipped`, e) } }
  if (buf) {
    doc.image(buf, x, y, { width: w, height: h })
  } else {
    const k = w / r[2], sh = mv.sheet
    const [pw, ph] = mv.partSizes ? mv.partSizes[i] : [sh.cols * sh.width, Math.ceil(sh.frames / sh.cols) * sh.height]
    doc.save().rect(x, y, w, h).clip()
    doc.image(file, x - r[0] * k, y - r[1] * k, { width: pw * k, height: ph * k })
    doc.restore()
  }
  doc.save().lineWidth(0.5).strokeColor('#000').rect(x, y, w, h).stroke().restore()
}

// Small label in the lower left image corner (B2/B3)
const frameTag = (doc, text, x, y, h) => {
  doc.save().font(BOLD).fontSize(6)
  const tw = doc.widthOfString(text) + 6
  doc.rect(x, y + h - 8, tw, 8).fill('#fff')
  doc.fillColor('#000').text(text, x + 3, y + h - 7, { lineBreak: false })
  doc.restore()
}

// Dashed end frame in the start image (B3), after the arrows. ef.quad = the end camera's view projected
// into the start image ([TL, TR, BR, BL] in image sizes, a quadrilateral in perspective); clipped to the image.
const queueEndFrame = (pending, ef, rect) => {
  if (!ef || !ef.quad) return
  pending.push({ draw: doc => {
    const pts = ef.quad.map(([u, v]) => [rect.x + rect.w * u, rect.y + rect.h * v])
    doc.save().rect(rect.x, rect.y, rect.w, rect.h).clip()
    doc.polygon(...pts).lineWidth(2.6).lineJoin('miter').strokeColor('#fff').stroke()
    doc.polygon(...pts).lineWidth(1.3).dash(5, { space: 3 }).strokeColor('#151515').stroke().undash()
    doc.restore()
    // label above the upper right corner, kept inside the image
    doc.save().font(BOLD).fontSize(6.5)
    const tw = doc.widthOfString(ef.label)
    const [tr, tl] = [pts[1], pts[0]]
    let lx = Math.min(tr[0], rect.x + rect.w) - 2 - tw
    let ly = Math.min(tr[1], tl[1]) - 9
    lx = Math.max(rect.x + 2, Math.min(rect.x + rect.w - 2 - tw, lx))
    ly = Math.max(rect.y + 2, Math.min(rect.y + rect.h - 10, ly))
    doc.lineWidth(2).lineJoin('round').strokeColor('#151515').fillColor('#fff')
    doc.text(ef.label, lx, ly, { lineBreak: false, stroke: true, fill: true })
    doc.fillColor('#fff').text(ef.label, lx, ly, { lineBreak: false })
    doc.restore()
  } })
}

// Camera arrows are drawn after all boards of a page (they extend beyond the image edge)
const flushArrows = (doc, pending) => {
  for (const { move, rect, compact, overhang, draw } of pending) {
    if (draw) { draw(doc); continue }
    const { prims } = CameraMove.layout(move, rect, { compact: compact || CameraMove.TWO_FRAMES.includes(move.type), overhang })
    // overhang: the outline stays inside the image, so the part outside gets the same light margin as in the main window
    // (camera-move-layer__margin), otherwise white arrows would vanish on the white page (Yannic 23.11.)
    const over = overhang ? CameraMove.primsOverflow(prims, rect) : 0
    if (over > 0.5) {
      const m = over + 8 * rect.w / 360
      doc.save()
      doc.rect(rect.x - m, rect.y - m, rect.w + 2 * m, rect.h + 2 * m).rect(rect.x, rect.y, rect.w, rect.h).fill('#e9e9e6', 'even-odd')
      doc.rect(rect.x - m, rect.y - m, rect.w + 2 * m, rect.h + 2 * m).lineWidth(0.5).stroke('#9a9aa2')
      doc.restore()
    }
    CameraMove.toPDF(doc, prims)
  }
  pending.length = 0
}

// Figure arrows (keyframed figures/objects) for an image rect; camera 'board' = raw board camera, 'pdf' = start of the move.
// Only queued when there are arrows, so boards without figure keys stay unchanged.
const queueFigures = (pending, board, scene, rect, o, camera) => {
  if (!o.arrows) return
  let arrows = []
  try { arrows = FigureMove.layout(board, (scene && scene.data && scene.data.aspectRatio) || 16 / 9, { camera }) } catch (e) { logWarn('PDF export: figure arrows failed', e); arrows = [] }
  if (arrows.length) pending.push({ draw: d => FigureMove.toPDF(d, arrows, rect) })
}
// Camera of frame 0: the sheet frame shows the start of the move, the fallback (no sheet file) the board image
const startCamera = (scene, mv) => {
  const file = mv && mv.frames ? sheetPath(scene, (mv.frameFiles && mv.frameFiles[0]) || mv.sheet.url) : null
  return file && fs.existsSync(file) ? 'pdf' : 'board'
}

const queueArrow = (pending, board, rect, o, mv) => {
  const move = mv ? mv.arrow : board.cameraMove
  if (!o.arrows || !move || !move.type) return
  // "In image": everything inside; "Outside": push/pull reach out like on the board (overhang per board or default)
  const outside = o.arrowMode === 'outside'
  pending.push({ move, rect, compact: !outside, overhang: outside ? CameraMove.overhangOf(board.cameraMove && board.cameraMove.type === move.type ? board.cameraMove : move, o.arrowOverhang) : 0 })
}

/* ---------- Header, footer ---------- */

// Same rule as the shot labels (main-window updateSceneTiming): a scene without any "new shot"
// mark numbers every board as its own shot (1A, 2A, ...); otherwise a shot starts at board 0 and at each mark.
const sceneShotCount = boards => boards.some(b => b.newShot)
  ? boards.filter((b, i) => i === 0 || b.newShot).length
  : boards.length

const projectStats = project => {
  const all = flatBoards(project)
  return {
    boards: all.length,
    shots: project.scenes.reduce((sum, s) => sum + sceneShotCount(s.data.boards || []), 0),
    duration: project.scenes.reduce((sum, s) => sum + ((s.data.boards || []).length ? sceneDuration(s.data) : 0), 0),
    aspect: project.scenes[0] && project.scenes[0].data.aspectRatio
  }
}

const HUMAN_ASPECT = { '2.390': '2.39:1', '2.000': '2.00:1', '1.850': '1.85:1', '1.778': '16:9', '0.563': '9:16', '1.000': '1:1', '1.334': '4:3' }
const humanAspect = a => HUMAN_ASPECT[Number(a).toFixed(3)] || Number(a).toFixed(3)

const contentRect = o => {
  const [W, H] = o.paperSize
  const headerH = o.header ? 38 : (o.pageNumbers ? 12 : 0)
  const footerH = o.header ? 14 : 0
  const y0 = MARGIN + headerH + (headerH ? 8 : 0)
  const y1 = H - MARGIN - footerH - (footerH ? 6 : 0)
  return { x: MARGIN, y: y0, w: W - 2 * MARGIN, h: y1 - y0 }
}

const drawChrome = (doc, ctx, pageIndex, total) => {
  const { project, o, stats, kindLabel } = ctx
  const [W, H] = o.paperSize
  const w = W - 2 * MARGIN
  doc.save()
  if (o.header) {
    doc.font(BOLD).fontSize(18).fillColor('#000')
    doc.text(projectTitle(project, o), MARGIN, MARGIN, { width: w - 60, lineBreak: false, continued: !!kindLabel })
    if (kindLabel) doc.font(THIN).text(' / ' + kindLabel, { continued: false })
    const parts = [`Boards ${stats.boards}`, `Shots ${stats.shots}`, `Duration ${fmtDur(stats.duration)}`]
    if (stats.aspect) parts.push(`Aspect ratio ${humanAspect(stats.aspect)}`)
    const stamp = [o.stamp, moment(new Date()).format('D MMM YYYY').toUpperCase()].filter(Boolean).join(' ')
    doc.font(THIN).fontSize(7).fillColor('#444')
    doc.text(parts.join('  /  ') + (stamp ? '   ⋅   ' + stamp : ''), MARGIN, MARGIN + 24, { width: w, lineBreak: false })
  }
  if (o.pageNumbers) {
    doc.font(THIN).fontSize(8).fillColor('#444').text(`${pageIndex + 1} / ${total}`, MARGIN, MARGIN + 2, { width: w, align: 'right', lineBreak: false })
  }
  if (o.header) {
    doc.font(THIN).fontSize(7).fillColor('#777')
    doc.text('Storyboarder Extended – based on Storyboarder by Wonder Unit', MARGIN, H - MARGIN - 8, { width: w / 2, lineBreak: false })
    doc.text(ctx.fileLabel || '', MARGIN + w / 2, H - MARGIN - 8, { width: w / 2, align: 'right', lineBreak: false })
  }
  doc.restore()
}

/* ---------- Storyboard (grid) ---------- */

// Width of a board in grid slots: normal 1, B2/B3 1.5 (start image + small column), B1 the whole row
const slotUnits = (style, c) => style === 'b1' ? c : ((style === 'b2' || style === 'b3') && c >= 2 ? 1.5 : 1)

// Boards -> pages made of rows (counting only, no measuring). The rows fill up by slot widths,
// so boards with a camera move take more room and the following boards move along.
const planRows = (project, o) => {
  const [c, r] = o.gridDim
  const pages = []
  let page = null
  let row = null
  let prevScene = null
  const newPage = () => { page = { index: pages.length, rows: [] }; pages.push(page); row = null }
  project.scenes.forEach((scene, si) => {
    const boards = scene.data.boards || []
    if (!boards.length) return
    if (!page || (o.scenes === 'page' && page.rows.length)) newPage()
    const aspect = scene.data.aspectRatio || 16 / 9
    boards.forEach((board, k) => {
      const sceneStart = k === 0
      const mv = moveOf(board, scene)
      const style = styleOfTile(board, mv, o)
      const units = slotUnits(style, c)
      // A scene change starts a new row, except with "Off" and the same aspect ratio (then the grid continues)
      const breaks = sceneStart && (o.scenes !== 'off' || !prevScene || (prevScene.data.aspectRatio || 16 / 9) !== aspect)
      if (!row || (row.boards.length && row.units + units > c + 1e-6) || breaks) {
        if (page.rows.length >= r) newPage()
        row = { scene, sceneIndex: si, boards: [], units: 0, firstIndex: k, aspect, heading: false, cont: false }
        if (o.scenes !== 'off') {
          if (sceneStart) row.heading = true
          else if (page.rows.length === 0) { row.heading = true; row.cont = true }
        }
        page.rows.push(row)
      }
      row.boards.push({ board, scene, mv, style, units })
      row.units += units
    })
    prevScene = scene
  })
  if (!pages.length) newPage()
  return pages
}

const CAPTION_H = 9.5 // B1: caption line under each frame

// Measure heights and choose the image size so the page fits without losing text
const measureRows = (doc, rows, g, o, anyMove) => {
  const [c] = o.gridDim
  const side = c === 1
  const outside = o.arrows && o.arrowMode === 'outside' && anyMove
  const Wc = (g.w - (c - 1) * GAP_X) / c
  const padX = outside ? Wc * 0.15 : 0
  // vertical room for push/pull arrows reaching out of the top/bottom corners
  const padY = outside ? Math.max(10, Wc * 0.1) : 0
  const size = o.textSize
  const topH = o.shotNumber ? TOP_H : 0
  const slotW = u => u * Wc + (u - 1) * GAP_X
  for (const row of rows) {
    const aspect = row.aspect
    const imgMaxW = side ? Wc * 0.56 - 2 * padX : Wc - 2 * padX
    const tw = side ? Wc - (imgMaxW + 2 * padX) - 12 : imgMaxW
    row.tiles = row.boards.map(({ board, scene, mv, style, units }) => {
      const lines = textLines(board, o, mv, scene)
      // text width at image scale s = width of what is drawn above it (never wider than the image):
      // B1 -> whole row, B2/B3 -> start image + stack, otherwise -> the image
      const avail = slotW(units) - 2 * padX
      const twAt = side ? () => tw
        : style === 'b1' ? () => g.w - 2 * padX
        : (mv && (style === 'b2' || style === 'b3')) ? s => {
          const iw = Math.min(imgMaxW * s, (avail - 3 + 1.5 * aspect) / 1.5)
          return Math.min(avail, iw + 3 + iw / 2 - 1.5 * aspect)
        }
        : s => imgMaxW * s
      const textHAt = s => linesHeight(doc, lines, size, twAt(s))
      return { board, scene, mv, style, units, lines, twAt, textHAt, tw: twAt(1), textH: textHAt(1) }
    })
    const capH = row.tiles.some(t => t.style === 'b1') ? CAPTION_H : 0
    Object.assign(row, { aspect, imgMaxW, tw, textH: Math.max(...row.tiles.map(t => t.textH)), headingH: row.heading ? HEADING_H : 0, topH, padX, padY, side, Wc, capH })
    row.textHAt = s => Math.max(...row.tiles.map(t => t.textHAt(s)))
  }
  const rowH = (row, s, textH) => {
    const imgBlock = row.imgMaxW * s / row.aspect + 2 * row.padY + row.capH
    const body = row.side ? Math.max(imgBlock, textH) : imgBlock + (textH ? 3 + textH : 0)
    return row.headingH + row.topH + body
  }
  const total = (s, f) => rows.reduce((sum, row) => sum + rowH(row, s, row.textHAt(s) * f), 0) + Math.max(0, rows.length - 1) * GAP_Y
  let s = 1
  while (s > MIN_SCALE && total(s, 1) > g.h) s -= 0.02
  let f = 1
  if (total(s, 1) > g.h) { // Emergency: truncate text (cut off) instead of running over the edge
    const rest = total(s, 0)
    f = Math.max(0.1, (g.h - rest) / Math.max(1, total(s, 1) - rest))
  }
  let y = g.y
  for (const row of rows) {
    row.s = s
    row.textH = row.textHAt(s)
    row.tiles.forEach(t => { t.tw = t.twAt(s) })
    row.iw = row.imgMaxW * s
    row.ih = row.iw / row.aspect
    row.textShown = row.textH * f
    row.natural = rowH(row, 1, row.textHAt(1)) // Height without shrinking: grows with the text
    row.h = rowH(row, s, row.textShown)
    row.y = y
    // tile positions (also for clicks in the preview): x moves on by the slot width
    let x = g.x
    for (const t of row.tiles) {
      t.h = row.h // all tiles in a row have the same height
      t.x = x
      t.w = row.side || t.style === 'b1' ? g.w : slotW(t.units)
      t.y = y + row.headingH
      x += t.w + GAP_X
    }
    y += row.h + GAP_Y
  }
}

// B2/B3: large start image + two small frames stacked beside it (3 pt gaps); total = used width
const stackSize = (row, tile) => {
  const a = row.aspect
  const avail = row.side ? row.iw : tile.w - 2 * row.padX
  const iw = Math.min(row.iw, (avail - 3 + 1.5 * a) / 1.5), ih = iw / a
  const sh = (ih - 3) / 2, sw = sh * a
  return { iw, ih, sh, sw, total: iw + 3 + sw }
}

// Images of one tile: normal board, B1 (three frames in a row), B2/B3 (start + small middle/end), start only
const drawTileImages = (doc, row, tile, ix, iy, o, pending) => {
  const { board, scene, mv, style } = tile
  const a = row.aspect
  if (!mv) {
    drawImage(doc, imagePath(scene, board), ix, iy, row.iw, row.ih)
    queueFigures(pending, board, scene, { x: ix, y: iy, w: row.iw, h: row.ih }, o, 'board')
    queueArrow(pending, board, { x: ix, y: iy, w: row.iw, h: row.ih }, o)
    return
  }
  const avail = row.side ? row.iw : tile.w - 2 * row.padX
  if (style === 'b1') {
    const fw = Math.min(row.iw, (avail - 2 * GAP_X) / 3), fh = fw / a
    const step = fw === row.iw ? row.Wc + GAP_X : fw + GAP_X
    for (let i = 0; i < 3; i++) {
      const fx = ix + i * step
      drawFrame(doc, o, scene, board, mv, i, fx, iy, fw, fh)
      doc.save().font(REGULAR).fontSize(6.5).fillColor('#333').text(mv.captions[i], fx, iy + fh + 1.5, { width: fw, lineBreak: false }).restore()
    }
    queueFigures(pending, board, scene, { x: ix, y: iy, w: fw, h: fh }, o, startCamera(scene, mv))
    queueArrow(pending, board, { x: ix, y: iy, w: fw, h: fh }, o, mv)
    return
  }
  if (style === 'b2' || style === 'b3') {
    const { iw, ih, sh, sw } = stackSize(row, tile)
    drawFrame(doc, o, scene, board, mv, 0, ix, iy, iw, ih)
    drawFrame(doc, o, scene, board, mv, 1, ix + iw + 3, iy, sw, sh)
    drawFrame(doc, o, scene, board, mv, 2, ix + iw + 3, iy + sh + 3, sw, sh)
    frameTag(doc, mv.captions[1], ix + iw + 3, iy, sh)
    frameTag(doc, mv.captions[2], ix + iw + 3, iy + sh + 3, sh)
    const rect = { x: ix, y: iy, w: iw, h: ih }
    queueFigures(pending, board, scene, rect, o, startCamera(scene, mv))
    queueArrow(pending, board, rect, o, mv)
    if (style === 'b3') queueEndFrame(pending, mv.endFrame, rect)
    pending.push({ draw: d => frameTag(d, mv.captions[0], ix, iy, ih) }) // start label on top of the arrows
    return
  }
  // start only (also: move without a sheet -> poster frame)
  drawFrame(doc, o, scene, board, mv, 0, ix, iy, row.iw, row.ih)
  queueFigures(pending, board, scene, { x: ix, y: iy, w: row.iw, h: row.ih }, o, startCamera(scene, mv))
  queueArrow(pending, board, { x: ix, y: iy, w: row.iw, h: row.ih }, o, mv)
}

const drawRows = (doc, rows, g, o, project) => {
  const pending = []
  for (const row of rows) {
    const y = row.y
    if (row.heading) {
      doc.save().font(BOLD).fontSize(9).fillColor('#000')
        .text((sceneLabel(project, row.scene) + (row.cont ? '  (cont.)' : '')).toUpperCase(), g.x, y + 2, { width: g.w, lineBreak: false })
      doc.lineWidth(0.6).strokeColor('#000').moveTo(g.x, y + 13).lineTo(g.x + g.w, y + 13).stroke().restore()
    }
    const ty = y + row.headingH
    row.tiles.forEach(tile => {
      const { board } = tile
      const ix = tile.x + row.padX
      const headW = row.side || !tile.mv || tile.style === 'start' ? row.iw
        : (tile.style === 'b1' ? tile.w - 2 * row.padX : Math.min(tile.w - 2 * row.padX, stackSize(row, tile).total))
      if (o.shotNumber) {
        doc.font(board.newShot ? BOLD : THIN).fontSize(o.textSize).fillColor('#000')
          .text(shotLabel(board), ix, ty, { width: headW, lineBreak: false, continued: false })
      }
      const fin = trIn(tile.scene, board)
      if (fin) {
        const lx = o.shotNumber ? ix + doc.font(board.newShot ? BOLD : THIN).fontSize(o.textSize).widthOfString(shotLabel(board) + '  ') : ix
        doc.font(BOLD).fontSize(o.textSize).fillColor('#000').text(Transitions.notation(fin), lx, ty, { lineBreak: false })
      }
      if (o.shotNumber) {
        doc.font(THIN).fontSize(o.textSize - 1).fillColor('#444')
          .text(fmtDur(boardDuration(tile.scene.data, board)), ix, ty + 0.5, { width: headW, align: 'right', lineBreak: false })
      }
      const iy = ty + row.topH + row.padY
      drawTileImages(doc, row, tile, ix, iy, o, pending)
      if (tile.lines.length) {
        if (row.side) drawLines(doc, tile.lines, o.textSize, ix + row.iw + row.padX + 12, iy, row.tw, row.textShown)
        else drawLines(doc, tile.lines, o.textSize, ix, iy + row.ih + row.capH + row.padY + 3, tile.tw, row.textShown)
      }
    })
  }
  flushArrows(doc, pending)
}

/* ---------- Shooting board (one row per board) ---------- */

const hLine = (doc, x1, x2, y, w = 0.4, color = '#999') => doc.save().lineWidth(w).strokeColor(color).moveTo(x1, y).lineTo(x2, y).stroke().restore()

const paginate = (rows, areaH, headH, gap) => {
  const pages = []
  let page = null
  let y = 0
  for (const row of rows) {
    if (!page || y + row.h > areaH) { page = { index: pages.length, rows: [] }; pages.push(page); y = headH }
    row.y = y
    page.rows.push(row)
    y += row.h + gap
  }
  if (!pages.length) pages.push({ index: 0, rows: [] })
  return pages
}

const shootingColumns = (g, imgW) => {
  const shotW = 46
  const gap = 10
  const restW = g.w - shotW - imgW - 5 * gap
  const weights = [0.15, 0.2, 0.2, 0.08, 0.37]
  const widths = weights.map(wt => restW * wt)
  const xs = []
  let x = g.x
  xs.push(x); x += shotW + gap // shot
  xs.push(x); x += imgW + gap // image
  widths.forEach(w => { xs.push(x); x += w + gap })
  return { xs, shotW, widths, imgW }
}

const shootingCells = (board, scene, project) => {
  const info = BoardInfo.shotInfo(board) || {}
  const m = moveParts(board)
  const dia = splitDialogue(board.dialogue)
  const dur = seconds(boardDuration(scene.data, board))
  const cam = [[{ t: info.camera || '–', font: BOLD }], ...(info.mm != null ? [[{ t: `${info.mm} mm`, font: REGULAR }]] : [])]
  const sag = [
    info.size && [{ t: info.size, font: REGULAR }],
    info.angle && [{ t: ANGLE_NAMES[info.angle] || info.angle, font: REGULAR }],
    info.framing && [{ t: info.on ? `${info.framing} on ${info.on}` : info.framing, font: REGULAR }]
  ].filter(Boolean)
  const mv = moveOf(board, scene)
  const mvRest = mv && mv.rest.replace(/^ ⋅ /, '')
  const move = mv
    ? [[{ t: mv.head, font: BOLD }], ...(mvRest ? [[{ t: mvRest, font: REGULAR, color: '#444' }]] : [])]
    : [[{ t: moveLabel(board, scene), font: BOLD }], ...(m.body ? [[{ t: m.body, font: REGULAR, color: '#444' }]] : [])]
  let figs = []
  try { figs = FigureMove.movementParts(board) } catch (e) { figs = [] }
  for (const p of figs) move.push([{ t: p.name + ' ', font: BOLD }, { t: p.text, font: REGULAR, color: '#444' }])
  const text = []
  if (dia.line) text.push(dia.name ? [{ t: dia.name + ' ', font: BOLD }, { t: dia.line, font: REGULAR }] : [{ t: dia.line, font: REGULAR }])
  if (String(board.action || '').trim()) text.push([{ t: String(board.action).trim(), font: REGULAR }])
  if (String(board.notes || '').trim()) text.push([{ t: String(board.notes).trim(), font: REGULAR, color: '#555' }])
  return [cam, sag, move, [[{ t: `${dur} s`, font: REGULAR }]], text]
}

// small label on a white background, vertically centred on y
const trBand = (doc, text, x, y) => {
  doc.save().font(BOLD).fontSize(6)
  const w = doc.widthOfString(text) + 6
  doc.rect(x, y - 4.5, w, 9).fillColor('#fff').fill()
  doc.lineWidth(0.4).strokeColor('#000').rect(x, y - 4.5, w, 9).stroke()
  doc.fillColor('#000').text(text, x + 3, y - 2.6, { lineBreak: false })
  doc.restore()
}

const planShooting = (doc, project, o) => {
  const g = contentRect(o)
  const imgW = Math.min(g.w * 0.3, 220)
  const cols = shootingColumns(g, imgW)
  const size = 8
  const headH = 14
  // A row may grow up to one full page; beyond that the cell text gets smaller, then cut with '…'
  const maxTextH = g.h - headH - 14
  const rows = flatBoards(project).map(({ scene, board }) => {
    const aspect = scene.data.aspectRatio || 16 / 9
    const fitted = shootingCells(board, scene, project).map((lines, i) => fitLines(doc, lines, size, 5.5, cols.widths[i], maxTextH))
    const cells = fitted.map(f => f.lines)
    const sizes = fitted.map(f => f.size)
    const textH = Math.max(0, ...cells.map((lines, i) => linesHeight(doc, lines, sizes[i], cols.widths[i])))
    const ih = imgW / aspect
    return { scene, board, aspect, ih, cells, sizes, h: Math.min(Math.max(ih, textH) + 14, g.h - headH) }
  })
  const pages = paginate(rows, g.h, headH, 0)
  return { g, cols, size, headH, pages, kindLabel: 'Shooting board' }
}

const drawShooting = (doc, plan, page, o, project) => {
  const { g, cols, size, headH } = plan
  const pending = []
  const heads = ['SHOT', '', 'CAMERA / LENS', 'SIZE ⋅ ANGLE ⋅ FRAMING', 'MOVE', 'DURATION', 'DIALOGUE / ACTION']
  doc.save().font(BOLD).fontSize(6.5).fillColor('#666')
  heads.forEach((h, i) => { if (h) doc.text(h, cols.xs[i], g.y, { width: i === 0 ? cols.shotW : cols.widths[i - 2] + 10, lineBreak: false }) })
  doc.restore()
  hLine(doc, g.x, g.x + g.w, g.y + headH - 3, 0.8, '#000')
  for (const row of page.rows) {
    const y = g.y + row.y
    hLine(doc, g.x, g.x + g.w, y + row.h - 1)
    const iy = y + 4
    doc.font(BOLD).fontSize(13).fillColor('#000').text(shotLabel(row.board), cols.xs[0], iy, { width: cols.shotW, lineBreak: false })
    if (project.script) doc.font(THIN).fontSize(6.5).fillColor('#555').text(`SC ${row.scene.sceneNumber}`, cols.xs[0], iy + 16, { width: cols.shotW, lineBreak: false })
    const mv = moveOf(row.board, row.scene)
    if (mv) drawFrame(doc, o, row.scene, row.board, mv, 0, cols.xs[1], iy, cols.imgW, row.ih)
    else drawImage(doc, imagePath(row.scene, row.board), cols.xs[1], iy, cols.imgW, row.ih)
    queueFigures(pending, row.board, row.scene, { x: cols.xs[1], y: iy, w: cols.imgW, h: row.ih }, { arrows: true }, mv ? startCamera(row.scene, mv) : 'board')
    queueArrow(pending, row.board, { x: cols.xs[1], y: iy, w: cols.imgW, h: row.ih }, { arrows: true, arrowMode: 'image' }, mv)
    row.cells.forEach((lines, i) => drawLines(doc, lines, row.sizes ? row.sizes[i] : size, cols.xs[i + 2], iy, cols.widths[i], row.h - 8))
  }
  flushArrows(doc, pending)
  // transitions as a band in the divider line between two shots, with duration
  for (const row of page.rows) {
    const y = g.y + row.y
    const fin = trIn(row.scene, row.board)
    if (fin) trBand(doc, Transitions.notation(fin, { withDuration: true }), cols.xs[1], y + 1)
    const t = Transitions.notation(trOut(row.scene, row.board), { withDuration: true })
    if (t) trBand(doc, t, cols.xs[1], y + row.h - 1)
  }
}

/* ---------- Shot list (table with thumbnail) ---------- */

const planShotList = (doc, project, o) => {
  const g = contentRect(o)
  const thumbW = 50
  const weights = [6, 12, 7, 9, 11, 10, 6, 10, 7, 22]
  const gap = 6
  const restW = g.w - thumbW - gap * weights.length
  const sum = weights.reduce((a, b) => a + b, 0)
  const widths = weights.map(wt => restW * wt / sum)
  const xs = [g.x]
  let x = g.x + thumbW + gap
  widths.forEach(w => { xs.push(x); x += w + gap })
  const size = 7
  const headH = 16
  // A row may grow up to one full page; beyond that the cell text gets smaller, then cut with '…'
  const maxTextH = g.h - headH - 8
  const rows = shotRows(project).map(r => {
    const aspect = r.scene.data.aspectRatio || 16 / 9
    const th = thumbW / aspect
    const fitted = r.cells.map((c, i) => c ? fitLines(doc, [[{ t: String(c), font: i === 0 ? BOLD : REGULAR }]], size, 5, widths[i], maxTextH) : null)
    const textH = Math.max(0, ...fitted.map((f, i) => f ? linesHeight(doc, f.lines, f.size, widths[i]) : 0))
    return Object.assign(r, { th, fitted, h: Math.min(Math.max(th, textH) + 8, g.h - headH) })
  })
  const pages = paginate(rows, g.h, headH, 0)
  return { g, xs, widths, thumbW, size, headH, pages, kindLabel: 'Shot list' }
}

const drawShotList = (doc, plan, page) => {
  const { g, xs, widths, thumbW, size, headH } = plan
  doc.save().font(BOLD).fontSize(6.5).fillColor('#666')
  SHOT_COLUMNS.forEach((h, i) => doc.text((i === 8 ? 'DURATION (S)' : h.toUpperCase()), xs[i + 1], g.y, { width: widths[i], lineBreak: false }))
  doc.restore()
  hLine(doc, g.x, g.x + g.w, g.y + headH - 4, 0.8, '#000')
  for (const row of page.rows) {
    const y = g.y + row.y
    hLine(doc, g.x, g.x + g.w, y + row.h - 1)
    drawImage(doc, imagePath(row.scene, row.board), g.x, y + 4, thumbW, row.th)
    row.cells.forEach((c, i) => {
      if (!c) return
      const f = row.fitted && row.fitted[i]
      if (f) return drawLines(doc, f.lines, f.size, xs[i + 1], y + 4, widths[i], row.h - 6)
      doc.save().rect(xs[i + 1] - 1, y + 3, widths[i] + 2, row.h - 5).clip()
      doc.font(i === 0 ? BOLD : REGULAR).fontSize(size).fillColor('#000').text(c, xs[i + 1], y + 4, { width: widths[i] })
      doc.restore()
    })
  }
}

/* ---------- Assembly ---------- */

const plan = (kind, doc, project, o) => {
  if (kind === 'shooting') return planShooting(doc, project, o)
  if (kind === 'shotlist') return planShotList(doc, project, o)
  const g = contentRect(o)
  const pages = planRows(project, o)
  const anyMove = flatBoards(project).some(b => (b.board.cameraMove && b.board.cameraMove.type) || moveOf(b.board, b.scene))
  for (const page of pages) measureRows(doc, page.rows, g, o, anyMove)
  return { g, pages, kindLabel: '' }
}

const measureDoc = (project, o) => {
  const doc = newDoc(o, 'measure')
  addPage(doc, o)
  return doc
}

// Layout without drawing (page count, tests): { pages: [{ rows: [{ h, textH, ... }] }] }
const layout = (kind, project, opts) => {
  const o = normalize(opts)
  return plan(kind, measureDoc(project, o), project, o)
}

const pageCount = (kind, project, opts) => layout(kind, project, opts).pages.length

// pdfkit document (stream); opts.pages = [from, to] (0-based) for the preview
const generate = (kind, { project }, opts) => {
  const o = normalize(opts)
  const p = plan(kind, measureDoc(project, o), project, o)
  const doc = newDoc(o, projectTitle(project, o))
  const total = p.pages.length
  const [a, b] = o.pages || [0, total - 1]
  const ctx = { project, o, stats: projectStats(project), kindLabel: p.kindLabel, fileLabel: o.fileLabel }
  for (const page of p.pages.slice(a, b + 1)) {
    addPage(doc, o)
    drawChrome(doc, ctx, page.index, total)
    if (kind === 'shooting') drawShooting(doc, p, page, o, project)
    else if (kind === 'shotlist') drawShotList(doc, p, page)
    else drawRows(doc, page.rows, p.g, o, project)
  }
  doc.end()
  return doc
}

// Board rectangles of one storyboard page in PDF points (clicks in the preview): [{ uid, x, y, w, h, move }]
const tileRects = (project, opts, pageIndex) => {
  const p = layout('storyboard', project, opts)
  const page = p.pages[pageIndex]
  if (!page) return []
  return [].concat(...page.rows.map(row => row.tiles.map(t => ({ uid: t.board.uid, x: t.x, y: t.y, w: t.w, h: row.h - row.headingH, move: !!t.mv, style: t.style, hasSheet: !!(t.mv && t.mv.frames) }))))
}

module.exports = { KINDS, normalize, paperSize, layout, pageCount, generate, shotRows, shotListCsv, cameraData, SHOT_COLUMNS, fmtDur, tileRects, movesWithoutPreview, MOVE_STYLES: MoveInfo.STYLES }
