// PDF-Generatoren der Export-Seite (UI-KONZEPT.md Station D, Paket M3): Storyboard, Shooting board, Shot list (PDF + CSV).
// Eigenes Layout (kein Raster mit fester Zellgroesse wie in generate.js): die Textfelder wachsen mit dem Inhalt,
// Zeilen einer Reihe sind gleich hoch, ueberlaufende Seiten verkleinern die Bilder statt Text abzuschneiden.
// generate.js (Druckfenster) bleibt unveraendert.
//
// Aufbau: normalize(opts) -> plan(kind, doc, project, o) (reine Rechnung, misst Text mit pdfkit) -> generate(kind, {project}, opts) zeichnet.
const path = require('path')
const fs = require('fs')
const PDFDocument = require('pdfkit')
const moment = require('moment')

const pkg = require('../../../../package.json')
const CameraMove = require('../../shared/camera-move')
const BoardInfo = require('../../window/board-info')
const stringContainsForeign = require('./string-contains-foreign')
const { boardDuration, boardFilenameForPosterFrame } = require('../../models/board')
const { sceneDuration } = require('../../models/scene')

const fontPath = path.join('.', 'src', 'fonts')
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

// Optionen der Export-Seite (state) -> vollstaendige Konfiguration
const normalize = (opts = {}) => {
  const o = Object.assign({
    paper: 'a4', orientation: 'landscape', gridDim: [3, 2], // gridDim = [Spalten, Zeilen]
    scenes: 'headings', // 'headings' | 'page' | 'off'
    shotNumber: true, cameraMove: true, arrows: true, arrowMode: 'image', // 'image' | 'outside'
    dialogue: true, action: false, notes: false, cameraData: false,
    header: true, pageNumbers: true, title: '', stamp: 'DRAFT', textSize: 8, fileLabel: ''
  }, opts)
  o.paperSize = opts.paperSize || paperSize(o.paper, o.orientation)
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(v)) || lo))
  o.gridDim = [clamp(o.gridDim[0], 1, 8), clamp(o.gridDim[1], 1, 8)]
  return o
}

/* ---------- Daten ---------- */

const ANGLE_NAMES = { Low: 'Low angle', Eye: 'Eye level', High: 'High angle', Overhead: 'Overhead' }

// "Cam 2 ⋅ 35 mm ⋅ OTS ⋅ MCU ⋅ Eye level" (leer ohne Shot-Generator-Daten)
const cameraData = board => {
  const info = BoardInfo.shotInfo(board)
  if (!info) return ''
  return [info.camera, info.mm != null ? `${info.mm} mm` : null, info.framing, info.size,
    info.angle ? (ANGLE_NAMES[info.angle] || info.angle) : null].filter(Boolean).join(' ⋅ ')
}

const moveParts = board => {
  const mv = board.cameraMove && board.cameraMove.type ? board.cameraMove : null
  if (!mv) return { head: 'STATIC', body: '' }
  const auto = CameraMove.autoText(mv)
  const custom = mv.text && mv.text.trim()
  const [h, ...rest] = (custom || auto).split(' – ')
  if (rest.length) return { head: h, body: rest.join(' – ') }
  return custom ? { head: auto.split(' – ')[0] || mv.type.toUpperCase(), body: custom } : { head: h, body: '' }
}

const moveLabel = board => {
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

// 0:03 oder 0:02.5
const fmtDur = ms => {
  const t = Math.max(0, Number(ms) || 0) / 1000
  const m = Math.floor(t / 60)
  const s = +(t - m * 60).toFixed(1)
  const sp = Number.isInteger(s) ? String(s).padStart(2, '0') : (s < 10 ? '0' : '') + s
  return `${m}:${sp}`
}

const sceneLabel = (project, scene) => project.script && scene.sceneNumber != null ? `${scene.sceneNumber} ⋅ ${scene.title}` : String(scene.title || '')

const projectTitle = (project, o) => o.title || project.title || (project.scenes[0] && project.scenes[0].title) || 'Storyboard'

// Posterframe (JPG, schreibt Storyboarder beim Speichern), sonst das Board-PNG
const imagePath = (scene, board) => {
  const dir = path.join(path.dirname(scene.storyboarderFilePath), 'images')
  const poster = path.join(dir, boardFilenameForPosterFrame(board))
  return fs.existsSync(poster) || !board.url ? poster : path.join(dir, board.url)
}

// Alle Boards in Reihenfolge mit Szene
const flatBoards = project => {
  const out = []
  project.scenes.forEach((scene, si) => (scene.data.boards || []).forEach((board, i) => out.push({ scene, sceneIndex: si, board, index: i })))
  return out
}

const shotLabel = board => String(board.shot || board.number || '')

// Zeilen der Shot list (gleiche Daten fuer PDF und CSV)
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
      moveLabel(board),
      String(seconds(boardDuration(scene.data, board))),
      description
    ]
  }
})

const csvField = v => {
  const s = String(v == null ? '' : v)
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s
}

// UTF-8 mit BOM, Komma, CRLF (Excel-tauglich)
const shotListCsv = project =>
  '﻿' + [SHOT_COLUMNS, ...shotRows(project).map(r => r.cells)].map(row => row.map(csvField).join(',')).join('\r\n') + '\r\n'

/* ---------- pdfkit ---------- */

// "Fremde" Zeichen (Kyrillisch, CJK ...) mit der Fallback-Schrift setzen, wie generate.js
const patchPDFDocument = doc => {
  const fn = doc.text
  doc.text = function () {
    const [text, ...rest] = arguments
    if (stringContainsForeign(text)) this.font(FALLBACK)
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

// Zeile aus Teilstuecken [{ t, font, color }] -> Hoehe bei Breite w. Gemessen wird durch Probe-Zeichnen auf dem Messdokument
// (heightOfString bricht gemischte Schriften "continued" anders um als das echte Zeichnen -> Ueberlappungen).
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
    if (i === 0) doc.text(s.t, x, y, { width: w, continued: i < parts.length - 1 })
    else doc.text(s.t, { continued: i < parts.length - 1 })
  })
}

// Inhalte unter einem Board in der Reihenfolge der Export-Seite
const textLines = (board, o) => {
  const lines = []
  if (o.cameraMove) {
    const m = moveParts(board)
    lines.push([{ t: m.head, font: BOLD }, ...(m.body ? [{ t: ' – ' + m.body, font: REGULAR }] : [])])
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

// Bild oder Platzhalter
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

// Kamerapfeile werden nach allen Boards einer Seite gezeichnet (ragen ueber den Bildrand)
const flushArrows = (doc, pending) => {
  for (const { move, rect, compact } of pending) CameraMove.toPDF(doc, CameraMove.layout(move, rect, compact || CameraMove.TWO_FRAMES.includes(move.type) ? { compact: true } : {}).prims)
  pending.length = 0
}

const queueArrow = (pending, board, rect, o) => {
  if (!o.arrows || !board.cameraMove || !board.cameraMove.type) return
  pending.push({ move: board.cameraMove, rect, compact: o.arrowMode !== 'outside' })
}

/* ---------- Kopf, Fuss ---------- */

const projectStats = project => {
  const all = flatBoards(project)
  return {
    boards: all.length,
    shots: all.filter(b => b.index === 0 || b.board.newShot).length,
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

/* ---------- Storyboard (Raster) ---------- */

// Boards -> Seiten aus Reihen (nur Zaehlung, kein Messen)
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
      // Szenenwechsel beginnt eine neue Reihe, ausser bei "Off" mit gleichem Seitenverhaeltnis (dann laeuft das Raster durch)
      const breaks = sceneStart && (o.scenes !== 'off' || !prevScene || (prevScene.data.aspectRatio || 16 / 9) !== aspect)
      if (!row || row.boards.length >= c || breaks) {
        if (page.rows.length >= r) newPage()
        row = { scene, sceneIndex: si, boards: [], firstIndex: k, aspect, heading: false, cont: false }
        if (o.scenes !== 'off') {
          if (sceneStart) row.heading = true
          else if (page.rows.length === 0) { row.heading = true; row.cont = true }
        }
        page.rows.push(row)
      }
      row.boards.push({ board, scene })
    })
    prevScene = scene
  })
  if (!pages.length) newPage()
  return pages
}

// Hoehen messen und Bildgroesse so waehlen, dass die Seite ohne Textverlust passt
const measureRows = (doc, rows, g, o, anyMove) => {
  const [c] = o.gridDim
  const side = c === 1
  const outside = o.arrows && o.arrowMode === 'outside' && anyMove
  const Wc = (g.w - (c - 1) * GAP_X) / c
  const padX = outside ? Wc * 0.15 : 0
  const padY = outside ? 10 : 0
  const size = o.textSize
  const topH = o.shotNumber ? TOP_H : 0
  for (const row of rows) {
    const aspect = row.aspect
    const imgMaxW = side ? Wc * 0.56 - 2 * padX : Wc - 2 * padX
    const tw = side ? Wc - (imgMaxW + 2 * padX) - 12 : imgMaxW
    row.tiles = row.boards.map(({ board, scene }) => {
      const lines = textLines(board, o)
      return { board, scene, lines, textH: linesHeight(doc, lines, size, tw) }
    })
    Object.assign(row, { aspect, imgMaxW, tw, textH: Math.max(...row.tiles.map(t => t.textH)), headingH: row.heading ? HEADING_H : 0, topH, padX, padY, side, Wc })
  }
  const rowH = (row, s, textH) => {
    const imgBlock = row.imgMaxW * s / row.aspect + 2 * row.padY
    const body = row.side ? Math.max(imgBlock, textH) : imgBlock + (textH ? 3 + textH : 0)
    return row.headingH + row.topH + body
  }
  const total = (s, f) => rows.reduce((sum, row) => sum + rowH(row, s, row.textH * f), 0) + Math.max(0, rows.length - 1) * GAP_Y
  let s = 1
  while (s > MIN_SCALE && total(s, 1) > g.h) s -= 0.02
  let f = 1
  if (total(s, 1) > g.h) { // Notfall: Text kuerzen (abschneiden), statt ueber den Rand zu laufen
    const rest = total(s, 0)
    f = Math.max(0.1, (g.h - rest) / Math.max(1, total(s, 1) - rest))
  }
  for (const row of rows) {
    row.s = s
    row.iw = row.imgMaxW * s
    row.ih = row.iw / row.aspect
    row.textShown = row.textH * f
    row.natural = rowH(row, 1, row.textH) // Hoehe ohne Verkleinerung: waechst mit dem Text
    row.h = rowH(row, s, row.textShown)
    for (const t of row.tiles) t.h = row.h // alle Kacheln einer Reihe gleich hoch
  }
}

const drawRows = (doc, rows, g, o, project) => {
  const pending = []
  let y = g.y
  for (const row of rows) {
    if (row.heading) {
      doc.save().font(BOLD).fontSize(9).fillColor('#000')
        .text((sceneLabel(project, row.scene) + (row.cont ? '  (cont.)' : '')).toUpperCase(), g.x, y + 2, { width: g.w, lineBreak: false })
      doc.lineWidth(0.6).strokeColor('#000').moveTo(g.x, y + 13).lineTo(g.x + g.w, y + 13).stroke().restore()
    }
    const ty = y + row.headingH
    row.tiles.forEach((tile, i) => {
      const x = g.x + i * (row.Wc + GAP_X)
      const { board } = tile
      const ix = x + row.padX
      if (o.shotNumber) {
        doc.font(board.newShot ? BOLD : THIN).fontSize(o.textSize).fillColor('#000')
          .text(shotLabel(board), ix, ty, { width: row.iw, lineBreak: false, continued: false })
        doc.font(THIN).fontSize(o.textSize - 1).fillColor('#444')
          .text(fmtDur(boardDuration(tile.scene.data, board)), ix, ty + 0.5, { width: row.iw, align: 'right', lineBreak: false })
      }
      const iy = ty + row.topH + row.padY
      drawImage(doc, imagePath(tile.scene, board), ix, iy, row.iw, row.ih)
      queueArrow(pending, board, { x: ix, y: iy, w: row.iw, h: row.ih }, o)
      if (tile.lines.length) {
        if (row.side) drawLines(doc, tile.lines, o.textSize, ix + row.iw + row.padX + 12, iy, row.tw, row.textShown)
        else drawLines(doc, tile.lines, o.textSize, ix, iy + row.ih + row.padY + 3, row.tw, row.textShown)
      }
    })
    y += row.h + GAP_Y
  }
  flushArrows(doc, pending)
}

/* ---------- Shooting board (eine Reihe je Board) ---------- */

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
  const move = [[{ t: moveLabel(board), font: BOLD }], ...(m.body ? [[{ t: m.body, font: REGULAR, color: '#444' }]] : [])]
  const text = []
  if (dia.line) text.push(dia.name ? [{ t: dia.name + ' ', font: BOLD }, { t: dia.line, font: REGULAR }] : [{ t: dia.line, font: REGULAR }])
  if (String(board.action || '').trim()) text.push([{ t: String(board.action).trim(), font: REGULAR }])
  if (String(board.notes || '').trim()) text.push([{ t: String(board.notes).trim(), font: REGULAR, color: '#555' }])
  return [cam, sag, move, [[{ t: `${dur} s`, font: REGULAR }]], text]
}

const planShooting = (doc, project, o) => {
  const g = contentRect(o)
  const imgW = Math.min(g.w * 0.3, 220)
  const cols = shootingColumns(g, imgW)
  const size = 8
  const headH = 14
  const rows = flatBoards(project).map(({ scene, board }) => {
    const aspect = scene.data.aspectRatio || 16 / 9
    const cells = shootingCells(board, scene, project)
    const textH = Math.max(0, ...cells.map((lines, i) => linesHeight(doc, lines, size, cols.widths[i])))
    const ih = imgW / aspect
    return { scene, board, aspect, ih, cells, h: Math.max(ih, textH) + 14 }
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
    drawImage(doc, imagePath(row.scene, row.board), cols.xs[1], iy, cols.imgW, row.ih)
    queueArrow(pending, row.board, { x: cols.xs[1], y: iy, w: cols.imgW, h: row.ih }, { arrows: true, arrowMode: 'image' })
    row.cells.forEach((lines, i) => drawLines(doc, lines, size, cols.xs[i + 2], iy, cols.widths[i], row.h - 8))
  }
  flushArrows(doc, pending)
}

/* ---------- Shot list (Tabelle mit Thumbnail) ---------- */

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
  const rows = shotRows(project).map(r => {
    const aspect = r.scene.data.aspectRatio || 16 / 9
    const th = thumbW / aspect
    const textH = Math.max(0, ...r.cells.map((c, i) => c ? segsHeight(doc, [{ t: c, font: i === 0 ? BOLD : REGULAR }], size, widths[i]) : 0))
    return Object.assign(r, { th, h: Math.max(th, textH) + 8 })
  })
  const headH = 16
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
      doc.save().rect(xs[i + 1] - 1, y + 3, widths[i] + 2, row.h - 5).clip()
      doc.font(i === 0 ? BOLD : REGULAR).fontSize(size).fillColor('#000').text(c, xs[i + 1], y + 4, { width: widths[i] })
      doc.restore()
    })
  }
}

/* ---------- Zusammenbau ---------- */

const plan = (kind, doc, project, o) => {
  if (kind === 'shooting') return planShooting(doc, project, o)
  if (kind === 'shotlist') return planShotList(doc, project, o)
  const g = contentRect(o)
  const pages = planRows(project, o)
  const anyMove = flatBoards(project).some(b => b.board.cameraMove && b.board.cameraMove.type)
  for (const page of pages) measureRows(doc, page.rows, g, o, anyMove)
  return { g, pages, kindLabel: '' }
}

const measureDoc = (project, o) => {
  const doc = newDoc(o, 'measure')
  addPage(doc, o)
  return doc
}

// Layout ohne Zeichnen (Seitenzahl, Tests): { pages: [{ rows: [{ h, textH, ... }] }] }
const layout = (kind, project, opts) => {
  const o = normalize(opts)
  return plan(kind, measureDoc(project, o), project, o)
}

const pageCount = (kind, project, opts) => layout(kind, project, opts).pages.length

// pdfkit-Dokument (Stream); opts.pages = [von, bis] (0-basiert) fuer die Vorschau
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

module.exports = { KINDS, normalize, paperSize, layout, pageCount, generate, shotRows, shotListCsv, cameraData, SHOT_COLUMNS, fmtDur }
