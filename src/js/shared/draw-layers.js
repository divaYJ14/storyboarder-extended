// Drawing layers with a time range (moving boards).
// A board keeps them in board.drawLayers = [{ layer, name, start, end, fadeIn, fadeOut, hidden }]:
//   layer   name of a pooled sketch pane layer ('draw-1' … 'draw-8'); its image is board.layers[layer]
//   start   ms from the board start (missing = 0)
//   end     ms from the board start (missing = board duration)
//   fadeIn / fadeOut   ms (missing = 0)
//   hidden  track output off (eye in the track head)
// Old projects have no drawLayers: nothing changes for them. A layer without start/end covers the whole board.
const POOL_SIZE = 8
const POOL = Array.from({ length: POOL_SIZE }, (_, i) => `draw-${i + 1}`)

const isDrawLayerName = name => POOL.includes(name)

const drawLayersOf = board => (board && Array.isArray(board.drawLayers)) ? board.drawLayers : []

const rangeOf = (dl, durationMs) => {
  const start = Math.max(0, Math.min(durationMs, dl.start != null ? Number(dl.start) : 0))
  const end = Math.max(start, Math.min(durationMs, dl.end != null ? Number(dl.end) : durationMs))
  return { start, end }
}

// Opacity 0..1 of a drawing layer at time t (ms from the board start)
const alphaAt = (dl, t, durationMs) => {
  if (dl.hidden) return 0
  const { start, end } = rangeOf(dl, durationMs)
  if (t < start || t > end) return 0
  let a = 1
  const fi = Math.min(Number(dl.fadeIn) || 0, end - start)
  const fo = Math.min(Number(dl.fadeOut) || 0, end - start)
  if (fi > 0 && t < start + fi) a = Math.min(a, (t - start) / fi)
  if (fo > 0 && t > end - fo) a = Math.min(a, (end - t) / fo)
  return Math.max(0, Math.min(1, a))
}

// first pool layer this board does not use yet (null = pool full)
const freeLayerName = board => {
  const used = new Set(drawLayersOf(board).map(dl => dl.layer))
  return POOL.find(name => !used.has(name)) || null
}

const nextLayerLabel = board => {
  const names = new Set(drawLayersOf(board).map(dl => dl.name))
  let n = drawLayersOf(board).length + 1
  while (names.has(`Layer ${n}`)) n++
  return `Layer ${n}`
}

module.exports = { POOL, POOL_SIZE, isDrawLayerName, drawLayersOf, rangeOf, alphaAt, freeLayerName, nextLayerLabel }
