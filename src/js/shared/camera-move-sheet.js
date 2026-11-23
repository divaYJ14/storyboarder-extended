// Precomputed camera move (keyframe system stage 1b).
//
// The Shot Generator renders the move of the shot camera as JPEG sprite sheets per board
// (frames left to right, top to bottom). Since 23.11.2026 a long move is split over several files
// ("parts") so every length keeps the chosen preview size and the full frame rate:
//   part 0 = images/board-N-UID-camera-move.jpg (the name older files used for their only sheet)
//   part k = images/board-N-UID-camera-move-k.jpg
// The board keeps its still image; board.cameraMoveSheet describes the sheet:
//   { url, fps, frames, cols, width, height, duration, rev, stale?, parts?, perPart? }
//   (board.cameraMove is the 2D arrow of the main window - separate field since 20.11.2026,
//   older files kept the sheet in board.cameraMove, see migrateCameraMoveSheet)
//   stale = keys were retimed since the sheet was rendered (saved, so it survives a restart)
//   width/height = size of one frame in px, duration = shot length in ms at render time,
//   rev = save time (cache busting in the main window)
//   parts = number of files (missing = 1), perPart = frames per file (missing = all frames),
//   every file has `cols` columns, the last one may have fewer rows
// Files next to the board files: survive renumbering/cleanup like the other board files.
//
// Pure computation, no DOM.

const FPS = 24
const FRAME_HEIGHT = 450 // 800x450 at 16:9: sharp enough for the main window, ~1 MB per second (JPEG 0.78)
// Preview quality presets (prefs key cameraMovePreviewQuality), named by their 16:9 size. Other aspect
// ratios keep about the same pixel count: 9:16 = 450x800, 2.39:1 ~ 928x388.
const PREVIEW_PRESETS = { '800x450': [800, 450], '1280x720': [1280, 720], '1920x1080': [1920, 1080] }
const DEFAULT_PREVIEW_PRESET = '800x450'
const presetPixels = key => {
  const p = PREVIEW_PRESETS[key] || PREVIEW_PRESETS[DEFAULT_PREVIEW_PRESET]
  return p[0] * p[1]
}
// frame size for a pixel count and aspect ratio (w/h)
const frameSizeForPixels = (pixels, aspectRatio) => {
  const ar = aspectRatio > 0 ? aspectRatio : 16 / 9
  return [Math.round(Math.sqrt(pixels * ar)), Math.round(Math.sqrt(pixels / ar))]
}
// Limits per file: a part is decoded as a whole (main window, export), so keep it well below the
// canvas/texture limits (Chromium 16384 px per side). 24 MP = ~100 MB decoded, ~11 frames at 1920x1080,
// ~26 at 1280x720, ~66 at 800x450.
const MAX_SIDE = 8192
const MAX_AREA = 24e6

// Size and grid of the sheet for a shot length (s) and board aspect ratio (w/h)
// pixels = frame pixel count of the preview preset (default 800x450)
// -> { fps, frames, cols, rows (per full part), width, height, perPart, parts }
const layoutCameraMoveSheet = (duration, aspectRatio, pixels = presetPixels(DEFAULT_PREVIEW_PRESET)) => {
  const fps = FPS
  const frames = Math.max(1, Math.round(duration * fps))
  let [width, height] = frameSizeForPixels(pixels, aspectRatio)
  // only an extreme aspect ratio can make one frame larger than a file may be
  const s = Math.min(1, MAX_SIDE / width, MAX_SIDE / height, Math.sqrt(MAX_AREA / (width * height)))
  width = Math.max(16, Math.floor(width * s))
  height = Math.max(16, Math.floor(height * s))
  const cols = Math.max(1, Math.min(frames, Math.floor(MAX_SIDE / width)))
  const maxRows = Math.max(1, Math.floor(MAX_SIDE / height))
  const perPartMax = Math.max(1, Math.min(cols * maxRows, Math.floor(MAX_AREA / (width * height))))
  const parts = Math.ceil(frames / perPartMax)
  // spread the frames evenly over the parts (no tiny last file), full rows where possible
  let perPart = Math.ceil(frames / parts)
  const rows = Math.ceil(perPart / cols)
  return { fps, frames, cols, rows, width, height, perPart, parts }
}

// Frame index at a time offset (ms from the board start); clamps to the first/last frame
const frameIndexAt = (move, offsetMs) => {
  if (!move || !(move.frames > 0)) return 0
  const i = Math.floor((Math.max(0, offsetMs) / 1000) * move.fps + 1e-6)
  return Math.max(0, Math.min(move.frames - 1, i))
}

const partCount = move => Math.max(1, (move && move.parts) || 1)
const framesPerPart = move => (move.parts > 1 && move.perPart > 0 ? move.perPart : move.frames)

// File name of part k of a sheet whose part 0 is `url` (board-N-UID-camera-move.jpg)
const partUrl = (url, k) => (k > 0 ? url.replace(/\.jpg$/i, '-' + k + '.jpg') : url)

// All file names of a sheet (part 0 first)
const sheetUrls = move => {
  if (!move || !move.url) return []
  const out = []
  for (let k = 0; k < partCount(move); k++) out.push(partUrl(move.url, k))
  return out
}

// Part of frame i: { part, local } (local = index inside that file)
const framePart = (move, i) => {
  const per = framesPerPart(move)
  const part = Math.min(partCount(move) - 1, Math.floor(i / per))
  return { part, local: i - part * per }
}

// Source rectangle of frame i inside its file: [sx, sy, sw, sh]
const frameRect = (move, i) => {
  const j = framePart(move, i).local
  return [
    (j % move.cols) * move.width,
    Math.floor(j / move.cols) * move.height,
    move.width,
    move.height
  ]
}

// File and rectangle of frame i: { url, part, rect }
const frameSource = (move, i) => {
  const { part } = framePart(move, i)
  return { url: partUrl(move.url, part), part, rect: frameRect(move, i) }
}

// Pixel size of the file of part k: [w, h]
const partSize = (move, k) => {
  const per = framesPerPart(move)
  const n = Math.max(1, Math.min(per, move.frames - k * per))
  return [move.cols * move.width, Math.ceil(n / move.cols) * move.height]
}

// File name of the sheet (part 0) next to the board files
const cameraMoveFilename = board => board.url.replace('.png', '-camera-move.jpg')

// Extra part files in a directory listing that a sheet with `parts` files does not use
// (left over from a longer move): names board-N-UID-camera-move-k.jpg with k >= parts
const unusedPartFiles = (filenames, url, parts) => {
  const base = url.replace(/\.jpg$/i, '').toLowerCase() + '-'
  return filenames.filter(f => {
    const l = f.toLowerCase()
    if (!l.startsWith(base) || !l.endsWith('.jpg')) return false
    const k = l.slice(base.length, -4)
    return /^\d+$/.test(k) && Number(k) >= Math.max(1, parts)
  })
}

// A board plays a move only if it has a sheet description
const hasCameraMove = board => !!(board && board.cameraMoveSheet && board.cameraMoveSheet.url && board.cameraMoveSheet.frames > 1)

const SHEET_KEYS = ['url', 'fps', 'frames', 'cols', 'width', 'height', 'duration', 'rev', 'stale', 'parts', 'perPart']
// Older files: the sheet lived in board.cameraMove (shared with the 2D arrow). Moves it to
// board.cameraMoveSheet; a cameraMove without an arrow type is removed. Changes the board in place,
// returns true if something changed.
const migrateCameraMoveSheet = board => {
  const mv = board && board.cameraMove
  if (!mv || !mv.url || mv.frames == null) return false
  if (!board.cameraMoveSheet) {
    const sheet = {}
    SHEET_KEYS.forEach(k => { if (mv[k] != null) sheet[k] = mv[k] })
    board.cameraMoveSheet = sheet
  }
  SHEET_KEYS.forEach(k => { delete mv[k] })
  if (!mv.type) delete board.cameraMove
  return true
}

// Frames to export for a board of `durationMs`: [{ index, durationMs }]; the last frame holds
// until the board ends (if the board got longer than the move), frames past the board end are dropped
const exportFramesFor = (move, durationMs) => {
  const out = []
  const step = 1000 / move.fps
  for (let i = 0; i < move.frames; i++) {
    const start = i * step
    if (start >= durationMs - 0.5) break
    const end = i === move.frames - 1 ? durationMs : Math.min(durationMs, (i + 1) * step)
    out.push({ index: i, durationMs: end - start })
  }
  if (!out.length) out.push({ index: 0, durationMs })
  return out
}

module.exports = {
  FPS,
  FRAME_HEIGHT,
  PREVIEW_PRESETS,
  DEFAULT_PREVIEW_PRESET,
  presetPixels,
  frameSizeForPixels,
  layoutCameraMoveSheet,
  frameIndexAt,
  frameRect,
  frameSource,
  framePart,
  partCount,
  partUrl,
  partSize,
  sheetUrls,
  unusedPartFiles,
  cameraMoveFilename,
  hasCameraMove,
  migrateCameraMoveSheet,
  exportFramesFor
}
