// Kamerapfeile am Bildrand (2D-Notation fuer Boards, siehe planung/referenzen/KONVENTIONEN-PFEILE.md)
//
// Datenmodell pro Board: board.cameraMove = {
//   type: 'zoom-in' | 'zoom-out' | 'push-in' | 'pull-out' | 'track-right' | 'track-left' | 'pan' | 'tilt' | 'pan-next',
//   color: 'white' | 'red' | 'yellow',
//   target: { cx, cy, w },   // Zielrahmen relativ zum Bild (w in Bildbreiten)
//   second: { dx, dy },       // Endrahmen fuer Pan/Tilt, relativ zur Bildgroesse
//   text: '...'               // optional: eigene Beschreibung, ersetzt den Auto-Text (Board-Leiste, PDF)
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
const blockArrow = (out, x1, y1, x2, y2, w, col, k) => {
  const dx = x2 - x1, dy = y2 - y1, L = Math.hypot(dx, dy) || 1, ux = dx / L, uy = dy / L, px = -uy, py = ux
  const hl = Math.min(w * 1.7, L * 0.55), hw = w * 1.15, s = w / 2
  const bx = x2 - ux * hl, by = y2 - uy * hl
  const pts = [[x1 + px * s, y1 + py * s], [bx + px * s, by + py * s], [bx + px * hw, by + py * hw], [x2, y2],
    [bx - px * hw, by - py * hw], [bx - px * s, by - py * s], [x1 - px * s, y1 - py * s]]
  // versetzte dunkle Kopie fuer etwas Tiefe (Johnston / How-to-Referenzen)
  out.push({ t: 'poly', pts: pts.map(p => [p[0] + 3 * k, p[1] + 4 * k]), fill: col.stroke, opacity: 0.35 })
  out.push({ t: 'poly', pts, fill: col.fill, stroke: col.stroke, sw: 2.6 * k })
}

const lineArrow = (out, x1, y1, x2, y2, col, width, k) => {
  const dx = x2 - x1, dy = y2 - y1, L = Math.hypot(dx, dy) || 1, ux = dx / L, uy = dy / L, px = -uy, py = ux
  const hl = 20 * k, hw = 9 * k, bx = x2 - ux * hl, by = y2 - uy * hl
  const head = [[x2, y2], [bx + px * hw, by + py * hw], [bx - px * hw, by - py * hw]]
  // heller Rand, damit der Pfeil auf hellem Bild und dunklem Grund lesbar bleibt
  out.push({ t: 'line', x1, y1, x2: bx, y2: by, stroke: col.halo, sw: (width + 4) * k })
  out.push({ t: 'poly', pts: head, fill: col.halo, stroke: col.halo, sw: 4 * k })
  out.push({ t: 'line', x1, y1, x2: bx, y2: by, stroke: col.line, sw: width * k })
  out.push({ t: 'poly', pts: head, fill: col.line })
}

// frame: { x, y, w, h } in Zielkoordinaten
// opts.compact (PDF): alle Pfeile bleiben innerhalb des Bildes – ausserhalb liegen dort Nummern,
// Beschriftung, Nachbarzellen und der Seitenrand. Kein zweiter Rahmen fuer Pan/Tilt.
// liefert { prims, handles, secondRect }
const layout = (move, frame, opts = {}) => {
  const prims = [], handles = []
  if (!move || !move.type || move.type === 'static') return { prims, handles, secondRect: null }
  const col = COLORS[move.color] || COLORS.white
  const { x: fx, y: fy, w: W, h: H } = frame
  const k = W / 620 // Strichstaerken wie in der Spielwiese bei 620 px Bildbreite
  const mv = move.type
  const t = Object.assign({ cx: 0.6, cy: 0.42, w: 0.42 }, move.target)
  const tw = W * t.w, th = tw * H / W
  const tx = fx + W * t.cx - tw / 2, ty = fy + H * t.cy - th / 2
  const F = [[fx, fy], [fx + W, fy], [fx + W, fy + H], [fx, fy + H]]
  const T = [[tx, ty], [tx + tw, ty], [tx + tw, ty + th], [tx, ty + th]]
  const out = 70 * k // wie weit Pfeile ueber den Rahmen hinausgehen
  const kl = opts.compact ? k * 1.6 : k // Linienpfeile im PDF kraeftiger, dort sind die Boards klein
  const targetRect = () => {
    prims.push({ t: 'rect', x: tx, y: ty, w: tw, h: th, stroke: col.line, sw: 3 * k })
    handles.push({ kind: 'target', x: tx, y: ty, w: tw, h: th }, { kind: 'corner', x: tx + tw, y: ty + th })
  }

  if (mv === 'zoom-in' || mv === 'zoom-out') {
    targetRect()
    F.forEach((p, i) => {
      const q = T[i]
      if (mv === 'zoom-in') lineArrow(prims, p[0], p[1], q[0], q[1], col, 3.2, kl)
      else {
        const dx = p[0] - q[0], dy = p[1] - q[1], L = Math.hypot(dx, dy) || 1
        lineArrow(prims, q[0], q[1], p[0] + dx / L * 18 * kl, p[1] + dy / L * 18 * kl, col, 3.2, kl)
      }
    })
  }
  if (mv === 'push-in' || mv === 'pull-out') {
    targetRect()
    // vier Blockpfeile diagonal ueber die Ecken: aussen -> innen (Push) bzw. innen -> aussen (Pull)
    F.forEach((p, i) => {
      const q = T[i], dx = q[0] - p[0], dy = q[1] - p[1], L = Math.hypot(dx, dy) || 1, ux = dx / L, uy = dy / L
      if (opts.compact) {
        // im Bild: von der Ecke zum Zielrahmen (Push) bzw. zurueck (Pull)
        const a = [p[0] + ux * 4 * k, p[1] + uy * 4 * k], b = [p[0] + ux * L * 0.62, p[1] + uy * L * 0.62]
        if (mv === 'push-in') blockArrow(prims, a[0], a[1], b[0], b[1], 30 * k, col, k)
        else blockArrow(prims, b[0], b[1], a[0], a[1], 30 * k, col, k)
        return
      }
      const outer = [p[0] - ux * out, p[1] - uy * out]
      const reach = Math.min(L * 0.55, 95 * k)
      const inner = [p[0] + ux * reach, p[1] + uy * reach]
      if (mv === 'push-in') blockArrow(prims, outer[0], outer[1], inner[0], inner[1], 30 * k, col, k)
      else blockArrow(prims, inner[0], inner[1], outer[0] - ux * 10 * k, outer[1] - uy * 10 * k, 30 * k, col, k)
    })
  }
  if (mv === 'track-right' || mv === 'track-left') {
    const dir = mv === 'track-right' ? 1 : -1
    const y = fy + H * 0.5
    let xs = dir > 0 ? fx + W - 70 * k : fx + 70 * k
    let xe = dir > 0 ? fx + W + out + 40 * k : fx - out - 40 * k
    if (opts.compact) { xs = dir > 0 ? fx + W * 0.6 : fx + W * 0.4; xe = dir > 0 ? fx + W - 8 * k : fx + 8 * k }
    blockArrow(prims, xs, y, xe, y, 46 * k, col, k)
  }
  let secondRect = null
  if (TWO_FRAMES.includes(mv)) {
    const d = secondOffset(move)
    const off = 16 * k
    if (opts.compact) {
      // PDF: kein Endrahmen (wuerde in Nachbar-Boards ragen); ein Pfeil an der Kante, der knapp ueber den Rand hinausgeht
      const inset = 14 * kl
      if (mv === 'tilt') {
        const up = d.dy < 0
        lineArrow(prims, fx + W - inset, up ? fy + H * 0.85 : fy + H * 0.15, fx + W - inset, up ? fy + H * 0.06 : fy + H * 0.94, col, 4, kl)
      } else {
        const right = d.dx > 0
        lineArrow(prims, right ? fx + W * 0.15 : fx + W * 0.85, fy + inset, right ? fx + W * 0.96 : fx + W * 0.04, fy + inset, col, 4, kl)
      }
    } else {
      const sx = d.dx * W, sy = d.dy * H
      secondRect = { x: fx + sx, y: fy + sy, w: W, h: H }
      const S = [[fx + sx, fy + sy], [fx + sx + W, fy + sy], [fx + sx + W, fy + sy + H], [fx + sx, fy + sy + H]]
      if (mv === 'pan') {
        prims.push({ t: 'rect', x: S[0][0], y: S[0][1], w: W, h: H, fill: 'rgba(255,255,255,0.04)', stroke: '#9a9aa6', sw: 2 * k, dash: [10 * k, 7 * k] })
      }
      if (mv === 'tilt') {
        prims.push({ t: 'rect', x: S[0][0], y: S[0][1], w: W, h: H, fill: 'rgba(255,255,255,0.04)', stroke: '#9a9aa6', sw: 2 * k, dash: [10 * k, 7 * k] })
        // eine Kante an der hinteren, eine an der vorderen Ecke
        if (d.dy < 0) {
          lineArrow(prims, F[3][0] - off, F[3][1], S[3][0] - off, S[3][1], col, 4, kl)
          lineArrow(prims, F[1][0] + off, F[1][1], S[1][0] + off, S[1][1], col, 4, kl)
        } else {
          lineArrow(prims, F[0][0] - off, F[0][1], S[0][0] - off, S[0][1], col, 4, kl)
          lineArrow(prims, F[2][0] + off, F[2][1], S[2][0] + off, S[2][1], col, 4, kl)
        }
      } else {
        const right = sx > 0
        // wie misschatz: obere Kante Ecke -> Ecke, untere Kante Ecke -> Ecke, knapp ausserhalb des Bildes
        lineArrow(prims, right ? F[1][0] : F[0][0], F[0][1] - off, right ? S[1][0] : S[0][0], S[0][1] - off, col, 4, kl)
        lineArrow(prims, right ? F[3][0] : F[2][0], F[3][1] + off, right ? S[3][0] : S[2][0], S[3][1] + off, col, 4, kl)
      }
      if (mv !== 'pan-next') handles.push({ kind: 'second', x: S[0][0], y: S[0][1], w: W, h: H })
    }
  }
  return { prims, handles, secondRect }
}

/* ---------- Ausgabe ---------- */
const n = v => Math.round(v * 10) / 10
const toSVG = prims => prims.map(p => {
  if (p.t === 'poly') {
    return `<polygon points="${p.pts.map(q => n(q[0]) + ',' + n(q[1])).join(' ')}" fill="${p.fill}"` +
      (p.stroke ? ` stroke="${p.stroke}" stroke-width="${n(p.sw)}" stroke-linejoin="round"` : '') +
      (p.opacity != null ? ` opacity="${p.opacity}"` : '') + '/>'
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
  if (p.t === 'poly') return Math.max(m, ...p.pts.map(q => q[1]))
  if (p.t === 'line') return Math.max(m, p.y1, p.y2)
  if (p.t === 'rect') return Math.max(m, p.y + p.h)
  return m
}, -Infinity)

module.exports = { COLORS, MOVES, TWO_FRAMES, defaults, layout, toSVG, toPDF, moveText, autoText, primsBottom, secondOffset, clamp }
