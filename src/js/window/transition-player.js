// Plays transitions (shared/transitions.js) during animatic playback in the main window.
//
// A 2D canvas over the board area (same rectangle as the camera arrows). The stage itself keeps
// showing the current board, including a running camera move; the layer only adds what belongs to
// the OTHER board of the transition:
//   dissolve  before the cut: B at alpha p, after the cut: A at alpha 1 - p (same mix either way)
//   wipe      before the cut: B inside the wipe rectangle, after: A outside of it
//   fades     a colour layer (the stage switches boards at the cut, the middle of the fade)
// The other board is its posterframe, or for a camera-move board the held last (A) / first (B) frame
// of its sprite sheet.

const path = require('path')
const fs = require('fs')
const Transitions = require('../shared/transitions')
const { frameSource, hasCameraMove } = require('../shared/camera-move-sheet')

const MAX_IMAGES = 8
const PRELOAD_MS = 1500

class TransitionPlayer {
  constructor ({ paneEl, getFrame, getBoardPath, posterFile }) {
    this.paneEl = paneEl
    this.getFrame = getFrame
    this.getBoardPath = getBoardPath
    this.posterFile = posterFile // board -> file name of its posterframe in images/
    this.images = new Map() // src -> { image, loaded, failed }
    this.canvas = document.createElement('canvas')
    this.canvas.className = 'transition-layer'
    Object.assign(this.canvas.style, { position: 'absolute', pointerEvents: 'none', display: 'none', zIndex: 5 })
    paneEl.appendChild(this.canvas)
    this.ctx = this.canvas.getContext('2d')
    this.state = null // for tests: { type, p, other }
  }

  imageFor (src) {
    let e = this.images.get(src)
    if (e) { this.images.delete(src); this.images.set(src, e); return e }
    const image = new Image()
    e = { image, loaded: false, failed: false }
    image.onload = () => { e.loaded = true }
    image.onerror = () => { e.failed = true }
    image.src = src
    this.images.set(src, e)
    while (this.images.size > MAX_IMAGES) this.images.delete(this.images.keys().next().value)
    return e
  }

  fileUrl (file) {
    let mtime = 0
    try { mtime = fs.statSync(file).mtimeMs } catch (e) { return null }
    return 'file:///' + file.replace(/\\/g, '/').replace(/^\/+/, '') + '?' + mtime
  }

  // { entry, rect } of the picture of board, last = held last frame (outgoing board)
  pictureOf (board, last) {
    const dir = path.join(this.getBoardPath(), 'images')
    if (hasCameraMove(board) && !board.cameraMoveSheet.stale) {
      const move = board.cameraMoveSheet
      const src = frameSource(move, last ? move.frames - 1 : 0)
      const url = this.fileUrl(path.join(dir, src.url))
      if (url) return { entry: this.imageFor(url + '#' + (move.rev || 0)), rect: src.rect }
    }
    const url = this.fileUrl(path.join(dir, this.posterFile(board)))
    return url ? { entry: this.imageFor(url), rect: null } : null
  }

  hide () {
    if (this.canvas.style.display !== 'none') this.canvas.style.display = 'none'
    this.state = null
  }

  // boards of the scene, ms = playback time (null = not playing), durationOf(board, i) -> ms
  update (boards, ms, durationOf) {
    if (ms == null || !boards || !boards.length) return this.hide()
    const wins = Transitions.windows(boards, durationOf)
    if (!wins.length) return this.hide()
    // load the pictures of the next transition ahead
    for (const w of wins) {
      if (ms >= w.from - PRELOAD_MS && ms < w.to) {
        if (w.a != null && w.b != null) { this.pictureOf(boards[w.a], true); this.pictureOf(boards[w.b], false) }
        break
      }
    }
    const m = Transitions.mixAt(wins, ms)
    if (!m) return this.hide()
    const f = this.getFrame()
    if (!f || f.w < 10) return this.hide()

    const c = this.canvas
    const dpr = window.devicePixelRatio || 1
    const W = Math.round(f.w * dpr), H = Math.round(f.h * dpr)
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H }
    Object.assign(c.style, { left: f.x + 'px', top: f.y + 'px', width: f.w + 'px', height: f.h + 'px', display: 'block' })
    const ctx = this.ctx
    ctx.clearRect(0, 0, W, H)

    const beforeCut = m.type === 'fadeIn' ? false : m.type === 'fadeOut' ? true : m.p < 0.5
    const look = Transitions.look(m.type, m.p, m.dir)
    let other = null
    if (m.type === 'dissolve' || m.type === 'wipe') {
      const pic = beforeCut ? this.pictureOf(boards[m.b], false) : this.pictureOf(boards[m.a], true)
      if (pic && pic.entry.loaded) {
        const draw = () => pic.rect
          ? ctx.drawImage(pic.entry.image, pic.rect[0], pic.rect[1], pic.rect[2], pic.rect[3], 0, 0, W, H)
          : ctx.drawImage(pic.entry.image, 0, 0, W, H)
        ctx.save()
        if (m.type === 'dissolve') {
          ctx.globalAlpha = beforeCut ? m.p : 1 - m.p
          draw()
        } else {
          const r = look.clip
          if (beforeCut) {
            ctx.beginPath(); ctx.rect(r.x * W, r.y * H, r.w * W, r.h * H); ctx.clip()
            draw()
          } else {
            draw()
            ctx.clearRect(r.x * W, r.y * H, r.w * W, r.h * H)
          }
        }
        ctx.restore()
        other = beforeCut ? 'b' : 'a'
      }
    } else if (look.color) {
      ctx.save()
      ctx.globalAlpha = look.colorAlpha
      ctx.fillStyle = look.color
      ctx.fillRect(0, 0, W, H)
      ctx.restore()
    }
    this.state = { type: m.type, p: m.p, other, a: m.a, b: m.b }
  }
}

module.exports = TransitionPlayer
