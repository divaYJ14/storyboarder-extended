// Plays a precomputed camera move (keyframe system stage 1b) in the main window's sketch pane.
//
// Shows one frame of the board's sprite sheet (board.cameraMoveSheet, see shared/camera-move-sheet.js)
// as an extra PIXI sprite on top of the 'shot-generator' layer's own sprite, inside that layer's
// container. Display only: the layer texture (and so thumbnails, posterframes, saving) stays the
// still image, and the drawing layers above stay on top.
// Long moves are split over several files (parts): only the parts around the playhead are kept
// (MAX_CACHED), the next ones are loaded ahead; while a part is still loading the last frame stays.

const path = require('path')
const { frameIndexAt, frameSource, partCount, partUrl, hasCameraMove } = require('../shared/camera-move-sheet')

const MAX_CACHED = 6 // part files kept (a 1920x1080 part is ~100 MB decoded)
const PRELOAD = 2 // parts loaded ahead of the playhead

class CameraMovePlayer {
  constructor ({ getSketchPane, getBoardPath }) {
    this.getSketchPane = getSketchPane
    this.getBoardPath = getBoardPath
    this.sheets = new Map() // key (part url?rev) -> { image, loaded, failed }, least recently used first
    this.canvas = document.createElement('canvas')
    this.ctx = this.canvas.getContext('2d')
    this.sprite = null
    this.texture = null
    this.shown = null // key + frame currently drawn
  }

  // forget cached sheets (after a save from the Shot Generator)
  invalidate () {
    this.sheets.clear()
    this.shown = null
  }

  keyOf (move) {
    return move.url + '?' + (move.rev || 0)
  }

  // image of part k of the sheet; loads it if needed (counts as loaded once decoded)
  sheetFor (move, k = 0) {
    const url = partUrl(move.url, k)
    const key = url + '?' + (move.rev || 0)
    let entry = this.sheets.get(key)
    if (entry) {
      // most recently used last
      this.sheets.delete(key)
      this.sheets.set(key, entry)
      return entry
    }
    const image = new Image()
    entry = { image, loaded: false, failed: false }
    image.onload = () => {
      const done = () => { entry.loaded = true }
      if (image.decode) image.decode().then(done, done)
      else done()
    }
    image.onerror = () => { entry.failed = true }
    const file = path.join(this.getBoardPath(), 'images', url)
    image.src = 'file:///' + file.replace(/\\/g, '/').replace(/^\/+/, '') + '?' + (move.rev || 0)
    this.sheets.set(key, entry)
    while (this.sheets.size > MAX_CACHED) {
      const oldest = this.sheets.keys().next().value
      this.sheets.delete(oldest)
    }
    return entry
  }

  ensureSprite (layer, width, height) {
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width
      this.canvas.height = height
      this.shown = null
      if (this.texture) {
        this.texture.destroy(true)
        this.texture = null
      }
    }
    if (!this.texture) {
      this.texture = PIXI.Texture.from(this.canvas)
      if (this.sprite) this.sprite.texture = this.texture
    }
    if (!this.sprite) {
      this.sprite = new PIXI.Sprite(this.texture)
      this.sprite.name = 'camera-move'
    }
    if (this.sprite.parent !== layer.container) {
      if (this.sprite.parent) this.sprite.parent.removeChild(this.sprite)
      layer.container.addChild(this.sprite)
    }
  }

  hide () {
    if (this.sprite) this.sprite.visible = false
  }

  // board: the board to show, offsetMs: time since the board start, or null for the still image
  // returns true if a move frame is shown
  update (board, offsetMs) {
    if (offsetMs == null || !hasCameraMove(board)) return this.hide(), false
    const sketchPane = this.getSketchPane()
    if (!sketchPane) return this.hide(), false
    const layer = sketchPane.layers.findByName('shot-generator')
    if (!layer) return this.hide(), false

    const move = board.cameraMoveSheet
    const index = frameIndexAt(move, offsetMs)
    const src = frameSource(move, index)
    // the next parts ahead (playback runs forward), then the current one (= most recently used)
    const last = Math.min(partCount(move) - 1, src.part + PRELOAD)
    for (let k = last; k > src.part; k--) this.sheetFor(move, k)
    const entry = this.sheetFor(move, src.part)

    if (!entry.loaded) {
      // part still loading: keep the frame of this move shown so far, otherwise the still image
      const same = !!this.shown && this.shown.startsWith(this.keyOf(move) + '#') &&
        !!this.sprite && this.sprite.parent === layer.container
      if (!same) return this.hide(), false
      this.sprite.alpha = layer.sprite.alpha
      this.sprite.visible = layer.sprite.visible
      return true
    }

    this.ensureSprite(layer, sketchPane.width, sketchPane.height)

    const shownKey = this.keyOf(move) + '#' + index
    if (this.shown !== shownKey) {
      const [sx, sy, sw, sh] = src.rect
      this.ctx.drawImage(entry.image, sx, sy, sw, sh, 0, 0, this.canvas.width, this.canvas.height)
      this.texture.update()
      this.shown = shownKey
    }

    // follow the layer's visibility and opacity
    this.sprite.alpha = layer.sprite.alpha
    this.sprite.visible = layer.sprite.visible
    return true
  }
}

module.exports = CameraMovePlayer
