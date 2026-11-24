// Transitions between boards (notation first, like in a screenplay).
//
// Data model, on the OUTGOING board: board.transitionOut = { type, duration (ms), dir? }
// Only the first board may also carry board.transitionIn = { type: 'fadeIn', duration }.
// Missing field = hard cut, so old projects stay unchanged.
//
// The duration is centered on the cut; board durations stay the same, each board "lends" half.
// It is clamped so that each half fits into the neighbouring board.
// Boards connected by a camera chain without a cut (cameraMove.type 'pan-next') have no transition.

const TYPES = [
  { key: 'cut',       label: 'Cut',            notation: '',               csv: '',               ms: 0,    playable: false },
  { key: 'dissolve',  label: 'Dissolve',       notation: 'DISSOLVE TO:',   csv: 'Dissolve',       ms: 500,  playable: true },
  { key: 'fadeBlack', label: 'Fade to black',  notation: 'FADE TO BLACK',  csv: 'Fade to black',  ms: 1000, playable: true },
  { key: 'fadeWhite', label: 'Fade to white',  notation: 'FADE TO WHITE',  csv: 'Fade to white',  ms: 1000, playable: true },
  { key: 'wipe',      label: 'Wipe',           notation: 'WIPE TO:',       csv: 'Wipe',           ms: 500,  playable: true },
  { key: 'smash',     label: 'Smash cut',      notation: 'SMASH CUT TO:',  csv: 'Smash cut',      ms: 0,    playable: false, notationOnly: true },
  { key: 'match',     label: 'Match cut',      notation: 'MATCH CUT TO:',  csv: 'Match cut',      ms: 0,    playable: false, notationOnly: true },
  // only at the ends of the scene
  { key: 'fadeIn',    label: 'Fade in',        notation: 'FADE IN:',       csv: 'Fade in',        ms: 1000, playable: true },
  { key: 'fadeOut',   label: 'Fade out',       notation: 'FADE OUT.',      csv: 'Fade out',       ms: 1000, playable: true }
]
const BY_KEY = {}
TYPES.forEach(t => { BY_KEY[t.key] = t })

const DIRS = ['left', 'right', 'up', 'down']
const QUICK_MS = [250, 500, 1000, 2000]

const typeInfo = key => BY_KEY[key] || BY_KEY.cut

// normalised copy of a stored transition, or null for a hard cut
const normalize = t => {
  if (!t || !t.type || t.type === 'cut' || !BY_KEY[t.type]) return null
  const info = BY_KEY[t.type]
  const out = { type: t.type }
  if (info.notationOnly) return out
  const d = Number(t.duration)
  out.duration = isFinite(d) && d > 0 ? Math.round(d) : info.ms
  if (t.type === 'wipe') out.dir = DIRS.includes(t.dir) ? t.dir : 'left'
  return out
}

// value to store for a type the user picked (keeps the duration when the type stays the same)
const make = (type, prev = null, extra = {}) => {
  if (!type || type === 'cut') return null
  const info = typeInfo(type)
  const out = { type }
  if (!info.notationOnly) {
    const p = prev && prev.type === type && prev.duration ? prev.duration : null
    out.duration = extra.duration || p || info.ms
    if (type === 'wipe') out.dir = extra.dir || (prev && prev.dir) || 'left'
  }
  return out
}

// the boards i and i+1 are joined by a camera chain without a cut
const isChainCut = (boards, i) => !!(boards[i] && boards[i].cameraMove && boards[i].cameraMove.type === 'pan-next')

// transition after board i (index into boards); index boards.length - 1 = scene end (fade out)
const outAt = (boards, i) => {
  if (isChainCut(boards, i)) return null
  const t = normalize(boards[i] && boards[i].transitionOut)
  if (!t) return null
  const last = i === boards.length - 1
  if (last && t.type !== 'fadeOut') return null
  if (!last && (t.type === 'fadeOut' || t.type === 'fadeIn')) return null
  return t
}
const inAt = boards => {
  const t = normalize(boards[0] && boards[0].transitionIn)
  return t && t.type === 'fadeIn' ? t : null
}

const fmtSeconds = ms => {
  const s = ms / 1000
  return (Math.round(s * 100) / 100).toString() + ' s'
}
const fmtFrames = (ms, fps = 24) => Math.round(ms / 1000 * fps) + ' fr'

// screenplay notation: 'DISSOLVE TO:' / with duration 'DISSOLVE TO ⋅ 0.5 s'
const notation = (t, { withDuration = false } = {}) => {
  t = normalize(t)
  if (!t) return ''
  const info = typeInfo(t.type)
  let text = info.notation
  if (withDuration && t.duration) text = text.replace(/[:.]$/, '') + ' ⋅ ' + fmtSeconds(t.duration)
  return text
}

// list / CSV label: 'Dissolve 0.5 s', 'Wipe left 0.5 s', 'Smash cut'
const listLabel = t => {
  t = normalize(t)
  if (!t) return ''
  let text = typeInfo(t.type).csv
  if (t.type === 'wipe' && t.dir) text += ' ' + t.dir
  if (t.duration) text += ' ' + fmtSeconds(t.duration)
  return text
}

// Active transition windows of a scene.
// durationOf(board, i) -> ms. Returns [{ type, dir, from, to, a, b }] with a/b the board indices
// (b = null for fade out, a = null for fade in). Clamped to half of each neighbour.
const windows = (boards, durationOf) => {
  const out = []
  let time = 0
  const starts = boards.map((b, i) => { const s = time; time += durationOf(b, i); return s })
  const end = time
  const fi = inAt(boards)
  if (fi && boards.length) {
    const d = Math.min(fi.duration, durationOf(boards[0], 0))
    if (d > 0) out.push({ type: 'fadeIn', from: 0, to: d, a: null, b: 0 })
  }
  for (let i = 0; i < boards.length; i++) {
    const t = outAt(boards, i)
    if (!t || !typeInfo(t.type).playable) continue
    if (i === boards.length - 1) {
      const d = Math.min(t.duration, durationOf(boards[i], i))
      if (d > 0) out.push({ type: 'fadeOut', from: end - d, to: end, a: i, b: null })
      continue
    }
    const cut = starts[i + 1]
    const half = Math.min(t.duration / 2, durationOf(boards[i], i) / 2, durationOf(boards[i + 1], i + 1) / 2)
    if (half <= 0) continue
    out.push({ type: t.type, dir: t.dir, from: cut - half, to: cut + half, a: i, b: i + 1 })
  }
  return out
}

// clamped duration actually used for the transition after board i (for display)
const clampedDuration = (boards, i, durationOf) => {
  const t = outAt(boards, i)
  if (!t || !t.duration) return 0
  if (i === boards.length - 1) return Math.min(t.duration, durationOf(boards[i], i))
  return 2 * Math.min(t.duration / 2, durationOf(boards[i], i) / 2, durationOf(boards[i + 1], i + 1) / 2)
}

// window active at time ms, with progress p in 0..1
const mixAt = (wins, ms) => {
  for (const w of wins) {
    if (ms >= w.from && ms < w.to) return { ...w, p: (ms - w.from) / (w.to - w.from) }
  }
  return null
}

// How the mix looks at progress p:
// { colorAlpha, color } colour layer over everything, { bAlpha } opacity of board B, { clip } rect of B in 0..1
const look = (type, p, dir) => {
  switch (type) {
    case 'dissolve': return { bAlpha: p, showB: true }
    case 'fadeBlack': return { color: '#000', colorAlpha: p < 0.5 ? p * 2 : (1 - p) * 2, showB: p >= 0.5 }
    case 'fadeWhite': return { color: '#fff', colorAlpha: p < 0.5 ? p * 2 : (1 - p) * 2, showB: p >= 0.5 }
    case 'fadeIn': return { color: '#000', colorAlpha: 1 - p, showB: true }
    case 'fadeOut': return { color: '#000', colorAlpha: p, showB: false }
    case 'wipe': {
      // B enters from the side the wipe moves away from: 'left' = edge runs right to left
      let clip
      if (dir === 'right') clip = { x: 0, y: 0, w: p, h: 1 }
      else if (dir === 'up') clip = { x: 0, y: 1 - p, w: 1, h: p }
      else if (dir === 'down') clip = { x: 0, y: 0, w: 1, h: p }
      else clip = { x: 1 - p, y: 0, w: p, h: 1 }
      return { clip, bAlpha: 1, showB: true }
    }
    default: return { showB: p >= 0.5 }
  }
}

// draws the mix onto a canvas context (video / GIF export). imgA/imgB may be null (fade in/out).
const drawMix = (ctx, imgA, imgB, type, p, dir, w, h) => {
  const l = look(type, p, dir)
  ctx.save()
  ctx.globalAlpha = 1
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, w, h)
  if (type === 'dissolve') {
    if (imgA) ctx.drawImage(imgA, 0, 0, w, h)
    if (imgB) { ctx.globalAlpha = p; ctx.drawImage(imgB, 0, 0, w, h); ctx.globalAlpha = 1 }
  } else if (type === 'wipe') {
    if (imgA) ctx.drawImage(imgA, 0, 0, w, h)
    if (imgB) {
      const c = l.clip
      ctx.beginPath()
      ctx.rect(c.x * w, c.y * h, c.w * w, c.h * h)
      ctx.clip()
      ctx.drawImage(imgB, 0, 0, w, h)
    }
  } else {
    const img = l.showB ? imgB : imgA
    if (img) ctx.drawImage(img, 0, 0, w, h)
    if (l.color) {
      ctx.globalAlpha = l.colorAlpha
      ctx.fillStyle = l.color
      ctx.fillRect(0, 0, w, h)
    }
  }
  ctx.restore()
}

module.exports = {
  TYPES,
  DIRS,
  QUICK_MS,
  typeInfo,
  normalize,
  make,
  isChainCut,
  outAt,
  inAt,
  fmtSeconds,
  fmtFrames,
  notation,
  listLabel,
  windows,
  clampedDuration,
  mixAt,
  look,
  drawMix
}
