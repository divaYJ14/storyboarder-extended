// Camera arrows at the image edge (2D notation for boards)
//
// Data model per board: board.cameraMove = {
//   type: 'zoom-in' | 'zoom-out' | 'push-in' | 'pull-out' | 'track-right' | 'track-left' | 'pan' | 'tilt' | 'pan-next',
//         'arc-left' | 'arc-right' (curved arrow along the floor around the subject),
//   color: 'white' | 'red' | 'yellow',
//   target: { cx, cy, w },   // target frame relative to the image (w in image widths)
//   second: { dx, dy },       // end frame for pan/tilt, relative to the image size
//   text: '...',              // optional: custom description, replaces the auto text (board panel, PDF)
//   hideTarget: true,         // optional: hide the target frame, show only the arrows
//   overhang: 'inside' | 'third' | 'half'  // optional (push/pull): part of the arrow outside the image;
//                             // missing = global default (pref cameraArrowOverhang, 'third')
// }
// 'pan-next' connects the board to the next one without a cut (timeline connection).
//
// layout() returns plain drawing primitives; toSVG() and toPDF() draw them.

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
  { group: 'Camera moves', key: 'arc-right', label: 'Arc right', text: 'ARC RIGHT – camera circles around the subject to the right.' },
  { group: 'Camera moves', key: 'arc-left', label: 'Arc left', text: 'ARC LEFT – camera circles around the subject to the left.' },
  { group: 'Camera moves', key: 'dolly-zoom-out', label: 'Dolly zoom (pull out)', text: 'DOLLY ZOOM – camera pulls out while the lens zooms in. The subject keeps its size, the background grows.' },
  { group: 'Camera moves', key: 'dolly-zoom-in', label: 'Dolly zoom (push in)', text: 'DOLLY ZOOM – camera pushes in while the lens zooms out. The subject keeps its size, the background shrinks.' },
  { group: 'Camera turns', key: 'pan', label: 'Pan', text: 'PAN – camera pans from the first to the second framing.' },
  { group: 'Camera turns', key: 'tilt', label: 'Tilt', text: 'TILT – camera tilts from the first to the second framing.' },
  { group: 'Between boards', key: 'pan-next', label: 'Pan into next', text: 'PAN INTO NEXT – continues without a cut into the next board.' }
]

const TWO_FRAMES = ['pan', 'tilt', 'pan-next']

const defaults = type => ({
  type,
  color: 'white',
  target: { cx: 0.6, cy: 0.42, w: 0.42 },
  second: type === 'tilt' ? { dx: 0, dy: -0.85 } : { dx: 0.9, dy: 0 }
})

const clamp = (v, a, b) => Math.max(a, Math.min(b, v))

// Overhang of push/pull arrows: part of the arrow length outside the image (conventions: camera arrows
// start outside the frame and reach over the edge). Zoom arrows stay inside (lens, not camera).
const OVERHANG = { inside: 0, third: 1 / 3, half: 1 / 2 }
const OVERHANG_LABELS = [['inside', 'In image'], ['third', '1/3 out'], ['half', '1/2 out']]
const DEFAULT_OVERHANG = 'third'
const overhangKey = (move, def) => (move && OVERHANG[move.overhang] != null) ? move.overhang : (OVERHANG[def] != null ? def : DEFAULT_OVERHANG)
const overhangOf = (move, def) => OVERHANG[overhangKey(move, def)]
const HAS_OVERHANG = ['push-in', 'pull-out', 'dolly-zoom-out', 'dolly-zoom-in']

// End frame offset in image sizes, restricted depending on the move
const secondOffset = move => {
  const s = move.second || {}
  if (move.type === 'tilt') return { dx: 0, dy: clamp(s.dy == null ? -0.85 : s.dy, -1, 1) || -0.85 }
  if (move.type === 'pan-next') return { dx: 1.08, dy: 0 }
  const dx = clamp(s.dx == null ? 0.9 : s.dx, -1.1, 1.1)
  return { dx: Math.abs(dx) < 0.3 ? (dx < 0 ? -0.3 : 0.3) : dx, dy: 0 }
}

/* ---------- Shapes ---------- */
// Style: wide white block arrows with a smooth black outline. Sizes apply to a board
// 360 px wide and scale with the board width. Push/pull and zoom stay fully inside the image,
// pan/track/tilt are large and grow open-ended out of the image edge.
const BASE_W = 360
const SIZES = { large: 1, medium: 0.75 }
const PUSH_IMG = { sw: 24, hw: 66, hl: 40, barb: 14, taper: 1.15, len: 92 }
const ZOOM = { sw: 6, hw: 20, hl: 16, barb: 0, taper: 1 }
const PAN = { sw: 44, hw: 104, hl: 62, barb: 16, taper: 1 }

const norm2 = (x, y) => { const l = Math.hypot(x, y) || 1; return [x / l, y / l] }

// Block arrow S -> E. o: sw shaft width, hw head width, hl head length, barb pulls the barbs back, taper (shaft narrower at the back).
// openTail: outline only around the head and shaft sides, open at the back (the arrow grows out of the image edge).
// clip: { x, y, w, h } = the outline is drawn only inside this rectangle (overhang: no outline outside the image)
// ex (optional): { headIn: rect, avoid: rect }
//   headIn: tip and both barb ends must lie inside this rectangle - the arrow is moved (not rotated) until they do
//   avoid: the arrow is not drawn at all if it touches this rectangle (target frame)
// With a clip rectangle the outline of the front third (and the tip) is always drawn, even outside the clip.
// Returns false if the arrow was left out.
const inRect = (p, r, m = 0) => { m -= 1e-6; return p[0] >= r.x + m && p[0] <= r.x + r.w - m && p[1] >= r.y + m && p[1] <= r.y + r.h - m }
const segCross = (a, b, c, d) => {
  const o = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])
  return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0
}
const inPoly = (p, poly) => {
  let c = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j]
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c
  }
  return c
}
const polyHitsRect = (pts, r) => {
  const rc = [[r.x, r.y], [r.x + r.w, r.y], [r.x + r.w, r.y + r.h], [r.x, r.y + r.h]]
  if (pts.some(q => inRect(q, r))) return true
  if (rc.some(c => inPoly(c, pts))) return true
  for (let i = 0; i < pts.length; i++) for (let j = 0; j < 4; j++) if (segCross(pts[i], pts[(i + 1) % pts.length], rc[j], rc[(j + 1) % 4])) return true
  return false
}

const blockArrow = (out, S, E, o, col, sw, openTail, bounds, clip, ex) => {
  const [dx, dy] = norm2(E[0] - S[0], E[1] - S[1]), nx = -dy, ny = dx
  const L = Math.hypot(E[0] - S[0], E[1] - S[1])
  // short arrows: the head shrinks too, so the tip never falls behind the shaft
  const fit = Math.min(1, (L * 0.9) / ((o.hl + (o.barb || 0)) || 1))
  const hl = o.hl * fit, barb = (o.barb || 0) * fit
  const neck = [E[0] - dx * hl, E[1] - dy * hl], back = [neck[0] - dx * barb, neck[1] - dy * barb]
  const st = o.sw * (o.taper || 1) / 2, sh = o.sw / 2, hw = o.hw / 2
  const pts = [
    [S[0] + nx * st, S[1] + ny * st], [neck[0] + nx * sh, neck[1] + ny * sh], [back[0] + nx * hw, back[1] + ny * hw], E,
    [back[0] - nx * hw, back[1] - ny * hw], [neck[0] - nx * sh, neck[1] - ny * sh], [S[0] - nx * st, S[1] - ny * st]
  ]
  if (bounds) {
    // keep fully inside the image: shift the whole arrow by the overhang
    const xs = pts.map(q => q[0]), ys = pts.map(q => q[1])
    const bm = sw / 2 // the outline stays inside too
    const mx = Math.max(0, bounds.x + bm - Math.min(...xs)) - Math.max(0, Math.max(...xs) - (bounds.x + bounds.w - bm))
    const my = Math.max(0, bounds.y + bm - Math.min(...ys)) - Math.max(0, Math.max(...ys) - (bounds.y + bounds.h - bm))
    pts.forEach(q => { q[0] += mx; q[1] += my })
  }
  if (ex && ex.headIn) {
    // the whole head (tip + both barb ends) stays inside the image: move the arrow by the minimum needed
    // (the tail may still reach out - overhang)
    const r = ex.headIn, m = sw / 2, hp = [pts[2], pts[3], pts[4]]
    const hx = hp.map(q => q[0]), hy = hp.map(q => q[1])
    const mx = Math.max(0, r.x + m - Math.min(...hx)) - Math.max(0, Math.max(...hx) - (r.x + r.w - m))
    const my = Math.max(0, r.y + m - Math.min(...hy)) - Math.max(0, Math.max(...hy) - (r.y + r.h - m))
    pts.forEach(q => { q[0] += mx; q[1] += my })
  }
  if (ex && ex.avoid && polyHitsRect(pts, ex.avoid)) return false
  const poly = { t: 'poly', pts, fill: col.fill, stroke: openTail ? null : col.stroke, sw }
  if (clip && !openTail) {
    poly.clip = { x: clip.x, y: clip.y, w: clip.w, h: clip.h }
    // front third + tip always get their outline: quad over the front third of the arrow
    const T0 = [(pts[0][0] + pts[6][0]) / 2, (pts[0][1] + pts[6][1]) / 2], Lc = Math.hypot(pts[3][0] - T0[0], pts[3][1] - T0[1]) || 1
    const [ax, ay] = norm2(pts[3][0] - T0[0], pts[3][1] - T0[1]), px = -ay, py = ax, big = o.hw, ext = sw * 2
    const A = [T0[0] + ax * Lc * 2 / 3, T0[1] + ay * Lc * 2 / 3], B = [pts[3][0] + ax * ext, pts[3][1] + ay * ext]
    poly.clip.front = [[A[0] + px * big, A[1] + py * big], [B[0] + px * big, B[1] + py * big], [B[0] - px * big, B[1] - py * big], [A[0] - px * big, A[1] - py * big]]
  }
  out.push(poly)
  if (openTail) out.push({ t: 'polyline', pts, stroke: col.stroke, sw })
  return true
}

// Curved block arrow for an arc (orbit): the front half of a flat ellipse in the lower image half, like a
// circle on the floor around the subject seen in perspective. Even shaft width, straight cut at the tail,
// head along the tangent; tip on the right (arc right) or left (arc left).
// move.orbit.cx (optional, 0..1): horizontal centre = subject in the image.
const ARC = { sw: 18, hw: 46, hl: 30 }
const arcArrow = (out, frame, right, o, col, sw, orbit) => {
  const { x, y, w, h } = frame
  const ocx = orbit && orbit.cx != null ? clamp(orbit.cx, 0.35, 0.65) : 0.5
  const rx = w * 0.34, ry = h * 0.085
  const cx = x + w * ocx, cy = y + h * 0.78
  const D2R = Math.PI / 180
  // sweep along the front (lower) half: from slightly behind on one side to slightly behind on the other
  const aTail = right ? 192 * D2R : -12 * D2R, aTip = right ? -12 * D2R : 192 * D2R
  const P = a => [cx + rx * Math.cos(a), cy + ry * Math.sin(a)]
  const T = a => norm2(-rx * Math.sin(a), ry * Math.cos(a)) // tangent for increasing angle
  const dirSign = aTip > aTail ? 1 : -1
  // neck: walk back from the tip by the head length (arc length)
  const N = 90, step = (aTip - aTail) / N
  let aNeck = aTip, acc = 0
  for (let i = N; i > 0; i--) {
    const a = aTail + step * i, b = aTail + step * (i - 1)
    const p = P(a), q = P(b)
    acc += Math.hypot(p[0] - q[0], p[1] - q[1])
    aNeck = b
    if (acc >= o.hl) break
  }
  const L = [], R = []
  const M = Math.max(8, Math.round(N * (aNeck - aTail) / (aTip - aTail)))
  for (let i = 0; i <= M; i++) {
    const a = aTail + (aNeck - aTail) * i / M
    const p = P(a), [tx, ty] = T(a), nx = -ty * dirSign, ny = tx * dirSign
    L.push([p[0] + nx * o.sw / 2, p[1] + ny * o.sw / 2]); R.push([p[0] - nx * o.sw / 2, p[1] - ny * o.sw / 2])
  }
  const neck = P(aNeck), [tx, ty] = T(aNeck), dx = tx * dirSign, dy = ty * dirSign, nx = -dy, ny = dx
  const tip = [neck[0] + dx * o.hl, neck[1] + dy * o.hl]
  const poly = [...L, [neck[0] + nx * o.hw / 2, neck[1] + ny * o.hw / 2], tip, [neck[0] - nx * o.hw / 2, neck[1] - ny * o.hw / 2], ...R.reverse()]
  out.push({ t: 'poly', pts: poly, fill: col.fill, stroke: col.stroke, sw })
}

// Combos: corners (0 top left, 1 top right, 2 bottom right, 3 bottom left) whose push/pull arrow would
// sit on top of a pan/track/tilt arrow coming in from the same edge. Those corner arrows are left out.
// A horizontal arrow (middle height) takes both corners of its edge; a tilt arrow shifted to the right
// (pan + tilt) takes the right corner of its edge. A centred tilt arrow is far enough from the corners.
const busyCorners = move => {
  if (!move || !Array.isArray(move.extra)) return []
  const all = [move, ...move.extra].filter(m => m && m.type)
  const types = all.map(m => m.type)
  if (!types.some(t => t === 'push-in' || t === 'pull-out')) return []
  const busy = new Set()
  for (const m of all) {
    let side = null
    if (m.type === 'track-right') side = 'left'
    if (m.type === 'track-left') side = 'right'
    if (m.type === 'pan') side = secondOffset(m).dx > 0 ? 'left' : 'right'
    if (side === 'left') { busy.add(0); busy.add(3) }
    if (side === 'right') { busy.add(1); busy.add(2) }
    if (m.type === 'tilt' && types.includes('pan')) busy.add(secondOffset(m).dy < 0 ? 2 : 1)
  }
  return [...busy]
}

// frame: { x, y, w, h } in target coordinates
// opts.compact (PDF): no end frame for pan/tilt (would reach into neighboring cells); all arrows are inside the image anyway.
// opts.size: 'large' (default) | 'medium' (0.75x). move.hideTarget hides the target frame (handles remain).
// opts.overhang: 0..0.5 part of the push/pull arrow length outside the image (default 0 = fully inside).
// returns { prims, handles, secondRect }
const layout = (move, frame, opts = {}) => {
  const prims = [], handles = []
  if (!move || !move.type || move.type === 'static') return { prims, handles, secondRect: null }
  const col = COLORS[move.color] || COLORS.white
  const { x: fx, y: fy, w: W, h: H } = frame
  const ko = W / 620 // target frame and end frame as before
  const k = W / BASE_W // arrow dimensions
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
  // Dolly zoom: the camera arrows (wide, corners) as for push/pull, plus the lens arrows (thin, edge
  // centres) the other way: pull out + zoom in = wide outward, thin inward to the background end frame.
  const dz = mv === 'dolly-zoom-out' || mv === 'dolly-zoom-in'
  if (dz) {
    const E = [[fx + W / 2, fy], [fx + W, fy + H / 2], [fx + W / 2, fy + H], [fx, fy + H / 2]]
    const TE = [[tx + tw / 2, ty], [tx + tw, ty + th / 2], [tx + tw / 2, ty + th], [tx, ty + th / 2]]
    E.forEach((p, i) => {
      const q = TE[i], a = lerp(p, q, 0.05), b = lerp(p, q, 0.9)
      if (mv === 'dolly-zoom-out') blockArrow(prims, a, b, sc(ZOOM), col, strokeW, false, frame)
      else blockArrow(prims, b, a, sc(ZOOM), col, strokeW, false, frame)
    })
  }
  if (mv === 'push-in' || mv === 'pull-out' || dz) {
    targetRect()
    // four wide arrows in the image corners: from the corner to the target frame (push) or back out of the corner (pull).
    // With overhang the arrow sits on the diagonal through the corner, ov of its length outside the image.
    const ov = clamp(opts.overhang || 0, 0, 0.5)
    // The whole head always stays inside the image (pull-out: the arrow is moved inwards). An arrow that
    // would touch the visible target frame (target close to an edge or corner) is left out.
    const am = strokeW * 0.75
    const avoid = move.hideTarget ? null : { x: tx - am, y: ty - am, w: tw + 2 * am, h: th + 2 * am }
    const ex = { headIn: frame, avoid }
    const minLen = 45 * k * sz
    const skip = opts.isExtra ? (opts.busyCorners || []) : busyCorners(move)
    F.forEach((p, i) => {
      if (skip.includes(i)) return
      const q = T[i], L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1
      const [ux, uy] = norm2(q[0] - p[0], q[1] - p[1])
      // try the full length first, then shorter; no arrow at all if even the shortest touches the target frame
      for (let len = Math.min(PUSH_IMG.len * k * sz, L * 0.96 / (1 - ov)); len >= minLen; len *= 0.9) {
        const out = [p[0] - ux * len * ov, p[1] - uy * len * ov] // outer end on the diagonal
        const tmp = []
        let ok
        if (mv === 'push-in' || mv === 'dolly-zoom-in') {
          const a = ov ? out : lerp(p, q, 0.02)
          ok = blockArrow(tmp, a, [a[0] + ux * len, a[1] + uy * len], sc(PUSH_IMG), col, strokeW, false, ov ? null : frame, ov ? frame : null, ex)
        } else {
          const b = ov ? out : lerp(q, p, 0.98)
          ok = blockArrow(tmp, [b[0] + ux * len, b[1] + uy * len], b, sc(PUSH_IMG), col, strokeW, false, ov ? null : frame, ov ? frame : null, ex)
        }
        if (ok) { prims.push(...tmp); break }
      }
    })
  }

  if (mv === 'arc-left' || mv === 'arc-right') arcArrow(prims, frame, mv === 'arc-right', sc(ARC), col, strokeW, move.orbit)

  // Pan/track/tilt: large arrow, grows open-ended out of the image edge (starts just outside, tip at 46 % or 54 %)
  let secondRect = null
  const d = TWO_FRAMES.includes(mv) ? secondOffset(move) : null
  let dir = null // 'right' | 'left' | 'up' | 'down'
  if (mv === 'track-right') dir = 'right'
  if (mv === 'track-left') dir = 'left'
  if (mv === 'pan' || mv === 'pan-next') dir = d.dx > 0 ? 'right' : 'left'
  if (mv === 'tilt') dir = d.dy < 0 ? 'up' : 'down'
  if (dir) {
    const pan = sc(PAN), e = 2 * k // the start sticks out slightly over the edge and interrupts the frame line
    // combo pan + tilt: the tilt arrow moves to the right so it does not cross the pan arrow
    const panToo = mv === 'tilt' && Array.isArray(move.extra) && move.extra.some(x => x && x.type === 'pan')
    // combo with push/pull: the pan arrow sits between the corner arrows (middle height) and stays shorter
    const pushToo = opts.withPush || (Array.isArray(move.extra) && move.extra.some(x => x && (x.type === 'push-in' || x.type === 'pull-out')))
    const y = fy + H * (pushToo ? 0.5 : 0.62), x = fx + W * (opts.withPan || panToo ? 0.8 : 0.5)
    const reach = pushToo ? 0.3 : 0.46
    if (dir === 'right') blockArrow(prims, [fx - e, y], [fx + W * reach, y], pan, col, strokeW, true)
    if (dir === 'left') blockArrow(prims, [fx + W + e, y], [fx + W * (1 - reach), y], pan, col, strokeW, true)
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
  // combos (move.extra, from the keyframes): further arrows of the same move, same colour, no frames/handles
  if (Array.isArray(move.extra) && !opts.isExtra) {
    const withPan = mv === 'pan' || move.extra.some(e => e && e.type === 'pan')
    const withPush = mv === 'push-in' || mv === 'pull-out' || move.extra.some(e => e && (e.type === 'push-in' || e.type === 'pull-out'))
    for (const ex of move.extra) {
      if (!ex || !ex.type || ex.type === move.type) continue
      const sub = layout({ ...ex, color: move.color, hideTarget: true, target: ex.target || move.target }, frame, { ...opts, compact: true, isExtra: true, withPan, withPush, busyCorners: busyCorners(move) })
      prims.push(...sub.prims)
    }
  }
  return { prims, handles, secondRect }
}

/* ---------- Output ---------- */
const n = v => Math.round(v * 10) / 10
const ptsAttr = pts => pts.map(q => n(q[0]) + ',' + n(q[1])).join(' ')
let clipSeq = 0
const toSVG = prims => prims.map(p => {
  if (p.t === 'poly' && p.stroke && p.clip) {
    // outline only inside the clip rectangle (the image): fill everywhere, outline in a nested, clipping <svg>
    const c = p.clip, pts = ptsAttr(p.pts)
    const line = `<polygon points="${pts}" fill="none" stroke="${p.stroke}" stroke-width="${n(p.sw)}" stroke-linejoin="round"`
    let front = ''
    if (c.front) {
      // front third and tip: outline also outside the image
      const id = 'cm-front-' + (++clipSeq)
      front = `<clipPath id="${id}"><polygon points="${ptsAttr(c.front)}"/></clipPath>` + line + ` clip-path="url(#${id})"/>`
    }
    return `<polygon points="${pts}" fill="${p.fill}" stroke="none"/>` +
      `<svg x="${n(c.x)}" y="${n(c.y)}" width="${n(c.w)}" height="${n(c.h)}" viewBox="${n(c.x)} ${n(c.y)} ${n(c.w)} ${n(c.h)}" overflow="hidden">` +
      line + `/></svg>` + front
  }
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

// pdfkit: the same primitives as vectors
const toPDF = (doc, prims) => {
  doc.save()
  for (const p of prims) {
    if (p.t === 'poly') {
      doc.polygon(...p.pts)
      doc.fillOpacity(p.opacity != null ? p.opacity : 1)
      if (p.stroke && p.clip) {
        // outline only inside the image (overhang): fill everywhere, then the outline clipped to the frame
        doc.fill(p.fill)
        doc.save()
        doc.rect(p.clip.x, p.clip.y, p.clip.w, p.clip.h).clip()
        doc.polygon(...p.pts).lineWidth(p.sw).lineJoin('round').stroke(p.stroke)
        doc.restore()
        if (p.clip.front) {
          doc.save()
          doc.polygon(...p.clip.front).clip()
          doc.polygon(...p.pts).lineWidth(p.sw).lineJoin('round').stroke(p.stroke)
          doc.restore()
        }
      } else if (p.stroke) doc.lineWidth(p.sw).lineJoin('round').fillAndStroke(p.fill, p.stroke)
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

// Auto text from the move (suggestion)
const autoText = move => {
  if (!move || !move.type) return ''
  const m = MOVES.find(m => m.key === move.type)
  return m ? m.text : ''
}

// Custom text wins, otherwise auto text
const moveText = move => {
  if (!move || !move.type) return ''
  return (move.text && move.text.trim()) ? move.text.trim() : autoText(move)
}

// Bottom edge of all primitives (for the caption below the board)
const primsBottom = prims => prims.reduce((m, p) => {
  if (p.t === 'poly' || p.t === 'polyline') return Math.max(m, ...p.pts.map(q => q[1]))
  if (p.t === 'line') return Math.max(m, p.y1, p.y2)
  if (p.t === 'rect') return Math.max(m, p.y + p.h)
  return m
}, -Infinity)

// How far the primitives reach beyond the frame (for the margin around the board), in target units
const primsOverflow = (prims, frame) => {
  let m = 0
  for (const p of prims) {
    if (p.t !== 'poly' && p.t !== 'polyline') continue
    for (const [x, y] of p.pts) m = Math.max(m, frame.x - x, x - (frame.x + frame.w), frame.y - y, y - (frame.y + frame.h))
  }
  return m
}

module.exports = { OVERHANG, OVERHANG_LABELS, DEFAULT_OVERHANG, HAS_OVERHANG, overhangKey, overhangOf, primsOverflow, COLORS, MOVES, TWO_FRAMES, SIZES, defaults, layout, toSVG, toPDF, moveText, autoText, primsBottom, secondOffset, clamp }
