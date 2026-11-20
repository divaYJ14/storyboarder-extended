// Plays a precomputed camera move (keyframe system stage 1b) in the main window's sketch pane.
//
// Shows one frame of the board's sprite sheet (board.cameraMoveSheet, see shared/camera-move-sheet.js)
// as an extra PIXI sprite on top of the 'shot-generator' layer's own sprite, inside that layer's
// container. Display only: the layer texture (and so thumbnails, posterframes, saving) stays the
// still image, and the drawing layers above stay on top.

const path = require('path')
const { frameIndexAt, frameRect, hasCameraMove } = require('../shared/camera-move-sheet')

class CameraMovePlayer {
  constructor ({ getSketchPane, getBoardPath }) {
    this.getSketchPane = getSketchPane
    this.getBoardPath = getBoardPath
    this.sheets = new Map() // key (url?rev) -> { image, loaded, failed }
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

  sheetFor (move) {
    const key = this.keyOf(move)
    let entry = this.sheets.get(key)
    if (!entry) {
      const image = new Image()
      entry = { image, loaded: false, failed: false }
      image.onload = () => { entry.loaded = true }
      image.onerror = () => { entry.failed = true }
      const file = path.join(this.getBoardPath(), 'images', move.url)
      image.src = 'file:///' + file.replace(/\\/g, '/').replace(/^\/+/, '') + '?' + (move.rev || 0)
      this.sheets.set(key, entry)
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
    const entry = this.sheetFor(move)
    if (!entry.loaded) return this.hide(), false

    this.ensureSprite(layer, sketchPane.width, sketchPane.height)

    const index = frameIndexAt(move, offsetMs)
    const shownKey = this.keyOf(move) + '#' + index
    if (this.shown !== shownKey) {
      const [sx, sy, sw, sh] = frameRect(move, index)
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
