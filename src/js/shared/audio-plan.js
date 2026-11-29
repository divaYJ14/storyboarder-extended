// Audio plan of a scene (Paket 3, 29.11.2026): where each board sound sits on the time axis and how loud it is.
// Pure calculation, used by the timeline (A1 clips), the playback (audio-playback.js) and the video export (ffmpeg.js).
//
// Data (all optional, missing = behaviour as before: the sound starts at board.time and plays to the end of the file):
//   board.audio.fadeIn / fadeOut   ms, set with the fade handles on the A1 clip
//   board.audio.lead               ms, J-cut: the sound starts this much before the cut (clamped to the scene start)
//   board.audioOut = { type: 'crossfade', duration }   at the outgoing cut of the board: its sound fades out and is cut
//                                  at the end of the window, the sound of the next board starts at the window and fades in.
//                                  The window is centred on the cut.
// Everything in ms on the scene time axis.
const AUTO_TAIL = 250 // short fade at the natural end of the file when no fade out is set (as before, related: ffmpeg.js)
const XF_DEFAULT = 1000
const LEAD_DEFAULT = 1000

const num = v => (Number(v) > 0 ? Number(v) : 0)

const crossfadeAt = board => (board && board.audioOut && board.audioOut.type === 'crossfade' ? Math.max(40, num(board.audioOut.duration) || XF_DEFAULT) : 0)

// length of the sound file in ms (audio.duration is written when the buffer is loaded)
const lengthOf = (board, fallback) => num(board.audio && board.audio.duration) || fallback || 0

// entries: { index, filename, start, end, length, fadeIn, fadeOut, cutAtEnd, autoTail, crossIn, crossOut, lead }
// durationOf(board) = image duration of the board (used only as a fallback length)
const plan = (boards, durationOf = b => num(b.duration)) => {
  const out = []
  boards.forEach((b, i) => {
    if (!b.audio || !b.audio.filename) return
    const time = num(b.time)
    const length = lengthOf(b, durationOf(b))
    if (!length) return
    const prev = boards[i - 1]
    const next = boards[i + 1]
    const xIn = prev ? crossfadeAt(prev) : 0
    const lead = Math.min(time, Math.max(num(b.audio.lead), xIn / 2))
    const start = time - lead
    let end = start + length
    let fadeIn = num(b.audio.fadeIn)
    let fadeOut = num(b.audio.fadeOut)
    let cutAtEnd = false
    let crossOut = 0
    const xOut = next ? crossfadeAt(b) : 0
    if (xOut) {
      const cut = num(next.time)
      const from = cut - xOut / 2, to = cut + xOut / 2
      if (end > from) {
        if (end > to) { end = to; cutAtEnd = true }
        crossOut = xOut
        fadeOut = Math.max(fadeOut, end - Math.max(start, from))
      }
    }
    if (xIn) fadeIn = Math.max(fadeIn, Math.min(end - start, time + xIn / 2 - start))
    const len = end - start
    if (fadeIn + fadeOut > len) { const k = len / (fadeIn + fadeOut); fadeIn *= k; fadeOut *= k }
    out.push({
      index: i,
      filename: b.audio.filename,
      start,
      end,
      length,
      lead,
      fadeIn: Math.round(fadeIn),
      fadeOut: Math.round(fadeOut),
      cutAtEnd,
      autoTail: !fadeOut && !cutAtEnd ? Math.min(AUTO_TAIL, len) : 0,
      crossIn: xIn,
      crossOut
    })
  })
  return out
}

// gain envelope as points [ms, gain] (linear between the points), 0..1
const envelope = e => {
  const pts = []
  const fo = e.fadeOut || e.autoTail
  pts.push([e.start, e.fadeIn ? 0 : 1])
  if (e.fadeIn) pts.push([e.start + e.fadeIn, 1])
  if (fo) pts.push([e.end - fo, 1])
  pts.push([e.end, fo ? 0 : 1])
  return pts
}

const gainAt = (e, ms) => {
  if (ms < e.start || ms > e.end) return 0
  const pts = envelope(e)
  for (let k = 1; k < pts.length; k++) {
    const [t0, g0] = pts[k - 1], [t1, g1] = pts[k]
    if (ms <= t1) return t1 > t0 ? g0 + (g1 - g0) * (ms - t0) / (t1 - t0) : g1
  }
  return pts[pts.length - 1][1]
}

// Effects tab: can an audio transition go onto the cut before board k (1..n-1)? type: 'crossfade' | 'jcut'
const fitsCut = (boards, k, type) => {
  if (!boards || k < 1 || k >= boards.length) return false
  const a = boards[k - 1], b = boards[k]
  if (type === 'jcut') return !!(b.audio && b.audio.filename)
  return !!((a.audio && a.audio.filename) || (b.audio && b.audio.filename))
}

const label = (type, ms) => (type === 'jcut' ? 'J-cut' : 'Crossfade') + ' ' + (Math.round(ms / 100) / 10) + ' s'

module.exports = { plan, envelope, gainAt, crossfadeAt, fitsCut, label, AUTO_TAIL, XF_DEFAULT, LEAD_DEFAULT }
