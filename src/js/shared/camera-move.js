// Kamerapfeile am Bildrand (2D-Notation fuer Boards, siehe planung/referenzen/KONVENTIONEN-PFEILE.md)
//
// Datenmodell pro Board: board.cameraMove = {
//   type: 'zoom-in' | 'zoom-out' | 'push-in' | 'pull-out' | 'track-right' | 'track-left' | 'pan' | 'tilt' | 'pan-next',
//   color: 'white' | 'red' | 'yellow',
//   target: { cx, cy, w },   // Zielrahmen relativ zum Bild (w in Bildbreiten)
//   second: { dx, dy },       // Endrahmen fuer Pan/Tilt, relativ zur Bildgroesse
//   text: '...',              // optional: eigene Beschreibung, ersetzt den Auto-Text (Board-Leiste, PDF)
//   hideTarget: true          // optional: Zielrahmen ausblenden, nur Pfeile zeigen
// }
// 'pan-next' verbindet das Board ohne Schnitt mit dem naechsten (Timeline-Verbindung).
//
// layout() liefert reine Zeichen-Primitive; toSVG() und toPDF() zeichnen sie.

const COLORS = {
  white: { fill: '#ffffff', stroke: '#151515', line: '#151515', halo: '#ffffff' },
  red: { fill: '#e1392b', stroke: '#5a0f0a', line: '#d9382b', halo: '#ffffff' },
  yellow: { fill: '#f2c230', stroke: '#4a3500', line: '#c99a00', halo: '#1a1a1a' }
}

const MOVES = [
  { group: 'Lens', key: 'zoom-in', label: 'Zoom in', text: 'ZOOM IN – onto the marked area (lens, camera stays put).' },
  { group: 'Lens', key: 'zoom-out', label: 'Zoom out', text: 'ZOOM OUT – from the marked area to the full frame.' },
  { group: 'Camera moves', key: 'push-in', label: 'Push in', text: 'PUSH IN – camera dollies towards the marked area.' },
  { group: 'Camera moves', key: 'pull-out', label: 'Pull out', text: 'PULL OUT – camera dollies back from the marked area.' },
  { group: 'Camera moves', key: 'track-right', label: 'Track right', text: 'TRACK RIGHT – camera moves sideways to the right.' },
  { group: 'Camera moves', key: 'track-left', label: 'Track left', text: 'TRACK LEFT – camera moves sideways to the left.' },
  { group: 'Camera turns', key: 'pan', label: 'Pan', text: 'PAN – camera pans from the first to the second framing.' },
  { group: 'Camera turns', key: 'tilt', label: 'Tilt', text: 'TILT – camera tilts from the first to the second framing.' },
  { group: 'Between boards', key: 'pan-next', label: 'Pan to next board', text: 'PAN – continues without a cut into the next board.' }
]

const TWO_FRAMES = ['pan', 'tilt', 'pan-next']

const defaults = type => ({
  type,
  color: 'white',
  target: { cx: 0.6, cy: 0.42, w: 0.42 },
  second: type === 'tilt' ? { dx: 0, dy: -0.85 } : { dx: 0.9, dy: 0 }
})

const clamp = (v, a, b) => Math.max(a, Math.min(b, v))

// Endrahmen-Versatz in Bildgroessen, je nach Bewegung eingeschraenkt
const secondOffset = move => {
  const s = move.second || {}
  if (move.type === 'tilt') return { dx: 0, dy: clamp(s.dy == null ? -0.85 : s.dy, -1, 1) || -0.85 }
  if (move.type === 'pan-next') return { dx: 1.08, dy: 0 }
  const dx = clamp(s.dx == null ? 0.9 : s.dx, -1.1, 1.1)
  return { dx: Math.abs(dx) < 0.3 ? (dx < 0 ? -0.3 : 0.3) : dx, dy: 0 }
}

/* ---------- Formen ---------- */
// Stil (Feedback B1, 2026-11-04): breite weisse Blockpfeile mit glatter schwarzer Kontur. Masse gelten fuer ein Board
// von 360 px Breite und skalieren mit der Boardbreite. Push/Pull und Zoom wie Variante B (alles im Bild),
// Pan/Track/Tilt wie Variante A (gross, waechst offen aus der Bildkante).
const BASE_W = 360
const SIZES = { large: 1, medium: 0.75 }
const PUSH_IMG = { sw: 24, hw: 66, hl: 40, barb: 14, taper: 1.15, len: 92 }
const ZOOM = { sw: 6, hw: 20, hl: 16, barb: 0, taper: 1 }
const PAN = { sw: 44, hw: 104, hl: 62, barb: 16, taper: 1 }

const norm2 = (x, y) => { const l = Math.hypot(x, y) || 1; return [x / l, y / l] }

// Blockpfeil S -> E. o: sw Schaftbreite, hw Kopfbreite, hl Kopflaenge, barb Widerhaken zurueck, taper (Schaft hinten schmaler).
// openTail: Kontur nur um Kopf und Schaftseiten, hinten offen (der Pfeil waechst aus der Bildkante).
const blockArrow = (out, S, E, o, col, sw, openTail, bounds) => {
  const [dx, dy] = norm2(E[0] - S[0], E[1] - S[1]), nx = -dy, ny = dx
  const L = Math.hypot(E[0] - S[0], E[1] - S[1])
  // kurze Pfeile: Kopf schrumpft mit, damit die Spitze nie hinter den Schaft faellt
  const fit = Math.min(1, (L * 0.9) / ((o.hl + (o.barb || 0)) || 1))
  const hl = o.hl * fit, barb = (o.barb || 0) * fit
  const neck = [E[0] - dx * hl, E[1] - dy * hl], back = [neck[0] - dx * barb, neck[1] - dy * barb]
  const st = o.sw * (o.taper || 1) / 2, sh = o.sw / 2, hw = o.hw / 2
  const pts = [
    [S[0] + nx * st, S[1] + ny * st], [neck[0] + nx * sh, neck[1] + ny * sh], [back[0] + nx * hw, back[1] + ny * hw], E,
    [back[0] - nx * hw, back[1] - ny * hw], [neck[0] - nx * sh, neck[1] - ny * sh], [S[0] - nx * st, S[1] - ny * st]
  ]
  if (bounds) {
    // ganz im Bild halten: ganzen Pfeil um den Ueberstand verschieben
    const xs = pts.map(q => q[0]), ys = pts.map(q => q[1])
    const mx = Math.max(0, bounds.x - Math.min(...xs)) - Math.max(0, Math.max(...xs) - (bounds.x + bounds.w))
    const my = Math.max(0, bounds.y - Math.min(...ys)) - Math.max(0, Math.max(...ys) - (bounds.y + bounds.h))
    pts.forEach(q => { q[0] += mx; q[1] += my })
  }
  out.push({ t: 'poly', pts, fill: col.fill, stroke: openTail ? null : col.stroke, sw })
  if (openTail) out.push({ t: 'polyline', pts, stroke: col.stroke, sw })
}

// frame: { x, y, w, h } in Zielkoordinaten
// opts.compact (PDF): kein Endrahmen fuer Pan/Tilt (wuerde in Nachbarzellen ragen); alle Pfeile liegen ohnehin im Bild.
// opts.size: 'large' (Standard) | 'medium' (0,75-fach). move.hideTarget blendet den Zielrahmen aus (Griffe bleiben).
// liefert { prims, handles, secondRect }
const layout = (move, frame, opts = {}) => {
  const prims = [], handles = []
  if (!move || !move.type || move.type === 'static') return { prims, handles, secondRect: null }
  const col = COLORS[move.color] || COLORS.white
  const { x: fx, y: fy, w: W, h: H } = frame
  const ko = W / 620 // Zielrahmen und Endrahmen wie bisher
  const k = W / BASE_W // Pfeilmasse
  const sz = SIZES[opts.size] || 1
  const sc = o => ({ ...o, sw: o.sw * k * sz, hw: o.hw * k * sz, hl: o.hl * k * sz, barb: (o.barb || 0) * k * sz })
  const strokeW = Math.max(1.2, 2.6 * k * (0.5 + 0.5 * sz))
  const mv = move.type
  const t = Object.assign({ cx: 0.6, cy: 0.42, w: 0.42 }, move.target)
  const tw = W * t.w, th = tw * H / W
  const tx = fx + W * t.cx - tw / 2, ty = fy + H * t.cy - th / 2
  const F = [[fx, fy], [fx + W, fy], [fx + W, fy + H], [fx, fy + H]]
  const T = [[tx, ty], [tx + tw, ty], [tx + tw, ty + th], [tx, ty + th]]
  const lerp = (a, b, u) => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u]
  const targetRect = () => {
    if (!move.hideTarget) {
      prims.push({ t: 'rect', x: tx, y: ty, w: tw, h: th, stroke: col.halo, sw: 5 * ko })
      prims.push({ t: 'rect', x: tx, y: ty, w: tw, h: th, stroke: col.line, sw: 2.2 * ko })
    }
    handles.push({ kind: 'target', x: tx, y: ty, w: tw, h: th }, { kind: 'corner', x: tx + tw, y: ty + th })
  }

  if (mv === 'zoom-in' || mv === 'zoom-out') {
    targetRect()
    F.forEach((p, i) => {
      const q = T[i], a = lerp(p, q, 0.05), b = lerp(p, q, 0.93)
      if (mv === 'zoom-in') blockArrow(prims, a, b, sc(ZOOM), col, strokeW, false, frame)
      else blockArrow(prims, b, a, sc(ZOOM), col, strokeW, false, frame)
    })
  }
  if (mv === 'push-in' || mv === 'pull-out') {
    targetRect()
    // vier breite Pfeile in den Bildecken: von der Ecke zum Zielrahmen (Push) bzw. zurueck zur Ecke (Pull)
    F.forEach((p, i) => {
      const q = T[i], L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1
      const [ux, uy] = norm2(q[0] - p[0], q[1] - p[1])
      const len = Math.min(PUSH_IMG.len * k * sz, L * 0.96)
      if (mv === 'push-in') {
        const a = lerp(p, q, 0.02)
        blockArrow(prims, a, [a[0] + ux * len, a[1] + uy * len], sc(PUSH_IMG), col, strokeW, false, frame)
      } else {
        const b = lerp(q, p, 0.98)
        blockArrow(prims, [b[0] + ux * len, b[1] + uy * len], b, sc(PUSH_IMG), col, strokeW, false, frame)
      }
    })
  }

  // Pan/Track/Tilt: grosser Pfeil, waechst offen aus der Bildkante (Start knapp ausserhalb, Spitze bei 46 % bzw. 54 %)
  let secondRect = null
  const d = TWO_FRAMES.includes(mv) ? secondOffset(move) : null
  let dir = null // 'right' | 'left' | 'up' | 'down'
  if (mv === 'track-right') dir = 'right'
  if (mv === 'track-left') dir = 'left'
  if (mv === 'pan' || mv === 'pan-next') dir = d.dx > 0 ? 'right' : 'left'
  if (mv === 'tilt') dir = d.dy < 0 ? 'up' : 'down'
  if (dir) {
    const pan = sc(PAN), e = 2 * k // Start ragt kurz ueber die Kante und unterbricht die Rahmenlinie
    const y = fy + H * 0.62, x = fx + W * 0.5
    if (dir === 'right') blockArrow(prims, [fx - e, y], [fx + W * 0.46, y], pan, col, strokeW, true)
    if (dir === 'left') blockArrow(prims, [fx + W + e, y], [fx + W * 0.54, y], pan, col, strokeW, true)
    if (dir === 'up') blockArrow(prims, [x, fy + H + e], [x, fy + H * 0.5], pan, col, strokeW, true)
    if (dir === 'down') blockArrow(prims, [x, fy - e], [x, fy + H * 0.5], pan, col, strokeW, true)
  }
  if (d && !opts.compact) {
    const sx = d.dx * W, sy = d.dy * H
    secondRect = { x: fx + sx, y: fy + sy, w: W, h: H }
    if (mv === 'pan' || mv === 'tilt') {
      prims.push({ t: 'rect', x: fx + sx, y: fy + sy, w: W, h: H, fill: 'rgba(255,255,255,0.04)', stroke: '#9a9aa6', sw: 2 * ko, dash: [10 * ko, 7 * ko] })
    }
    if (mv !== 'pan-next') handles.push({ kind: 'second', x: fx + sx, y: fy + sy, w: W, h: H })
  }
  return { prims, handles, secondRect }
}

/* ---------- Ausgabe ---------- */
const n = v => Math.round(v * 10) / 10
const ptsAttr = pts => pts.map(q => n(q[0]) + ',' + n(q[1])).join(' ')
const toSVG = prims => prims.map(p => {
  if (p.t === 'poly') {
    return `<polygon points="${ptsAttr(p.pts)}" fill="${p.fill}"` +
      (p.stroke ? ` stroke="${p.stroke}" stroke-width="${n(p.sw)}" stroke-linejoin="round"` : ' stroke="none"') +
      (p.opacity != null ? ` opacity="${p.opacity}"` : '') + '/>'
  }
  if (p.t === 'polyline') {
    return `<polyline points="${ptsAttr(p.pts)}" fill="none" stroke="${p.stroke}" stroke-width="${n(p.sw)}" stroke-linejoin="round" stroke-linecap="round"/>`
  }
  if (p.t === 'line') {
    return `<line x1="${n(p.x1)}" y1="${n(p.y1)}" x2="${n(p.x2)}" y2="${n(p.y2)}" stroke="${p.stroke}" stroke-width="${n(p.sw)}" stroke-linecap="round"/>`
  }
  if (p.t === 'rect') {
    return `<rect x="${n(p.x)}" y="${n(p.y)}" width="${n(p.w)}" height="${n(p.h)}" fill="${p.fill || 'none'}" stroke="${p.stroke}" stroke-width="${n(p.sw)}"` +
      (p.dash ? ` stroke-dasharray="${p.dash.map(n).join(' ')}"` : '') + '/>'
  }
  return ''
}).join('')

// pdfkit: gleiche Primitive als Vektoren
const toPDF = (doc, prims) => {
  doc.save()
  for (const p of prims) {
    if (p.t === 'poly') {
      doc.polygon(...p.pts)
      doc.fillOpacity(p.opacity != null ? p.opacity : 1)
      if (p.stroke) doc.lineWidth(p.sw).lineJoin('round').fillAndStroke(p.fill, p.stroke)
      else doc.fill(p.fill)
      doc.fillOpacity(1)
    } else if (p.t === 'polyline') {
      doc.moveTo(p.pts[0][0], p.pts[0][1])
      for (const q of p.pts.slice(1)) doc.lineTo(q[0], q[1])
      doc.lineWidth(p.sw).lineJoin('round').lineCap('round').stroke(p.stroke)
    } else if (p.t === 'line') {
      doc.moveTo(p.x1, p.y1).lineTo(p.x2, p.y2).lineWidth(p.sw).lineCap('round').stroke(p.stroke)
    } else if (p.t === 'rect') {
      doc.rect(p.x, p.y, p.w, p.h).lineWidth(p.sw)
      if (p.dash) doc.dash(p.dash[0], { space: p.dash[1] })
      doc.stroke(p.stroke)
      doc.undash()
    }
  }
  doc.restore()
}

// Auto-Text aus der Bewegung (Vorschlag)
const autoText = move => {
  if (!move || !move.type) return ''
  const m = MOVES.find(m => m.key === move.type)
  return m ? m.text : ''
}

// Eigener Text gewinnt, sonst Auto-Text
const moveText = move => {
  if (!move || !move.type) return ''
  return (move.text && move.text.trim()) ? move.text.trim() : autoText(move)
}

// Unterkante aller Primitive (fuer die Beschriftung unter dem Board)
const primsBottom = prims => prims.reduce((m, p) => {
  if (p.t === 'poly' || p.t === 'polyline') return Math.max(m, ...p.pts.map(q => q[1]))
  if (p.t === 'line') return Math.max(m, p.y1, p.y2)
  if (p.t === 'rect') return Math.max(m, p.y + p.h)
  return m
}, -Infinity)

module.exports = { COLORS, MOVES, TWO_FRAMES, SIZES, defaults, layout, toSVG, toPDF, moveText, autoText, primsBottom, secondOffset, clamp }
