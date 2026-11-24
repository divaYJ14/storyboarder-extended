// Transitions in the video / GIF export: blend frames around the cuts (shared/transitions.js).
//
// Input: the frame list of every board, [{ src, durationMs }] (src = whatever the caller draws: a file,
// a canvas ...). The transition is centred on the cut, so the outgoing board loses its last half and the
// incoming board its first half; blend frames fill that time, so the total length stays the same.
// Blend frames mix the HELD last frame of A with the first frame of B (camera moves hold their end frame).

const Transitions = require('../shared/transitions')

// cut ms off the end (tail) or the start (head) of a frame list; frames that end up empty are dropped
const trimTail = (list, ms) => {
  let rest = ms
  for (let k = list.length - 1; k >= 0 && rest > 0; k--) {
    const cut = Math.min(list[k].durationMs, rest)
    list[k].durationMs -= cut
    rest -= cut
  }
  return list.filter(f => f.durationMs > 0.5)
}
const trimHead = (list, ms) => {
  let rest = ms
  for (let k = 0; k < list.length && rest > 0; k++) {
    const cut = Math.min(list[k].durationMs, rest)
    list[k].durationMs -= cut
    rest -= cut
  }
  return list.filter(f => f.durationMs > 0.5)
}

// -> flat list [{ src, durationMs, board }] and blend entries [{ blend: { type, p, dir, a, b }, durationMs, board }]
// (a/b = src of the held last frame of A / first frame of B, null for fade in / out)
const withTransitions = (boards, lists, durationOf, fps) => {
  const wins = Transitions.windows(boards, durationOf)
  const per = lists.map(l => (l || []).map(f => ({ ...f })))
  const first = per.map(l => l.length ? l[0].src : null)
  const last = per.map(l => l.length ? l[l.length - 1].src : null)
  const blendsAfter = new Map() // board index -> blend entries that follow its frames
  const blendsBefore = [] // fade in, before board 0
  for (const w of wins) {
    const len = w.to - w.from
    const n = Math.max(1, Math.round(len / 1000 * fps))
    const dur = len / n
    const entries = []
    for (let k = 0; k < n; k++) {
      const p = (k + 0.5) / n
      const board = w.type === 'fadeIn' ? w.b : w.type === 'fadeOut' ? w.a : (p < 0.5 ? w.a : w.b)
      entries.push({
        blend: { type: w.type, p, dir: w.dir, a: w.a == null ? null : last[w.a], b: w.b == null ? null : first[w.b] },
        durationMs: dur,
        board
      })
    }
    if (w.type === 'fadeIn') {
      per[w.b] = trimHead(per[w.b], len)
      blendsBefore.push(...entries)
    } else if (w.type === 'fadeOut') {
      per[w.a] = trimTail(per[w.a], len)
      blendsAfter.set(w.a, entries)
    } else {
      const cut = (w.from + w.to) / 2
      per[w.a] = trimTail(per[w.a], cut - w.from)
      per[w.b] = trimHead(per[w.b], w.to - cut)
      blendsAfter.set(w.a, entries)
    }
  }
  const out = [...blendsBefore]
  per.forEach((list, i) => {
    list.forEach(f => out.push({ ...f, board: i }))
    if (blendsAfter.has(i)) out.push(...blendsAfter.get(i))
  })
  return out
}

module.exports = { withTransitions, trimHead, trimTail }
