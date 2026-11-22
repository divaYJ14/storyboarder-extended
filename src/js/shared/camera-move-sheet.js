// Precomputed camera move (keyframe system stage 1b).
//
// The Shot Generator renders the move of the shot camera as ONE JPEG sprite sheet per board
// (images/board-N-UID-camera-move.jpg, frames left to right, top to bottom). The board keeps its
// still image; board.cameraMoveSheet describes the sheet:
//   { url, fps, frames, cols, width, height, duration, rev, stale? }
//   (board.cameraMove is the 2D arrow of the main window - separate field since 20.11.2026,
//   older files kept the sheet in board.cameraMove, see migrateCameraMoveSheet)
//   stale = keys were retimed since the sheet was rendered (saved, so it survives a restart)
//   width/height = size of one frame in px, duration = shot length in ms at render time,
//   rev = save time (cache busting in the main window)
// One file per board instead of one per frame: survives renumbering/cleanup like the other board files.
//
// Pure computation, no DOM.

const FPS = 24
const LONG_SHOT_FPS = 12 // above MAX_FRAMES_FULL_RATE frames
const MAX_FRAMES_FULL_RATE = 240 // 10 s at 24 fps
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
const MAX_SIDE = 16000 // canvas limit per side (Chromium 16384)
const MAX_AREA = 80e6 // px per sheet (memory: ~320 MB decoded at most)

// Size and grid of the sheet for a shot length (s) and board aspect ratio (w/h)
// pixels = frame pixel count of the preview preset (default 800x450)
const layoutCameraMoveSheet = (duration, aspectRatio, pixels = presetPixels(DEFAULT_PREVIEW_PRESET)) => {
  let fps = FPS
  let frames = Math.max(1, Math.round(duration * fps))
  if (frames > MAX_FRAMES_FULL_RATE) {
    fps = LONG_SHOT_FPS
    frames = Math.max(1, Math.round(duration * fps))
  }
  let [width, height] = frameSizeForPixels(pixels, aspectRatio)
  // shrink frames until the sheet fits the area and side limits
  const scaleFor = (w, h) => {
    let s = Math.min(1, Math.sqrt(MAX_AREA / (frames * w * h)))
    return s
  }
  const s = scaleFor(width, height)
  width = Math.max(16, Math.floor(width * s))
  height = Math.max(16, Math.floor(height * s))
  let cols = Math.max(1, Math.min(frames, Math.floor(MAX_SIDE / width)))
  let rows = Math.ceil(frames / cols)
  while (rows * height > MAX_SIDE) {
    width = Math.floor(width * 0.9)
    height = Math.floor(height * 0.9)
    cols = Math.max(1, Math.min(frames, Math.floor(MAX_SIDE / width)))
    rows = Math.ceil(frames / cols)
  }
  return { fps, frames, cols, rows, width, height }
}

// Frame index at a time offset (ms from the board start); clamps to the first/last frame
const frameIndexAt = (move, offsetMs) => {
  if (!move || !(move.frames > 0)) return 0
  const i = Math.floor((Math.max(0, offsetMs) / 1000) * move.fps + 1e-6)
  return Math.max(0, Math.min(move.frames - 1, i))
}

// Source rectangle of frame i in the sheet: [sx, sy, sw, sh]
const frameRect = (move, i) => [
  (i % move.cols) * move.width,
  Math.floor(i / move.cols) * move.height,
  move.width,
  move.height
]

// File name of the sheet next to the board files
const cameraMoveFilename = board => board.url.replace('.png', '-camera-move.jpg')

// A board plays a move only if it has a sheet description
const hasCameraMove = board => !!(board && board.cameraMoveSheet && board.cameraMoveSheet.url && board.cameraMoveSheet.frames > 1)

const SHEET_KEYS = ['url', 'fps', 'frames', 'cols', 'width', 'height', 'duration', 'rev', 'stale']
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
  cameraMoveFilename,
  hasCameraMove,
  migrateCameraMoveSheet,
  exportFramesFor
}
